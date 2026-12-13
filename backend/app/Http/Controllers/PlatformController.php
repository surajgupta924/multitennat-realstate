<?php

namespace App\Http\Controllers;

use App\Jobs\PublishAnnouncement;
use App\Services\OperatorSecurity;
use App\Services\PlatformAudit;
use App\Services\PlatformSettings;
use App\Services\TenantAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class PlatformController extends WorkspaceController
{
    private const TABLES = [
        'plans' => ['saas_plans', 'name'],
        'subscriptions' => ['saas_subscriptions', 'tenant_name'],
        'billing' => ['saas_payments', 'reference'],
        'integrations' => ['tenant_integrations', 'provider'],
        'audit' => ['platform_audit', 'event'],
        'sessions' => ['access_tokens', 'name'],
        'tenants' => ['tenants', 'name'],
        'members' => ['users', 'name'],
        'failed-jobs' => ['failed_jobs', 'queue'],
        'announcements' => ['platform_announcements', 'title'],
    ];
    private const PROVIDERS = IntegrationController::PROVIDERS;

    private function operator(Request $request, string $permission)
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, $permission), 403);
        return $actor;
    }

    public function summary(Request $request): array
    {
        $this->operator($request, 'overview');
        $filters = $request->validate([
            'from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
            'tenant_id' => 'nullable|integer|min:1', 'plan_id' => 'nullable|integer|min:1',
            'status' => 'nullable|in:active,pending,inactive,deactivated,suspended',
        ]);
        $range = function ($query, string $column) use ($filters) {
            return $query->when($filters['from'] ?? null, fn ($q, $date) => $q->where($column, '>=', $date))
                ->when($filters['to'] ?? null, fn ($q, $date) => $q->where($column, '<', Carbon::parse($date)->addDay()));
        };
        $state = "COALESCE(status, CASE WHEN active = 1 THEN 'active' ELSE 'inactive' END)";
        $tenants = DB::table('tenants')->whereNull('deleted_at')
            ->when($filters['tenant_id'] ?? null, fn ($q, $id) => $q->where('tenants.id', $id))
            ->when($filters['plan_id'] ?? null, fn ($q, $id) => $q->whereIn('tenants.id', DB::table('saas_subscriptions')->where('plan_id', $id)->select('tenant_id')))
            ->when($filters['status'] ?? null, fn ($q, $status) => $q->whereRaw("$state = ?", [$status]));
        $tenantIds = (clone $tenants)->select('tenants.id');
        $counts = (clone $tenants)->selectRaw("COALESCE(status, CASE WHEN active = 1 THEN 'active' ELSE 'inactive' END) AS state, COUNT(*) AS total")
            ->groupBy('state')->pluck('total', 'state');
        $users = DB::table('users')->whereIn('tenant_id', clone $tenantIds)
            ->selectRaw('users.role, COUNT(*) AS total')->groupBy('users.role')->pluck('total', 'users.role');
        $invoices = DB::table('saas_payments')->whereIn('tenant_id', clone $tenantIds);
        $paid = (clone $invoices)->where('status', 'paid');
        $revenue = $range(clone $paid, 'paid_at')->selectRaw('currency, SUM(total_minor) AS total')
            ->groupBy('currency')->get();
        $subscriptions = ['active' => 0, 'trial' => 0, 'expired' => 0, 'suspended' => 0, 'cancelled' => 0];
        foreach (DB::table('saas_subscriptions as s')->join('saas_plans as p', 'p.id', '=', 's.plan_id')
            ->whereIn('s.tenant_id', clone $tenantIds)
            ->select('s.status', 's.ends_at', 's.grace_override', 'p.grace_days')->cursor() as $subscription) {
            $state = in_array($subscription->status, ['active', 'trial'], true)
                && now()->greaterThanOrEqualTo(Carbon::parse($subscription->ends_at)->addDays($subscription->grace_override ?? $subscription->grace_days))
                ? 'expired' : $subscription->status;
            $subscriptions[$state]++;
        }
        $month = now()->startOfMonth()->subMonths(11);
        $growth = $range((clone $tenants)->where('created_at', '>=', $month), 'created_at')
            ->selectRaw('SUBSTR(created_at, 1, 7) AS month, COUNT(*) AS total')->groupBy('month')->pluck('total', 'month');
        $monthlySeries = $range((clone $paid)->where('paid_at', '>=', $month), 'paid_at')
            ->selectRaw('SUBSTR(paid_at, 1, 7) AS month, currency, SUM(total_minor) AS total')->groupBy('month', 'currency')->get();
        $inventory = $range(DB::table('estate_records')->whereIn('tenant_id', clone $tenantIds), 'created_at');
        $properties = (clone $inventory)->where('kind', 'properties')
            ->selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');
        $periods = [];
        for ($i = 0; $i < 12; $i++) {
            $key = $month->format('Y-m');
            $periods[] = ['month' => $key, 'tenants' => $growth->get($key, 0)];
            $month->addMonth();
        }
        $reportTime = now(PlatformSettings::current()['timezone']);
        $financialPeriod = fn ($date) => (clone $paid)->where('paid_at', '>=', $date->utc())
            ->selectRaw('currency, SUM(total_minor) AS total')->groupBy('currency')->get();

        return [
            'tenant_statuses' => $counts, 'users' => $users, 'revenue' => $revenue,
            'monthly_revenue' => $financialPeriod($reportTime->copy()->startOfMonth()), 'yearly_revenue' => $financialPeriod($reportTime->copy()->startOfYear()),
            'subscriptions' => $subscriptions, 'pending_payments' => (clone $invoices)->where('status', 'pending')->count(),
            'properties' => $properties, 'leads' => (clone $inventory)->where('kind', 'leads')->count(),
            'revenue_series' => $monthlySeries,
            'plan_options' => DB::table('saas_plans')->orderBy('name')->get(['id', 'name']),
            'recent_tenants' => $range(clone $tenants, 'created_at')->latest('id')->limit(8)->get(['id', 'name', 'status', 'created_at']),
            'growth' => $periods, 'recent' => $range(DB::table('platform_audit'), 'created_at')
                ->when(array_filter(array_intersect_key($filters, array_flip(['tenant_id', 'plan_id', 'status']))), fn ($q) => $q->whereIn('tenant_id', clone $tenantIds))
                ->latest('id')->limit(8)->get(['event', 'tenant_id', 'created_at']),
        ];
    }

    public function index(Request $request, string $resource)
    {
        abort_unless(isset(self::TABLES[$resource]), 404);
        $this->operator($request, $resource === 'failed-jobs' ? 'operations' : $resource);
        [$table, $search] = self::TABLES[$resource];
        $filters = $request->validate([
            'q' => 'nullable|string|max:100', 'tenant_id' => 'nullable|integer|exists:tenants,id', 'direction' => 'nullable|in:asc,desc',
            'page' => 'nullable|integer|min:1|max:100000', 'per_page' => 'nullable|integer|min:10|max:100',
            'archived' => 'nullable|boolean',
            'subject_id' => 'nullable|integer|min:1',
            'role' => 'nullable|in:admin,employee',
            'category' => 'nullable|in:login',
            'from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d|after_or_equal:from',
            'export' => 'nullable|in:csv',
        ]);
        $query = DB::table($table);
        $key = $table.'.id';
        $columns = [$table.'.*'];
        if ($resource === 'subscriptions') {
            $query->join('tenants', 'tenants.id', '=', $table.'.tenant_id')->join('saas_plans', 'saas_plans.id', '=', $table.'.plan_id');
            $columns = [$table.'.*', 'tenants.name as tenant_name', 'saas_plans.name as plan_name', 'saas_plans.grace_days'];
            $search = 'tenants.name';
            $key = $table.'.tenant_id';
        } elseif ($resource === 'sessions') {
            $query->join('users', 'users.id', '=', $table.'.user_id')->where('expires_at', '>', now())->whereNotNull('session_id');
            $columns = ['session_id', 'user_id', 'ip_address', $table.'.created_at', 'expires_at', 'users.name', 'users.email', 'users.tenant_id'];
            $key = $table.'.created_at';
        } elseif ($resource === 'integrations') {
            $columns = ['id', 'tenant_id', 'provider', 'updated_at'];
        } elseif ($resource === 'members') {
            $query->whereNotNull('users.tenant_id')
                ->join('tenants', 'tenants.id', '=', 'users.tenant_id')
                ->leftJoin('saas_subscriptions as subscription', 'subscription.tenant_id', '=', 'users.tenant_id')
                ->leftJoin('saas_plans as plan', 'plan.id', '=', 'subscription.plan_id')
                ->when($filters['role'] ?? null, fn ($q, $role) => $q->where('users.role', $role));
            $columns = [
                'users.id', 'users.tenant_id', 'users.name', 'users.email', 'users.role', 'users.active', 'users.mobile',
                'users.whatsapp_number', 'users.avatar_url', 'users.employee_code', 'users.designation', 'users.address',
                'users.emergency_contact', 'users.module_permissions', 'users.created_at',
                'tenants.name as tenant_name', 'tenants.organization_code', 'tenants.logo_url', 'tenants.primary_color',
                'tenants.login_secret', 'tenants.active as tenant_active', 'tenants.deleted_at as tenant_deleted_at',
                'subscription.status as subscription_status', 'subscription.starts_at', 'subscription.ends_at',
                'subscription.grace_override', 'plan.grace_days', 'plan.name as plan_name',
            ];
            $search = 'users.name';
        } elseif ($resource === 'tenants') {
            $query->whereNull('deleted_at', 'and', (bool) ($filters['archived'] ?? false))
                ->leftJoin('saas_subscriptions as subscription', 'subscription.tenant_id', '=', 'tenants.id')
                ->leftJoin('saas_plans as plan', 'plan.id', '=', 'subscription.plan_id');
            $columns = ['tenants.id', 'tenants.name', 'tenants.slug', 'tenants.organization_code', 'tenants.status', 'tenants.active',
                'tenants.email', 'tenants.logo_url', 'tenants.business_details', 'tenants.verified_at', 'tenants.feature_overrides',
                'tenants.limit_overrides', 'tenants.business_type', 'tenants.mobile', 'tenants.favicon_url', 'tenants.primary_color',
                'tenants.secondary_color', 'tenants.created_at', 'tenants.deleted_at', 'tenants.login_secret',
                'subscription.status as subscription_status', 'subscription.starts_at', 'subscription.ends_at', 'subscription.grace_override',
                'plan.name as plan_name', 'plan.grace_days'];
        } elseif ($resource === 'failed-jobs') {
            $columns = ['id', 'uuid', 'connection', 'queue', 'failed_at'];
        }
        if (!empty($filters['tenant_id']) && !in_array($resource, ['plans', 'failed-jobs'], true)) {
            $tenantColumn = match ($resource) {
                'tenants' => $table.'.id',
                'sessions' => 'users.tenant_id',
                default => $table.'.tenant_id',
            };
            $query->where(function ($q) use ($tenantColumn, $filters, $resource) {
                $q->where($tenantColumn, $filters['tenant_id']);
                if ($resource === 'announcements') {
                    $q->orWhereJsonContains('tenant_ids', (int) $filters['tenant_id']);
                }
            });
        }
        if (!empty($filters['q'])) {
            $term = '%'.$filters['q'].'%';
            $query->where(function ($q) use ($search, $term, $resource) {
                $q->where($search, 'like', $term);
                if ($resource === 'billing') {
                    $q->orWhere('transaction_id', 'like', $term);
                } elseif (in_array($resource, ['members', 'sessions'], true)) {
                    $q->orWhere('users.email', 'like', $term);
                } elseif ($resource === 'tenants') {
                    $q->orWhere('tenants.organization_code', 'like', $term)
                        ->orWhereIn('tenants.id', DB::table('users')->select('tenant_id')->where('role', 'admin')->where('email', 'like', $term));
                }
            });
        }
        if ($resource === 'audit' && !empty($filters['subject_id'])) {
            $query->where('subject_id', $filters['subject_id']);
        }
        if ($resource === 'audit' && ($filters['category'] ?? null) === 'login') {
            $query->whereIn('event', ['auth.login', 'auth.login_failed', 'auth.logout', 'auth.session_revoked']);
        }
        if (in_array($resource, ['audit', 'billing'], true)) {
            $query->when($filters['from'] ?? null, fn ($q, $value) => $q->where('created_at', '>=', $value))
                ->when($filters['to'] ?? null, fn ($q, $value) => $q->where('created_at', '<', Carbon::parse($value)->addDay()));
        }
        $query->orderBy($key, $filters['direction'] ?? 'desc');
        if ($resource === 'sessions') {
            $query->orderBy('session_id');
        }
        if (!empty($filters['export'])) {
            abort_unless(in_array($resource, ['audit', 'billing'], true), 422);
            $headers = $resource === 'billing'
                ? ['id', 'tenant_id', 'reference', 'transaction_id', 'payment_method', 'description', 'subtotal_minor', 'tax_basis_points', 'total_minor', 'currency', 'status', 'paid_at', 'created_at']
                : ['id', 'tenant_id', 'actor_id', 'subject_id', 'event', 'ip_address', 'created_at'];
            $actor = $this->actor($request);
            PlatformAudit::write($request, 'report.exported', $actor->id, $filters['tenant_id'] ?? null, details: ['report' => $resource]);
            return $this->csv('estateflow-'.$resource, $headers, $query->select($headers)->cursor());
        }
        $result = $query->paginate($filters['per_page'] ?? 25, $columns);
        if ($resource === 'tenants') {
            $ids = collect($result->items())->pluck('id');
            $admins = DB::table('users')->whereIn('tenant_id', $ids)->where('role', 'admin')->orderBy('id')
                ->get(['tenant_id', 'email', 'active'])->unique('tenant_id')->keyBy('tenant_id');
            $notices = DB::table('subscription_notices')->whereIn('tenant_id', $ids)->orderBy('sent_at')->get()->groupBy('tenant_id');
            foreach ($result->items() as $row) {
                $admin = $admins->get($row->id);
                $expired = \App\Services\SubscriptionLifecycle::expired((object) [
                    'status' => $row->subscription_status, 'ends_at' => $row->ends_at,
                    'grace_override' => $row->grace_override, 'grace_days' => $row->grace_days,
                ]);
                $row->login_id = $admin->email ?? null;
                $row->login_enabled = (bool) ($row->active && $admin?->active && !$expired && $row->deleted_at === null);
                $row->login_password = \App\Services\SubscriptionLifecycle::reveal($row->login_secret);
                $row->days_left = $row->ends_at ? (int) now()->startOfDay()->diffInDays(\Illuminate\Support\Carbon::parse($row->ends_at)->startOfDay(), false) : null;
                $row->notices = ($notices->get($row->id) ?? collect())->values();
                unset($row->login_secret);
            }
        }
        if ($resource === 'members') {
            foreach ($result->items() as $row) {
                $expired = \App\Services\SubscriptionLifecycle::expired((object) [
                    'status' => $row->subscription_status, 'ends_at' => $row->ends_at,
                    'grace_override' => $row->grace_override, 'grace_days' => $row->grace_days,
                ]);
                $row->login_id = $row->email;
                $row->login_enabled = (bool) ($row->active && $row->tenant_active && !$expired && $row->tenant_deleted_at === null);
                $row->login_password = $row->role === 'admin' ? \App\Services\SubscriptionLifecycle::reveal($row->login_secret) : null;
                unset($row->login_secret);
            }
        }
        return $result;
    }

    public function plan(Request $request, ?int $id = null): array
    {
        $actor = $this->operator($request, 'plans');
        abort_if($request->isMethod('POST') === ($id !== null), 405);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120', Rule::unique('saas_plans')->ignore($id)],
            'interval_months' => 'required|integer|in:1,3,6,12',
            'price_minor' => 'required|integer|min:0|max:100000000000',
            'currency' => 'required|in:INR,USD,EUR,GBP',
            'trial_days' => 'required|integer|min:0|max:365',
            'grace_days' => 'required|integer|min:0|max:90',
            'active' => 'required|boolean',
            'features' => 'present|array|max:20',
            'features.*' => [Rule::in(TenantAccess::features()), 'distinct'],
            'limits' => 'present|array:'.implode(',', TenantAccess::LIMITS),
            'limits.*' => 'integer|min:0|max:1000000000',
        ]);
        return DB::transaction(function () use ($request, $actor, $id, $data) {
            $data['features'] = json_encode($data['features'], JSON_THROW_ON_ERROR);
            $data['limits'] = json_encode($data['limits'], JSON_THROW_ON_ERROR);
            $data['updated_at'] = now();
            if ($id === null) {
                $id = DB::table('saas_plans')->insertGetId($data + ['created_at' => now()]);
            } else {
                $query = DB::table('saas_plans')->where('id', $id);
                abort_unless($query->lockForUpdate()->first(), 404);
                $query->update($data);
            }
            PlatformAudit::write($request, 'plan.saved', $actor->id, null, $id);
            return ['id' => $id];
        });
    }

    public function planOptions(Request $request)
    {
        $this->operator($request, 'subscriptions');
        return DB::table('saas_plans')->where('active', true)->orderBy('name')->get(['id', 'name']);
    }

    public function subscription(Request $request, int $tenant): array
    {
        $actor = $this->operator($request, 'subscriptions');
        $data = $request->validate([
            'action' => 'required|in:assign,trial,renew,suspend,resume,cancel',
            'plan_id' => 'required_if:action,assign,trial|nullable|integer',
        ]);
        return DB::transaction(function () use ($request, $actor, $tenant, $data) {
            $this->lockedTenant($tenant);
            $current = DB::table('saas_subscriptions')->where('tenant_id', $tenant)->first();
            $action = $data['action'];
            $now = now();
            if (in_array($action, ['assign', 'trial'], true)) {
                $plan = DB::table('saas_plans')->where('active', true)->find($data['plan_id']);
                abort_unless($plan, 422, 'Select an active plan.');
                abort_if($action === 'trial' && !$plan->trial_days, 422, 'This plan has no trial period.');
                $changes = [
                    'plan_id' => $plan->id, 'status' => $action === 'trial' ? 'trial' : 'active', 'starts_at' => $now,
                    'ends_at' => $action === 'trial' ? $now->copy()->addDays($plan->trial_days) : $now->copy()->addMonthsNoOverflow($plan->interval_months),
                ];
            } else {
                abort_unless($current, 404, 'No subscription found.');
                $changes = match ($action) {
                    'renew' => ['status' => 'active', 'ends_at' => max($now, Carbon::parse($current->ends_at))->copy()
                        ->addMonthsNoOverflow(DB::table('saas_plans')->where('id', $current->plan_id)->value('interval_months'))],
                    'suspend' => ['status' => 'suspended'],
                    'resume' => ['status' => 'active'],
                    'cancel' => ['status' => 'cancelled'],
                };
                abort_if($action === 'resume' && ($current->status !== 'suspended' || $now->greaterThanOrEqualTo(Carbon::parse($current->ends_at))), 409, 'Renew or assign a plan to restore this subscription.');
                abort_if($action === 'renew' && $current->status === 'cancelled', 409, 'Assign a new plan to this tenant.');
            }
            $changes['updated_at'] = $now;
            if ($current) {
                DB::table('saas_subscriptions')->where('tenant_id', $tenant)->update($changes);
            } else {
                DB::table('saas_subscriptions')->insert($changes + ['tenant_id' => $tenant, 'created_at' => $now]);
            }
            if (in_array($changes['status'] ?? $current?->status, ['active', 'trial'], true)) {
                \App\Services\SubscriptionLifecycle::enableAccess($tenant);
            } elseif (in_array($changes['status'] ?? null, ['suspended', 'cancelled'], true)) {
                \App\Services\SubscriptionLifecycle::disableAccess($tenant, $changes['status']);
            }
            PlatformAudit::write($request, 'subscription.'.$action, $actor->id, $tenant, $tenant, [
                'from_plan_id' => $current?->plan_id, 'plan_id' => $changes['plan_id'] ?? $current->plan_id,
                'status' => $changes['status'], 'ends_at' => (string) ($changes['ends_at'] ?? $current->ends_at),
            ]);
            return ['tenant_id' => $tenant];
        });
    }

    public function tenantControl(Request $request, int $tenant): array
    {
        $actor = $this->actor($request);
        abort_unless($actor->role === 'superadmin' || ($actor->role === 'admin' && TenantAccess::policy(DB::table('tenants')->find($actor->tenant_id), $actor)['allowed']), 403);
        $data = $request->validate([
            'action' => 'required|in:archive,restore,features',
            'confirm' => 'required_if:action,archive,restore|nullable|string|max:100',
            'features' => 'present_if:action,features|array:'.implode(',', TenantAccess::features()),
            'features.*' => 'boolean',
            'limits' => 'sometimes|array:'.implode(',', TenantAccess::LIMITS),
            'limits.*' => 'integer|min:0|max:1000000000',
        ]);
        return DB::transaction(function () use ($request, $actor, $tenant, $data) {
            $row = $this->lockedTenant($tenant, true);
            $action = $data['action'];
            if ($action === 'features') {
                abort_if($row->deleted_at !== null, 409, 'Restore this tenant first.');
                DB::table('tenants')->where('id', $tenant)->update([
                    'feature_overrides' => json_encode((object) $data['features'], JSON_THROW_ON_ERROR), 'updated_at' => now(),
                ] + (array_key_exists('limits', $data) ? ['limit_overrides' => json_encode((object) $data['limits'], JSON_THROW_ON_ERROR)] : []));
            } else {
                abort_unless(in_array($data['confirm'], [(string) $tenant, $row->slug ?? 'tenant-'.$tenant], true), 422, 'Enter the exact organization ID to confirm.');
                abort_if(($action === 'restore') !== ($row->deleted_at !== null), 409, 'Tenant state has already changed.');
                DB::table('tenants')->where('id', $tenant)->update([
                    'deleted_at' => $action === 'archive' ? now() : null, 'active' => false, 'status' => 'inactive', 'updated_at' => now(),
                ]);
                $this->revokeTenantSessions($tenant);
            }
            PlatformAudit::write($request, 'tenant.'.$action, $actor->id, $tenant, $tenant, $action === 'features'
                ? ['features' => $data['features'], 'limits' => $data['limits'] ?? null] : []);
            return ['id' => $tenant];
        });
    }

    public function revoke(Request $request, string $session)
    {
        $actor = $this->operator($request, 'sessions');
        return DB::transaction(function () use ($request, $actor, $session) {
            $query = DB::table('access_tokens')->where('session_id', $session);
            $token = $query->lockForUpdate()->first(['user_id']);
            abort_unless($token, 404);
            $query->delete();
            PlatformAudit::write($request, 'auth.session_revoked', $actor->id, DB::table('users')->where('id', $token->user_id)->value('tenant_id'), $token->user_id);
            return response()->noContent();
        });
    }

    public function transferMember(Request $request, int $member): array
    {
        $actor = $this->operator($request, 'members');
        $data = $request->validate(['tenant_id' => 'required|integer', 'confirm' => 'required|string|max:100']);
        $user = DB::table('users')->whereNotNull('tenant_id')->find($member);
        abort_unless($user && in_array($user->role, ['admin', 'employee'], true), 404);
        $source = (int) $user->tenant_id;
        $target = (int) $data['tenant_id'];
        abort_if($source === $target, 422, 'Choose a different organization.');
        return DB::transaction(function () use ($request, $actor, $member, $data, $source, $target) {
            $tenants = DB::table('tenants')->whereIn('id', [$source, $target])->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $destination = $tenants->get($target);
            abort_unless($destination && $destination->deleted_at === null && $destination->active, 404, 'Destination organization is unavailable.');
            abort_unless(in_array($data['confirm'], [(string) $target, $destination->slug ?? 'tenant-'.$target], true), 422, 'Enter the destination organization ID to confirm.');
            $query = DB::table('users')->where('id', $member)->where('tenant_id', $source);
            $current = $query->lockForUpdate()->first();
            abort_unless($current, 409, 'The account organization has already changed.');
            if ($current->active) {
                $policy = TenantAccess::policy($destination);
                abort_unless($policy['allowed'], 409, 'Destination workspace access is unavailable.');
                $active = DB::table('users')->where('tenant_id', $target)->where('active', true);
                TenantAccess::enforceLimit($policy['limits'], 'users', (clone $active)->count());
                TenantAccess::enforceLimit($policy['limits'], $current->role.'s', $active->where('role', $current->role)->count());
            }
            $assigned = DB::table('estate_records')->where('tenant_id', $source)->where('assignee_id', $member);
            foreach ((clone $assigned)->where('kind', 'leads')->pluck('id') as $lead) {
                \App\Services\LeadPipeline::assigned($source, $lead, $member, null, $actor);
            }
            $assigned->update(['assignee_id' => null, 'updated_at' => now()]);
            DB::table('access_tokens')->where('user_id', $member)->delete();
            $query->update(['tenant_id' => $target, 'updated_at' => now()]);
            PlatformAudit::write($request, 'member.transferred_out', $actor->id, $source, $member, ['destination_id' => $target]);
            PlatformAudit::write($request, 'member.transferred_in', $actor->id, $target, $member, ['source_id' => $source]);
            return ['id' => $member];
        });
    }

    public function bulkTenantStatus(Request $request): array
    {
        $actor = $this->operator($request, 'tenants');
        $data = $request->validate([
            'ids' => 'required|array|min:1|max:100', 'ids.*' => 'required|integer|distinct|min:1',
            'status' => 'required|in:active,inactive,suspended',
            'confirm' => 'required|in:CHANGE ACCESS',
        ]);
        return DB::transaction(function () use ($request, $actor, $data) {
            $query = DB::table('tenants')->whereIn('id', $data['ids'])->whereNull('deleted_at');
            $tenants = (clone $query)->orderBy('id')->lockForUpdate()->pluck('id');
            abort_unless($tenants->count() === count($data['ids']), 409, 'One or more organizations are unavailable.');
            $active = $data['status'] === 'active';
            $query->update(['active' => $active, 'status' => $data['status'], 'updated_at' => now()]);
            if (!$active) {
                DB::table('access_tokens')->whereIn('user_id', DB::table('users')->whereIn('tenant_id', $tenants)->select('id'))->delete();
            }
            foreach ($tenants as $tenant) {
                PlatformAudit::write($request, 'tenant.bulk_status_changed', $actor->id, $tenant, $tenant, ['status' => $data['status']]);
            }
            return ['updated' => $tenants->count()];
        });
    }

    public function billing(Request $request, ?int $id = null): array
    {
        $actor = $this->operator($request, 'billing');
        abort_if($request->isMethod('POST') === ($id !== null), 405);
        if ($id === null) {
            $data = $request->validate([
                'tenant_id' => 'required|integer', 'description' => 'required|string|max:255',
                'subtotal_minor' => 'required|integer|min:1|max:100000000000',
                'tax_basis_points' => 'required|integer|min:0|max:10000', 'currency' => 'required|in:INR,USD,EUR,GBP',
                'transaction_id' => 'nullable|string|max:120', 'payment_method' => 'nullable|string|max:120',
            ]);
            return DB::transaction(function () use ($request, $actor, $data) {
                $this->lockedTenant($data['tenant_id']);
                $id = DB::table('saas_payments')->insertGetId($data + [
                    'reference' => 'EF-'.Str::ulid(), 'status' => 'pending',
                    'total_minor' => $data['subtotal_minor'] + intdiv($data['subtotal_minor'] * $data['tax_basis_points'] + 5000, 10000),
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                PlatformAudit::write($request, 'billing.created', $actor->id, $data['tenant_id'], $id);
                return ['id' => $id];
            });
        }
        $data = $request->validate([
            'status' => 'required|in:pending,paid,failed,refunded', 'reference' => 'required|string|max:120',
            'transaction_id' => 'nullable|string|max:120', 'payment_method' => 'nullable|string|max:120',
        ]);
        return DB::transaction(function () use ($request, $actor, $id, $data) {
            $query = DB::table('saas_payments')->where('id', $id);
            $payment = $query->lockForUpdate()->first();
            abort_unless($payment, 404);
            abort_unless(hash_equals($payment->reference, $data['reference']), 422, 'Confirm the invoice reference.');
            $status = $data['status'];
            $receipt = array_intersect_key($data, array_flip(['transaction_id', 'payment_method']));
            if ($status !== $payment->status) {
                abort_unless(match ($payment->status) {
                    'pending' => in_array($status, ['paid', 'failed'], true),
                    'failed' => $status === 'paid',
                    'paid' => $status === 'refunded',
                    default => false,
                }, 409, 'This payment transition is unavailable.');
                $query->update($receipt + ['status' => $status, 'paid_at' => $status === 'paid' ? now() : $payment->paid_at, 'updated_at' => now()]);
                PlatformAudit::write($request, 'billing.'.$status, $actor->id, $payment->tenant_id, $id);
            } elseif ($receipt) {
                $query->update($receipt + ['updated_at' => now()]);
                PlatformAudit::write($request, 'billing.receipt_updated', $actor->id, $payment->tenant_id, $id);
            }
            return ['id' => $id];
        });
    }

    public function integration(Request $request, int $tenant, string $provider)
    {
        $actor = $this->operator($request, 'integrations');
        abort_unless(in_array($provider, self::PROVIDERS, true), 404);
        $data = $request->validate($request->isMethod('DELETE') ? [] : ['credentials' => 'required|array|min:1|max:20', 'credentials.*' => 'required|string|max:2000']);
        return DB::transaction(function () use ($request, $actor, $tenant, $provider, $data) {
            $this->lockedTenant($tenant);
            if ($request->isMethod('DELETE')) {
                DB::table('tenant_integrations')->where('tenant_id', $tenant)->where('provider', $provider)->delete();
            } else {
                IntegrationController::store($tenant, $provider, $data['credentials']);
            }
            PlatformAudit::write($request, 'integration.'.($request->isMethod('DELETE') ? 'removed' : 'rotated'), $actor->id, $tenant, null, ['provider' => $provider]);
            return response()->noContent();
        });
    }

    public function exportTenant(Request $request, int $tenant)
    {
        $actor = $this->operator($request, 'tenants');
        $organization = DB::table('tenants')->find($tenant);
        abort_unless($organization, 404);
        PlatformAudit::write($request, 'tenant.exported', $actor->id, $tenant, $tenant);
        $headers = ['tenant_id', 'kind', 'id', 'name', 'status', 'detail', 'amount', 'due_on'];
        $records = DB::table('estate_records')->where('tenant_id', $tenant)->select($headers)->orderBy('id')->lazyById();
        return $this->csv('estateflow-tenant-'.$tenant, $headers, $records);
    }

    public function testIntegration(Request $request, int $tenant, string $provider): array
    {
        $actor = $this->operator($request, 'integrations');
        abort_unless(in_array($provider, ['stripe', 'razorpay', 'cashfree'], true), 404);
        abort_unless(DB::table('tenants')->whereNull('deleted_at')->find($tenant), 404);
        $encrypted = DB::table('tenant_integrations')->where('tenant_id', $tenant)->where('provider', $provider)->value('encrypted_credentials');
        abort_unless($encrypted, 404, 'Provider credentials are missing.');
        try {
            $credentials = TenantAccess::decode(Crypt::decryptString($encrypted));
            $client = Http::acceptJson()->timeout(8)->withOptions(['allow_redirects' => false]);
            $connected = match ($provider) {
                'stripe' => preg_match('/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/D', $credentials['secret_key'] ?? '')
                    && preg_match('/^acct_[A-Za-z0-9]+$/D', $credentials['account_id'] ?? '')
                    && $client->withBasicAuth($credentials['secret_key'], '')
                        ->get('https://api.stripe.com/v1/accounts/'.$credentials['account_id'])->successful(),
                'razorpay' => preg_match('/^rzp_(test|live)_[A-Za-z0-9]+$/D', $credentials['key_id'] ?? '')
                    && !empty($credentials['key_secret'])
                    && $client->withBasicAuth($credentials['key_id'], $credentials['key_secret'])
                        ->get('https://api.razorpay.com/v1/payment_links', ['count' => 1])->successful(),
                'cashfree' => in_array($credentials['environment'] ?? '', ['sandbox', 'production'], true)
                    && preg_match('/^[A-Za-z0-9_-]{3,45}$/D', $credentials['order_id'] ?? '')
                    && !empty($credentials['client_id']) && !empty($credentials['client_secret'])
                    && $client->withHeaders([
                        'x-client-id' => $credentials['client_id'],
                        'x-client-secret' => $credentials['client_secret'],
                        'x-api-version' => '2025-01-01',
                    ])->get(($credentials['environment'] === 'sandbox' ? 'https://sandbox.cashfree.com' : 'https://api.cashfree.com')
                        .'/pg/orders/'.$credentials['order_id'].'/payments')->successful(),
            };
        } catch (\Throwable) {
            $connected = false;
        }
        PlatformAudit::write($request, 'integration.tested', $actor->id, $tenant, null, ['provider' => $provider, 'connected' => $connected]);
        return ['connected' => $connected];
    }

    public function retryJob(Request $request, string $job)
    {
        $actor = $this->operator($request, 'operations');
        return Cache::lock('platform-job-retry:'.$job, 30)->get(function () use ($request, $actor, $job) {
            abort_unless(DB::table('failed_jobs')->where('uuid', $job)->exists(), 404);
            abort_if(Artisan::call('queue:retry', ['id' => [$job]]) !== 0 || DB::table('failed_jobs')->where('uuid', $job)->exists(), 409, 'The job could not be requeued.');
            PlatformAudit::write($request, 'queue.job_retried', $actor->id, details: ['job_id' => $job]);
            return response()->noContent();
        }) ?: abort(409, 'Another retry is in progress.');
    }

    public function health(Request $request): array
    {
        $this->operator($request, 'operations');
        $start = hrtime(true);
        DB::select('SELECT 1');
        return [
            'database_ms' => round((hrtime(true) - $start) / 1000000, 2),
            'server_time' => now()->toIso8601String(),
            'queue_driver' => config('queue.default'),
            'pending_jobs' => config('queue.default') === 'database' ? DB::table('jobs')->whereNull('reserved_at')->count() : null,
            'reserved_jobs' => config('queue.default') === 'database' ? DB::table('jobs')->whereNotNull('reserved_at')->count() : null,
            'failed_jobs' => DB::table('failed_jobs')->count(),
            'storage_free_bytes' => disk_free_space(storage_path()) ?: null,
        ];
    }

    public function publicSettings(): array
    {
        return array_intersect_key(PlatformSettings::current(), array_flip(['name', 'logo_url', 'favicon_url', 'terms_url', 'privacy_url', 'maintenance']));
    }

    public function uploadToCloudinary(Request $request): array
    {
        $actor = $this->operator($request, 'tenants');
        $request->validate(['file' => 'required|file|mimes:jpg,jpeg,png,webp|max:5120']);
        $cloud = config('services.cloudinary.cloud_name');
        $preset = config('services.cloudinary.upload_preset');
        abort_unless($cloud && $preset, 503, 'Cloudinary upload is not configured. Set CLOUDINARY_CLOUD_NAME and CLOUDINARY_UPLOAD_PRESET.');
        $file = $request->file('file');
        $response = Http::timeout(30)->attach('file', fopen($file->getRealPath(), 'rb'), $file->getClientOriginalName())
            ->post("https://api.cloudinary.com/v1_1/{$cloud}/image/upload", ['upload_preset' => $preset, 'folder' => 'estateflow/tenants/'.($actor->tenant_id ?: 'platform')]);
        abort_unless($response->successful(), 502, 'Cloudinary rejected the image upload.');
        $url = $response->json('secure_url');
        abort_unless(is_string($url) && filter_var($url, FILTER_VALIDATE_URL), 502, 'Cloudinary returned an invalid image URL.');
        PlatformAudit::write($request, 'media.uploaded', $actor->id, $actor->tenant_id, details: ['provider' => 'cloudinary', 'bytes' => $file->getSize(), 'kind' => 'member-avatar']);
        return ['url' => $url, 'public_id' => $response->json('public_id')];
    }

    public function billingDefaults(Request $request): array
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'billing') || OperatorSecurity::permitted($request, $actor, 'plans'), 403);
        return array_intersect_key(PlatformSettings::current(), array_flip(['currency', 'tax_basis_points']));
    }

    public function settings(Request $request): array
    {
        $actor = $this->operator($request, 'settings');
        if ($request->isMethod('GET')) {
            return PlatformSettings::current();
        }
        $data = $request->validate([
            'name' => 'required|string|max:100', 'logo_url' => 'present|nullable|url:https|max:500',
            'favicon_url' => 'present|nullable|url:https|max:500', 'terms_url' => 'present|nullable|url:https|max:500',
            'privacy_url' => 'present|nullable|url:https|max:500', 'maintenance' => 'required|boolean',
            'currency' => 'required|in:INR,USD,EUR,GBP', 'tax_basis_points' => 'required|integer|min:0|max:10000',
            'timezone' => 'sometimes|required|timezone',
        ]);
        return DB::transaction(function () use ($request, $actor, $data) {
            $data['timezone'] ??= PlatformSettings::current()['timezone'];
            DB::table('platform_settings')->upsert([
                'key' => 'general', 'value' => json_encode($data, JSON_THROW_ON_ERROR), 'updated_at' => now(),
            ], ['key'], ['value', 'updated_at']);
            PlatformAudit::write($request, 'settings.changed', $actor->id, details: ['maintenance' => $data['maintenance']]);
            return $data;
        });
    }

    public function announce(Request $request): array
    {
        $actor = $this->operator($request, 'announcements');
        $data = $request->validate([
            'tenant_id' => 'nullable|integer|prohibits:tenant_ids', 'tenant_ids' => 'nullable|array|min:1|max:500',
            'tenant_ids.*' => ['required', 'integer', 'distinct', Rule::exists('tenants', 'id')->whereNull('deleted_at')],
            'title' => 'required|string|max:180', 'body' => 'required|string|max:5000',
            'publish_at' => 'nullable|date|after:now',
        ]);
        abort_if(config('queue.default') === 'sync', 409, 'Configure an asynchronous queue to publish announcements.');
        return DB::transaction(function () use ($request, $actor, $data) {
            $tenant = $data['tenant_id'] ?? null;
            if ($tenant !== null) {
                $this->lockedTenant($tenant);
            }
            $when = empty($data['publish_at']) ? now() : Carbon::parse($data['publish_at'])->utc();
            $id = DB::table('platform_announcements')->insertGetId([
                'tenant_id' => $tenant, 'title' => $data['title'], 'body' => $data['body'],
                'tenant_ids' => isset($data['tenant_ids']) ? json_encode(array_map('intval', $data['tenant_ids']), JSON_THROW_ON_ERROR) : null,
                'publish_at' => $when, 'created_at' => now(), 'updated_at' => now(),
            ]);
            PublishAnnouncement::dispatch($id)->delay($when)->afterCommit();
            PlatformAudit::write($request, 'announcement.queued', $actor->id, $tenant, $id, ['target_count' => isset($data['tenant_ids']) ? count($data['tenant_ids']) : null]);
            return ['id' => $id];
        });
    }

    private function lockedTenant(int $tenant, bool $includeArchived = false): object
    {
        $row = DB::table('tenants')->where('id', $tenant)
            ->when(!$includeArchived, fn ($query) => $query->whereNull('deleted_at'))->lockForUpdate()->first();
        abort_unless($row, 404);
        return $row;
    }

    private function revokeTenantSessions(int $tenant): void
    {
        DB::table('access_tokens')->whereIn('user_id', DB::table('users')->where('tenant_id', $tenant)->select('id'))->delete();
    }

    private function csv(string $name, array $headers, iterable $rows)
    {
        return response()->streamDownload(function () use ($headers, $rows) {
            $handle = fopen('php://output', 'w');
            try {
                fputcsv($handle, $headers, escape: '');
                foreach ($rows as $record) {
                    $row = array_map(function (string $column) use ($record) {
                        $cell = $record->{$column};
                        return is_string($cell) && preg_match('/^[=+\-@\t\r\n]/', $cell) ? "'".$cell : $cell;
                    }, $headers);
                    fputcsv($handle, $row, escape: '');
                }
            } finally {
                fclose($handle);
            }
        }, $name.'.csv', ['Content-Type' => 'text/csv', 'Cache-Control' => 'no-store']);
    }
}
