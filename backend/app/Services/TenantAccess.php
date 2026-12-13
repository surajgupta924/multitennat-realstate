<?php

namespace App\Services;

use App\Http\Controllers\WorkspaceController;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class TenantAccess
{
    public const EXTRA_FEATURES = ['members', 'support', 'integrations'];
    public const LIMITS = ['users', 'admins', 'employees', 'records', 'properties', 'active_properties', 'leads', 'document_bytes'];

    public static function features(): array
    {
        return [...array_keys(WorkspaceController::STATUSES), ...self::EXTRA_FEATURES];
    }

    public static function policy(object $tenant, ?object $actor = null): array
    {
        $subscription = DB::table('saas_subscriptions as subscription')->join('saas_plans as plan', 'plan.id', '=', 'subscription.plan_id')
            ->where('subscription.tenant_id', $tenant->id)
            ->first(['subscription.status', 'subscription.ends_at', 'subscription.grace_override', 'plan.features', 'plan.limits', 'plan.grace_days']);
        $features = $subscription ? self::decode($subscription->features) : self::features();
        if ($subscription && !in_array('expenses', $features, true)) {
            $features[] = 'expenses';
        }
        $overrides = self::decode($tenant->feature_overrides);
        foreach ($overrides as $key => $enabled) {
            $features = array_values(array_diff($features, [$key]));
            if ($enabled) {
                $features[] = $key;
            }
        }
        if ($actor?->role === 'admin' && $actor->module_permissions !== null) {
            $features = array_values(array_intersect($features, self::decode($actor->module_permissions)));
        }
        $access = $tenant->active && $tenant->deleted_at === null
            && ($tenant->status === null || $tenant->status === 'active');
        if ($subscription) {
            $access = $access && in_array($subscription->status, ['active', 'trial'], true)
                && !now()->greaterThanOrEqualTo(Carbon::parse($subscription->ends_at)->addDays($subscription->grace_override ?? $subscription->grace_days));
        }

        return ['allowed' => $access, 'features' => $features,
            'limits' => array_replace(self::decode($subscription?->limits), self::decode($tenant->limit_overrides)),
            'subscription' => $subscription?->status];
    }

    public static function locked(object $actor, string $feature): array
    {
        $tenant = DB::table('tenants')->where('id', $actor->tenant_id)->lockForUpdate()->first();
        abort_unless($tenant, 403, 'Workspace access unavailable.');
        $current = DB::table('users')->where('tenant_id', $tenant->id)->where('id', $actor->id)
            ->first(['active', 'role', 'module_permissions']);
        abort_unless($current?->active && $current->role === $actor->role, 403, 'Workspace access unavailable.');
        $policy = self::policy($tenant, $current);
        abort_unless($policy['allowed'] && in_array($feature, $policy['features'], true), 403, 'This module is unavailable for your account.');
        return $policy;
    }

    public static function enforceLimit(array $limits, string $key, int $used): void
    {
        abort_if(isset($limits[$key]) && $used >= $limits[$key], 409, 'Your workspace has reached its '.$key.' limit.');
    }

    public static function decode(?string $value): array
    {
        return $value === null ? [] : json_decode($value, true, flags: JSON_THROW_ON_ERROR);
    }
}
