<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

class SubscriptionLifecycle
{
    public static function secret(?string $password): ?string
    {
        return $password === null || $password === '' ? null : Crypt::encryptString($password);
    }

    public static function reveal(?string $cipher): ?string
    {
        if ($cipher === null || $cipher === '') {
            return null;
        }
        try {
            return Crypt::decryptString($cipher);
        } catch (\Throwable) {
            return null;
        }
    }

    public static function deadline(object $subscription): Carbon
    {
        return Carbon::parse($subscription->ends_at)->addDays((int) ($subscription->grace_override ?? $subscription->grace_days ?? 0));
    }

    public static function expired(?object $subscription): bool
    {
        if (!$subscription || empty($subscription->ends_at)) {
            return false;
        }
        if (!in_array($subscription->status, ['active', 'trial', 'expired'], true)) {
            return true;
        }

        return now()->greaterThanOrEqualTo(self::deadline($subscription));
    }

    public static function disableAccess(int $tenant, string $status = 'expired'): void
    {
        $now = now();
        DB::table('saas_subscriptions')->where('tenant_id', $tenant)->update(['status' => $status, 'updated_at' => $now]);
        DB::table('tenants')->where('id', $tenant)->whereNull('deleted_at')->update(['active' => false, 'status' => 'inactive', 'updated_at' => $now]);
        DB::table('users')->where('tenant_id', $tenant)->update(['active' => false, 'updated_at' => $now]);
        DB::table('access_tokens')->whereIn('user_id', DB::table('users')->where('tenant_id', $tenant)->select('id'))->delete();
    }

    public static function enableAccess(int $tenant): void
    {
        $now = now();
        DB::table('tenants')->where('id', $tenant)->whereNull('deleted_at')->update(['active' => true, 'status' => 'active', 'updated_at' => $now]);
        DB::table('users')->where('tenant_id', $tenant)->where('role', 'admin')->update(['active' => true, 'updated_at' => $now]);
        DB::table('subscription_notices')->where('tenant_id', $tenant)->delete();
    }

    public static function run(): array
    {
        $reminded = 0;
        $expired = 0;
        $rows = DB::table('saas_subscriptions as subscription')
            ->join('tenants', 'tenants.id', '=', 'subscription.tenant_id')
            ->join('saas_plans as plan', 'plan.id', '=', 'subscription.plan_id')
            ->whereNull('tenants.deleted_at')
            ->get([
                'tenants.id as tenant_id', 'tenants.name as tenant_name', 'tenants.email as tenant_email',
                'subscription.status', 'subscription.starts_at', 'subscription.ends_at', 'subscription.grace_override',
                'plan.grace_days',
            ]);
        foreach ($rows as $row) {
            $deadline = self::deadline($row);
            $days = (int) round(now()->startOfDay()->floatDiffInDays($deadline->copy()->startOfDay()));
            if (self::expired($row) || $days <= 0) {
                if ($row->status !== 'expired') {
                    self::disableAccess((int) $row->tenant_id);
                    self::notice((int) $row->tenant_id, $row->tenant_name, 'expired',
                        'Login disabled — subscription ended',
                        $row->tenant_name.' login ID and password are disabled because the subscription ended on '.$deadline->toFormattedDateString().'. Renew the plan to restore access.');
                    $expired++;
                }
                continue;
            }
            if (!in_array($row->status, ['active', 'trial'], true)) {
                continue;
            }
            if ($days === 10 || $days === 9) {
                $kind = $days === 10 ? 'ending-10' : 'ending-9';
                $wave = $days === 10 ? 'first' : 'second';
                if (self::notice((int) $row->tenant_id, $row->tenant_name, $kind,
                    'Subscription ending in '.$days.' days ('.$wave.' reminder)',
                    $row->tenant_name.' subscription ends on '.$deadline->toFormattedDateString().'. This is reminder '.$wave.' of 2. Renew before the end date to keep the login ID and password active.')) {
                    $reminded++;
                }
            }
        }

        return ['reminded' => $reminded, 'expired' => $expired];
    }

    private static function notice(int $tenant, string $name, string $kind, string $title, string $body): bool
    {
        if (DB::table('subscription_notices')->where('tenant_id', $tenant)->where('kind', $kind)->exists()) {
            return false;
        }
        $now = now();
        $announcement = DB::table('platform_announcements')->insertGetId([
            'tenant_id' => $tenant, 'title' => $title, 'body' => $body, 'publish_at' => $now, 'sent_at' => $now,
            'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('tenant_announcements')->insertOrIgnore(['tenant_id' => $tenant, 'announcement_id' => $announcement]);
        DB::table('subscription_notices')->insert(['tenant_id' => $tenant, 'kind' => $kind, 'sent_at' => $now]);
        return true;
    }
}
