<?php

namespace App\Http\Controllers;

use App\Services\LeadPipeline;
use App\Services\TenantAccess;
use App\Services\WhatsAppBusiness;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpException;

class LeadPipelineController extends WorkspaceController
{
    private function access(Request $request, callable $action)
    {
        $actor = $this->actor($request);
        abort_unless(in_array($actor->role, ['admin', 'employee'], true), 403);
        return DB::transaction(function () use ($actor, $action) {
            TenantAccess::locked($actor, 'leads');
            return $action($actor, $this->scopedRecords($actor)->where('kind', 'leads'));
        });
    }

    public function overview(Request $request): array
    {
        return $this->access($request, function ($actor, $leads) {
            if ($actor->role === 'admin') {
                LeadPipeline::fillUnassigned($actor->tenant_id);
            }
            $events = DB::table('lead_events as event')->joinSub($leads->select('id', 'name'), 'lead', 'lead.id', '=', 'event.lead_id')
                ->where('event.tenant_id', $actor->tenant_id)->latest('event.occurred_at')->latest('event.id')->limit(30);
            $leadIds = (clone $leads)->pluck('id');
            $latestInbound = DB::table('lead_events')->selectRaw('MAX(id) as id')->where('tenant_id', $actor->tenant_id)
                ->where('type', 'whatsapp_in')->whereIn('lead_id', $leadIds)->groupBy('lead_id');
            return [
                'employees' => $actor->role === 'admin' ? LeadPipeline::employees($actor->tenant_id)->orderBy('name')->get(['id', 'name', 'active']) : [],
                'interactions' => (clone $events)->whereIn('event.type', ['whatsapp_in', 'whatsapp_out', 'call', 'meeting', 'follow_up', 'note'])->get(['event.*', 'lead.name as lead_name']),
                'assignments' => $actor->role === 'admin' ? $events->where('event.type', 'assignment')->get(['event.*', 'lead.name as lead_name']) : [],
                'messages' => $leadIds->isEmpty() ? [] : DB::table('lead_events')->whereIn('id', $latestInbound)->get(['lead_id', 'body', 'occurred_at'])->keyBy('lead_id'),
            ];
        });
    }

    public function show(Request $request, int $id): array
    {
        return $this->access($request, function ($actor, $leads) use ($id) {
            $lead = $leads->where('id', $id)->first();
            abort_unless($lead, 404);
            $events = DB::table('lead_events')->where('tenant_id', $actor->tenant_id)->where('lead_id', $id)
                ->latest('occurred_at')->latest('id');
            return [
                'lead' => $lead,
                'assignee' => LeadPipeline::employees($actor->tenant_id)->where('id', $lead->assignee_id)->value('name'),
                'employees' => $actor->role === 'admin' ? LeadPipeline::employees($actor->tenant_id)->orderBy('name')->get(['id', 'name', 'active']) : [],
                'events' => (clone $events)->cursorPaginate(40),
                'last_message' => (clone $events)->whereIn('type', ['whatsapp_in', 'whatsapp_out'])->first(),
                'last_interaction' => $events->whereIn('type', ['whatsapp_in', 'whatsapp_out', 'call', 'meeting', 'follow_up'])->first(),
                'can_reply' => (bool) ($lead->customer_mobile && DB::table('tenant_integrations')->where('tenant_id', $actor->tenant_id)
                    ->where('provider', 'whatsapp')->exists()),
            ];
        });
    }

    public function move(Request $request, int $id)
    {
        $data = $request->validate([
            'stage' => ['required', Rule::in(LeadPipeline::STAGES)],
            'outcome' => 'nullable|string|max:4000',
        ]);
        return $this->access($request, function ($actor, $leads) use ($id, $data) {
            $query = $leads->where('id', $id);
            $lead = $query->first();
            abort_unless($lead, 404);
            $stage = $data['stage'];
            if ($lead->status !== $stage) {
                $query->update(['status' => $stage, 'updated_at' => now()]);
                LeadPipeline::event($actor->tenant_id, $id, 'stage', $actor, metadata: ['from' => $lead->status, 'to' => $stage]);
            }
            if ($stage === 'Follow-ups' && !empty($data['outcome'])) {
                LeadPipeline::event($actor->tenant_id, $id, 'follow_up', $actor, $data['outcome'], ['due_on' => now()->toDateString()]);
                $query->update(['due_on' => now()->toDateString(), 'updated_at' => now()]);
            }
            return response()->noContent();
        });
    }

    public function interaction(Request $request, int $id)
    {
        $data = $request->validate([
            'type' => ['required', Rule::in(['note', 'call', 'meeting', 'follow_up'])],
            'body' => 'required|string|max:4000', 'due_on' => 'nullable|date_format:Y-m-d',
            'update_follow_up' => 'sometimes|boolean',
        ]);
        return $this->access($request, function ($actor, $leads) use ($id, $data) {
            $query = $leads->where('id', $id);
            abort_unless($query->exists(), 404);
            $metadata = [];
            $lead = $query->first();
            abort_unless($lead, 404);
            if ($data['update_follow_up'] ?? false) {
                $metadata['due_on'] = $data['due_on'] ?? null;
            }
            $changes = $metadata + ['updated_at' => now()];
            if ($data['type'] === 'follow_up' && $lead->status !== 'Completed') {
                $changes['status'] = 'Follow-ups';
            }
            $query->update($changes);
            if (($changes['status'] ?? $lead->status) !== $lead->status) {
                LeadPipeline::event($actor->tenant_id, $id, 'stage', $actor, metadata: ['from' => $lead->status, 'to' => $changes['status']]);
            }
            LeadPipeline::event($actor->tenant_id, $id, $data['type'], $actor, $data['body'], $metadata);
            return response()->noContent();
        });
    }

    public function reply(Request $request, int $id)
    {
        $data = $request->validate(['body' => 'required|string|max:4096', 'send_key' => 'required|uuid']);
        $attempt = $this->access($request, function ($actor, $leads) use ($id, $data) {
            $lead = $leads->where('id', $id)->first();
            abort_unless($lead, 404);
            abort_unless($lead->customer_mobile, 422, 'Add the customer’s mobile number first.');
            $events = DB::table('lead_events')->where('tenant_id', $actor->tenant_id)->where('lead_id', $id);
            abort_unless((clone $events)->where('type', 'whatsapp_in')->where('occurred_at', '>=', now()->subHours(24))->exists(),
                409, 'A customer message within the last 24 hours is required for a WhatsApp text reply.');
            if (DB::table('lead_events')->where('tenant_id', $actor->tenant_id)->where('send_key', $data['send_key'])->exists()) {
                abort(409, 'This send request was already recorded. Check the conversation before sending again.');
            }
            return DB::table('lead_events')->insertGetId([
                'tenant_id' => $actor->tenant_id, 'lead_id' => $id, 'actor_id' => $actor->id, 'actor_name' => $actor->name,
                'type' => 'whatsapp_pending', 'body' => $data['body'], 'send_key' => $data['send_key'], 'occurred_at' => now(),
            ]);
        });

        return $this->access($request, function ($actor, $leads) use ($attempt, $id, $data) {
            $event = DB::table('lead_events')->where('tenant_id', $actor->tenant_id)->where('lead_id', $id)->where('id', $attempt);
            $lead = $leads->where('id', $id)->first();
            if (!$lead) {
                $event->update(['type' => 'whatsapp_failed']);
                return response()->json(['message' => 'This lead is no longer accessible.'], 404);
            }
            try {
                $providerId = WhatsAppBusiness::sendText(WhatsAppBusiness::credentials($actor->tenant_id), $lead->customer_mobile, $data['body'], $data['send_key']);
            } catch (ConnectionException) {
                $event->update(['type' => 'whatsapp_unknown']);
                return response()->json(['message' => 'WhatsApp delivery could not be confirmed. Check the conversation before resending.'], 502);
            } catch (HttpException $error) {
                $event->update(['type' => 'whatsapp_failed']);
                return response()->json(['message' => $error->getMessage()], $error->getStatusCode());
            }
            $event->update(['type' => 'whatsapp_out', 'message_id' => $providerId, 'occurred_at' => now()]);
            return response()->noContent();
        });
    }
}
