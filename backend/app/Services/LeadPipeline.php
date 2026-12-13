<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class LeadPipeline
{
    public const STAGES = ['Cool', 'Warm', 'Hot', 'Follow-ups', 'Completed'];

    public static function employees(int $tenant)
    {
        return DB::table('users')->where('tenant_id', $tenant)->where('role', 'employee');
    }

    public static function nextAssignee(int $tenant): ?int
    {
        $cursor = DB::table('tenants')->where('id', $tenant)->value('last_lead_assignee_id');
        $active = self::employees($tenant)->where('active', true)->orderBy('id');
        $next = (clone $active)->where('id', '>', $cursor ?? 0)->value('id') ?? $active->value('id');
        if ($next !== null) {
            DB::table('tenants')->where('id', $tenant)->update(['last_lead_assignee_id' => $next]);
        }
        return $next;
    }

    public static function fillUnassigned(int $tenant): int
    {
        $claimed = 0;
        foreach (DB::table('estate_records')->where('tenant_id', $tenant)->where('kind', 'leads')->whereNull('assignee_id')->orderBy('id')->pluck('id') as $lead) {
            $to = self::nextAssignee($tenant);
            if ($to === null) {
                break;
            }
            DB::table('estate_records')->where('id', $lead)->update(['assignee_id' => $to, 'updated_at' => now()]);
            self::assigned($tenant, $lead, null, $to);
            $claimed++;
        }
        return $claimed;
    }

    public static function event(int $tenant, int $lead, string $type, ?object $actor = null, ?string $body = null, array $metadata = [], ?string $messageId = null, $time = null): void
    {
        DB::table('lead_events')->insert([
            'tenant_id' => $tenant, 'lead_id' => $lead, 'type' => $type,
            'actor_id' => $actor?->id, 'actor_name' => $actor?->name, 'body' => $body,
            'metadata' => $metadata ? json_encode($metadata, JSON_THROW_ON_ERROR | JSON_INVALID_UTF8_SUBSTITUTE) : null,
            'message_id' => $messageId, 'occurred_at' => $time ?? now(),
        ]);
    }

    public static function assigned(int $tenant, int $lead, ?int $from, ?int $to, ?object $actor = null): void
    {
        $names = self::employees($tenant)->whereIn('id', array_filter([$from, $to]))->pluck('name', 'id');
        self::event($tenant, $lead, 'assignment', $actor, metadata: [
            'from_id' => $from, 'to_id' => $to, 'from' => $names[$from] ?? null, 'to' => $names[$to] ?? null,
        ]);
    }

    public static function enforceCapacity(int $tenant, array $limits): void
    {
        $inventory = DB::table('estate_records')->where('tenant_id', $tenant);
        foreach (['records', 'leads'] as $key) {
            if (isset($limits[$key])) {
                TenantAccess::enforceLimit($limits, $key, ($key === 'leads' ? (clone $inventory)->where('kind', 'leads') : $inventory)->count());
            }
        }
    }
}
