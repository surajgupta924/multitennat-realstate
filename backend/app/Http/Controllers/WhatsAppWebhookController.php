<?php

namespace App\Http\Controllers;

use App\Services\LeadPipeline;
use App\Services\TenantAccess;
use App\Services\WhatsAppBusiness;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class WhatsAppWebhookController extends Controller
{
    public function verify(Request $request, int $tenant)
    {
        $token = WhatsAppBusiness::credentials($tenant)['verify_token'] ?? '';
        $provided = $request->query('hub_verify_token', $request->query('hub.verify_token'));
        $challenge = $request->query('hub_challenge', $request->query('hub.challenge'));
        abort_unless($token !== '' && is_string($provided) && hash_equals($token, $provided)
            && $request->query('hub_mode', $request->query('hub.mode')) === 'subscribe'
            && is_string($challenge) && ctype_digit($challenge), 403);
        return response($challenge)->header('Content-Type', 'text/plain');
    }

    public function receive(Request $request, int $tenant)
    {
        $credentials = WhatsAppBusiness::credentials($tenant);
        $secret = $credentials['app_secret'] ?? '';
        $signature = $request->header('X-Hub-Signature-256', '');
        abort_unless($secret !== '' && hash_equals('sha256='.hash_hmac('sha256', $request->getContent(), $secret), $signature), 403);
        abort_unless($request->input('object') === 'whatsapp_business_account', 400);
        foreach ($request->input('entry', []) as $entry) {
            if (($entry['id'] ?? null) !== ($credentials['business_account_id'] ?? '')) {
                continue;
            }
            foreach ($entry['changes'] ?? [] as $change) {
                $value = $change['value'] ?? [];
                if (data_get($value, 'metadata.phone_number_id') !== ($credentials['phone_number_id'] ?? '')) {
                    continue;
                }
                $echo = ($change['field'] ?? null) === 'smb_message_echoes';
                foreach ($value[$echo ? 'message_echoes' : 'messages'] ?? [] as $message) {
                    $this->saveMessage($tenant, $message, $value['contacts'] ?? [], $echo);
                }
                foreach ($value['statuses'] ?? [] as $status) {
                    $this->saveDelivery($tenant, $status);
                }
            }
        }
        return response()->json(['received' => true]);
    }

    private function saveDelivery(int $tenant, array $receipt): void
    {
        $message = $receipt['id'] ?? '';
        $state = $receipt['status'] ?? '';
        $time = $receipt['timestamp'] ?? '';
        $ranking = ['sent' => 1, 'failed' => 2, 'delivered' => 3, 'read' => 4];
        if (!is_string($message) || $message === '' || strlen($message) > 255 || !is_string($state)
            || !isset($ranking[$state]) || !ctype_digit((string) $time)) {
            return;
        }
        DB::transaction(function () use ($tenant, $receipt, $message, $state, $time, $ranking) {
            if (!DB::table('tenants')->where('id', $tenant)->lockForUpdate()->first()) {
                return;
            }
            $events = DB::table('lead_events')->where('tenant_id', $tenant)->where('type', 'like', 'whatsapp_%')->where('type', '<>', 'whatsapp_in');
            $event = (clone $events)->where('message_id', $message)->first();
            $key = $receipt['biz_opaque_callback_data'] ?? null;
            if (!$event && is_string($key) && Str::isUuid($key)) {
                $event = (clone $events)->where('send_key', $key)->whereNull('message_id')->first();
            }
            if (!$event) {
                return;
            }
            $metadata = json_decode($event->metadata ?? '{}', true, flags: JSON_THROW_ON_ERROR);
            $old = $metadata['delivery']['status'] ?? '';
            if (($ranking[$old] ?? 0) > $ranking[$state] || ($metadata['delivery']['timestamp'] ?? 0) > (int) $time) {
                return;
            }
            $metadata['delivery'] = ['status' => $state, 'timestamp' => (int) $time];
            $events->where('id', $event->id)->update([
                'message_id' => $message, 'type' => $state === 'failed' ? 'whatsapp_failed' : 'whatsapp_out',
                'metadata' => json_encode($metadata, JSON_THROW_ON_ERROR),
            ]);
        }, 5);
    }

    private function saveMessage(int $tenantId, array $message, array $contacts, bool $echo): void
    {
        $mobile = '+'.($message[$echo ? 'to' : 'from'] ?? '');
        $id = $message['id'] ?? '';
        if (!preg_match('/^\+[1-9][0-9]{7,14}$/D', $mobile) || !is_string($id) || $id === '' || strlen($id) > 255) {
            return;
        }
        DB::transaction(function () use ($tenantId, $message, $contacts, $echo, $mobile, $id) {
            $tenant = DB::table('tenants')->where('id', $tenantId)->lockForUpdate()->first();
            if (!$tenant || DB::table('lead_events')->where('tenant_id', $tenantId)->where('message_id', $id)->exists()) {
                return;
            }
            $policy = TenantAccess::policy($tenant);
            if (!$policy['allowed'] || !in_array('leads', $policy['features'], true)) {
                return;
            }
            $type = $message['type'] ?? 'unknown';
            $content = $message[$type] ?? [];
            $body = data_get($content, 'body') ?? data_get($content, 'caption') ?? data_get($content, 'title')
                ?? data_get($content, 'button_reply.title') ?? data_get($content, 'list_reply.title')
                ?? data_get($content, 'text') ?? data_get($content, 'address') ?? '['.$type.']';
            $body = is_string($body) ? $body : '['.$type.']';
            $customer = DB::table('estate_records')->where('tenant_id', $tenantId)->where('kind', 'leads')->where('customer_mobile', $mobile);
            $existing = $customer->first();
            $lead = $existing?->id;
            $contact = collect($contacts)->firstWhere('wa_id', ltrim($mobile, '+'));
            $name = data_get($contact, 'profile.name');
            $name = is_string($name) && trim($name) !== '' ? Str::limit(trim($name), 200, '') : null;
            $flowReply = data_get($content, 'nfm_reply.response_json');
            $fields = is_string($flowReply) ? json_decode($flowReply, true) : [];
            $enquiry = [];
            if (!$echo) {
                foreach (['property_requirement' => 500, 'preferred_location' => 255, 'property_type' => 255] as $field => $length) {
                    $value = $fields[$field] ?? null;
                    if (is_string($value) && trim($value) !== '' && empty($existing?->{$field})) {
                        $enquiry[$field] = Str::limit(trim($value), $length, '');
                    }
                }
                $budget = $fields['budget'] ?? null;
                if (is_numeric($budget) && $budget >= 0 && $budget <= 999999999999.99 && $existing?->amount === null) {
                    $enquiry['amount'] = $budget;
                }
                if ($type === 'location' && empty($existing?->preferred_location)) {
                    $enquiry['preferred_location'] = Str::limit($body, 255, '');
                }
            }
            if (!$lead) {
                LeadPipeline::enforceCapacity($tenantId, $policy['limits']);
                $assignee = LeadPipeline::nextAssignee($tenantId);
                $lead = DB::table('estate_records')->insertGetId($enquiry + [
                    'tenant_id' => $tenantId, 'kind' => 'leads', 'status' => 'Cool', 'assignee_id' => $assignee,
                    'name' => $name ?? $mobile,
                    'customer_mobile' => $mobile, 'lead_source' => 'WhatsApp',
                    'property_requirement' => $echo ? null : Str::limit($body, 500, ''),
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                LeadPipeline::event($tenantId, $lead, 'stage', metadata: ['from' => null, 'to' => 'Cool']);
                LeadPipeline::assigned($tenantId, $lead, null, $assignee);
            } else {
                if ($existing->name === $mobile && $name !== null) {
                    $enquiry['name'] = $name;
                }
                if ($enquiry) {
                    $customer->update($enquiry + ['updated_at' => now()]);
                }
            }
            $time = ctype_digit((string) ($message['timestamp'] ?? ''))
                ? Carbon::createFromTimestampUTC((int) $message['timestamp']) : now();
            LeadPipeline::event($tenantId, $lead, $echo ? 'whatsapp_out' : 'whatsapp_in', body: $body,
                metadata: ['type' => $type, 'content' => $content, 'referral' => $message['referral'] ?? null], messageId: $id, time: $time);
        }, 5);
    }
}
