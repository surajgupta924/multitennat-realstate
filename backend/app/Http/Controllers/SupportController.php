<?php

namespace App\Http\Controllers;

use App\Services\OperatorSecurity;
use App\Services\PlatformAudit;
use App\Services\TenantAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class SupportController extends WorkspaceController
{
    private const SLA_HOURS = ['low' => 72, 'normal' => 24, 'high' => 8, 'urgent' => 2];

    private function scope(object $actor)
    {
        $isPlatform = $actor->role === 'superadmin';
        abort_unless($isPlatform || $actor->role === 'admin', 403);
        return DB::table('support_tickets')
            ->when(!$isPlatform, fn ($query) => $query->where('support_tickets.tenant_id', $actor->tenant_id));
    }

    private function readActor(Request $request): object
    {
        $actor = $this->actor($request);
        abort_if($actor->role === 'superadmin' && !OperatorSecurity::permitted($request, $actor, 'support'), 403);
        if ($actor->role === 'admin') {
            $tenant = DB::table('tenants')->find($actor->tenant_id);
            abort_unless(in_array('support', TenantAccess::policy($tenant, $actor)['features'], true), 403);
        }
        return $actor;
    }

    public function tickets(Request $request)
    {
        $actor = $this->readActor($request);
        $data = $request->validate(['q' => 'nullable|string|max:100', 'status' => 'nullable|in:open,in_progress,resolved', 'page' => 'nullable|integer|min:1']);
        return $this->scope($actor)->join('tenants', 'tenants.id', '=', 'support_tickets.tenant_id')
            ->leftJoin('users', 'users.id', '=', 'support_tickets.assigned_to')
            ->when($data['q'] ?? null, fn ($query, $q) => $query->where('title', 'like', '%'.$q.'%'))
            ->when($data['status'] ?? null, fn ($query, $status) => $query->where('support_tickets.status', $status))
            ->latest('support_tickets.id')->paginate(25, ['support_tickets.*', 'tenants.name as tenant_name', 'users.name as assignee']);
    }

    public function ticket(Request $request, int $id): array
    {
        $actor = $this->readActor($request);
        $ticket = $this->scope($actor)->where('id', $id)->first();
        abort_unless($ticket, 404);
        $messages = DB::table('support_messages as message')->join('users as author', 'author.id', '=', 'message.author_id')
            ->where('message.ticket_id', $id)->when($actor->role !== 'superadmin', fn ($query) => $query->where('message.internal', false))
            ->orderBy('message.id')->get(['message.id', 'message.body', 'message.internal', 'message.created_at', 'author.name']);
        return [
            'ticket' => $ticket, 'messages' => $messages,
            'operators' => $actor->role === 'superadmin' ? DB::table('users')->where('role', 'superadmin')->where('active', true)->get(['id', 'name']) : [],
        ];
    }

    public function createTicket(Request $request): array
    {
        $actor = $this->actor($request);
        abort_unless($actor->role === 'admin', 403);
        $data = $request->validate(['title' => 'required|string|max:180', 'body' => 'required|string|max:10000', 'priority' => ['required', Rule::in(array_keys(self::SLA_HOURS))]]);
        return DB::transaction(function () use ($request, $actor, $data) {
            TenantAccess::locked($actor, 'support');
            $id = DB::table('support_tickets')->insertGetId([
                'tenant_id' => $actor->tenant_id, 'opened_by' => $actor->id, 'title' => $data['title'],
                'status' => 'open', 'priority' => $data['priority'], 'due_at' => now()->addHours(self::SLA_HOURS[$data['priority']]),
                'created_at' => now(), 'updated_at' => now(),
            ]);
            $this->message($id, $actor->id, $data['body'], false);
            PlatformAudit::write($request, 'support.opened', $actor->id, $actor->tenant_id, $id);
            return ['id' => $id];
        });
    }

    public function reply(Request $request, int $id): array
    {
        $actor = $this->readActor($request);
        $data = $request->validate(['body' => 'required|string|max:10000', 'internal' => $actor->role === 'superadmin' ? 'sometimes|boolean' : 'prohibited']);
        return DB::transaction(function () use ($request, $actor, $id, $data) {
            if ($actor->role === 'admin') {
                TenantAccess::locked($actor, 'support');
            }
            $ticket = $this->scope($actor)->where('id', $id)->lockForUpdate()->first();
            abort_unless($ticket, 404);
            abort_if($ticket->status === 'resolved', 409, 'Reopen this ticket before replying.');
            $internal = $data['internal'] ?? false;
            $this->message($id, $actor->id, $data['body'], $internal);
            PlatformAudit::write($request, $internal ? 'support.note_added' : 'support.replied', $actor->id, $ticket->tenant_id, $id);
            return ['id' => $id];
        });
    }

    public function updateTicket(Request $request, int $id): array
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'support'), 403);
        $data = $request->validate([
            'status' => 'required|in:open,in_progress,resolved',
            'priority' => ['required', Rule::in(array_keys(self::SLA_HOURS))],
            'assigned_to' => ['present', 'nullable', Rule::exists('users', 'id')->where('role', 'superadmin')->where('active', true)],
        ]);
        return DB::transaction(function () use ($request, $actor, $id, $data) {
            $query = $this->scope($actor)->where('id', $id);
            $ticket = $query->lockForUpdate()->first();
            abort_unless($ticket, 404);
            $dueAt = $ticket->due_at;
            if (self::SLA_HOURS[$data['priority']] < self::SLA_HOURS[$ticket->priority]) {
                $dueAt = min($dueAt, now()->addHours(self::SLA_HOURS[$data['priority']])->toDateTimeString());
            }
            $query->update($data + [
                'due_at' => $dueAt,
                'resolved_at' => $data['status'] === 'resolved' ? ($ticket->resolved_at ?? now()) : null,
                'updated_at' => now(),
            ]);
            PlatformAudit::write($request, 'support.updated', $actor->id, $ticket->tenant_id, $id, $data);
            return ['id' => $id];
        });
    }

    private function message(int $ticket, int $actor, string $body, bool $internal): void
    {
        DB::table('support_messages')->insert([
            'ticket_id' => $ticket, 'author_id' => $actor, 'body' => $body, 'internal' => $internal, 'created_at' => now(),
        ]);
    }
}
