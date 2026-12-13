<?php

namespace App\Http\Controllers;

use App\Services\OperatorSecurity;
use App\Services\PlatformAudit;
use App\Services\TenantAccess;
use Illuminate\Http\Request;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class OnboardingController extends WorkspaceController
{
    private function access(Request $request): object
    {
        $actor = $this->actor($request);
        foreach (['tenants', 'members', 'subscriptions'] as $permission) {
            abort_unless(OperatorSecurity::permitted($request, $actor, $permission), 403);
        }
        return $actor;
    }

    public function drafts(Request $request): array
    {
        $actor = $this->access($request);
        $rows = DB::table('organization_onboarding')->where('operator_id', $actor->id)->whereNull('tenant_id')
            ->latest('updated_at')->limit(30)->get();
        $start = now();
        $plans = DB::table('saas_plans')->where('active', true)->orderBy('name')
            ->get(['id', 'name', 'currency', 'price_minor', 'interval_months', 'trial_days', 'grace_days']);
        foreach ($plans as $plan) {
            $plan->starts_at = $start->toIso8601String();
            $plan->ends_at = $this->planEnd($start, $plan)->toIso8601String();
        }
        return ['drafts' => $rows->map(function ($row) {
            $data = TenantAccess::decode(Crypt::decryptString($row->draft));
            return ['id' => $row->id, 'name' => $data['organization']['name'] ?? 'Untitled organization', 'updated_at' => $row->updated_at];
        }), 'plans' => $plans];
    }

    public function readDraft(Request $request, string $draft): array
    {
        $actor = $this->access($request);
        $row = DB::table('organization_onboarding')->where('operator_id', $actor->id)->whereNull('tenant_id')->find($draft);
        abort_unless($row, 404);
        return TenantAccess::decode(Crypt::decryptString($row->draft));
    }

    public function profile(Request $request, int $tenant): array
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'tenants'), 403);
        $organization = DB::table('tenants')->whereNull('deleted_at')->find($tenant);
        abort_unless($organization, 404);
        $details = $organization->onboarding_details ? TenantAccess::decode(Crypt::decryptString($organization->onboarding_details)) : [];
        $policy = TenantAccess::policy($organization);
        $subscription = DB::table('saas_subscriptions as subscription')->leftJoin('saas_plans as plan', 'plan.id', '=', 'subscription.plan_id')
            ->where('subscription.tenant_id', $tenant)
            ->first(['subscription.status', 'subscription.starts_at', 'subscription.ends_at', 'subscription.grace_override', 'plan.name as plan_name', 'plan.grace_days']);
        $admin = DB::table('users')->where('tenant_id', $tenant)->where('role', 'admin')->orderBy('id')->first(['name', 'email', 'active']);
        $records = DB::table('estate_records')->where('tenant_id', $tenant);
        $accounts = DB::table('users')->where('tenant_id', $tenant)->where('active', true);
        PlatformAudit::write($request, 'tenant.profile_viewed', $actor->id, $tenant, $tenant);
        return [
            'organization' => Arr::only((array) $organization, ['id', 'name', 'organization_code', 'email', 'mobile', 'business_type', 'status']),
            'login' => [
                'id' => $admin->email ?? null,
                'password' => \App\Services\SubscriptionLifecycle::reveal($organization->login_secret),
                'enabled' => (bool) ($organization->active && $admin?->active && !\App\Services\SubscriptionLifecycle::expired($subscription)),
            ],
            'subscription' => $subscription ? [
                'plan' => $subscription->plan_name, 'status' => $subscription->status,
                'starts_at' => $subscription->starts_at, 'ends_at' => $subscription->ends_at,
                'login_disabled' => \App\Services\SubscriptionLifecycle::expired($subscription),
                'notices' => DB::table('subscription_notices')->where('tenant_id', $tenant)->orderBy('sent_at')->get(['kind', 'sent_at']),
            ] : null,
            'owner' => Arr::only($details['owner'] ?? [], ['name', 'email', 'mobile', 'designation', 'city', 'state', 'country', 'photo_url']),
            'office' => Arr::only($details['office'] ?? [], ['name', 'email', 'mobile', 'address', 'city', 'state', 'country', 'postal_code', 'working_days', 'opens', 'closes']),
            'documents' => DB::table('organization_documents')->where('tenant_id', $tenant)->get(['kind', 'mime', 'size']),
            'usage' => [
                'records' => (clone $records)->count(),
                'properties' => (clone $records)->where('kind', 'properties')->count(),
                'active_properties' => (clone $records)->where('kind', 'properties')->whereIn('status', ['Available', 'Under offer'])->count(),
                'leads' => (clone $records)->where('kind', 'leads')->count(),
                'users' => (clone $accounts)->count(),
                'admins' => (clone $accounts)->where('role', 'admin')->count(),
                'employees' => (clone $accounts)->where('role', 'employee')->count(),
                'document_bytes' => (int) DB::table('organization_documents')->where('tenant_id', $tenant)->sum('size'),
            ],
            'limits' => $policy['limits'],
        ];
    }

    public function download(Request $request, int $tenant, string $kind)
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'tenants'), 403);
        abort_unless(DB::table('tenants')->whereNull('deleted_at')->where('id', $tenant)->exists(), 404);
        $file = DB::table('organization_documents')->where('tenant_id', $tenant)->where('kind', $kind)->first();
        abort_unless($file, 404);
        $extension = ['application/pdf' => 'pdf', 'image/png' => 'png', 'image/jpeg' => 'jpg'][$file->mime];
        PlatformAudit::write($request, 'tenant.document_downloaded', $actor->id, $tenant, $tenant, ['kind' => $kind]);
        return response()->streamDownload(function () use ($file) {
            echo Crypt::decryptString($file->encrypted_file);
        }, $kind.'.'.$extension, ['Content-Type' => $file->mime, 'Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']);
    }

    public function save(Request $request, string $draft): array
    {
        $actor = $this->access($request);
        $mode = $request->validate(['mode' => 'required|in:draft,pending,active'])['mode'];
        if ($mode !== 'draft' && $request->boolean('admin.same_as_owner')) {
            $admin = $request->input('admin');
            $owner = $request->input('owner');
            if (is_array($admin) && is_array($owner)) {
                $request->merge(['admin' => array_replace($admin, Arr::only($owner, ['name', 'email', 'mobile']))]);
            }
        }
        $mobile = ['regex:/^\+[1-9][0-9]{7,14}$/D'];
        $url = 'nullable|url:https|max:500';
        $rules = [
            'organization.name' => 'required|string|max:200', 'organization.slug' => 'sometimes|required|string|alpha_dash:ascii|lowercase|max:100',
            'organization.email' => 'required|email|max:200',
            'organization.logo_url' => ['nullable', 'string', 'max:500', OrganizationImageController::referenceRule('logo')],
            'organization.mobile' => ['required', ...$mobile],
            'organization.business_type' => 'nullable|in:agency,dealer,builder,developer,broker,consultant,other',
            'organization.favicon_url' => $url, 'organization.cover_url' => $url, 'organization.website' => $url,
            'organization.primary_color' => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/D'],
            'organization.secondary_color' => ['nullable', 'regex:/^#[0-9a-fA-F]{6}$/D'],
            'organization.whatsapp' => ['nullable', ...$mobile],
            'organization.gst' => 'nullable|string|max:40', 'organization.pan' => 'nullable|string|max:40',
            'organization.rera' => 'nullable|string|max:100', 'organization.registration' => 'nullable|string|max:100',
            'organization.description' => 'nullable|string|max:5000', 'organization.established' => 'nullable|date_format:Y-m-d|before_or_equal:today',
            'owner.name' => 'required|string|max:200', 'owner.email' => 'required|email|max:200',
            'owner.mobile' => ['required', ...$mobile], 'owner.whatsapp' => ['nullable', ...$mobile],
            'owner.photo_url' => ['nullable', 'string', 'max:500', OrganizationImageController::referenceRule('owner-photo')],
            'owner.designation' => 'nullable|string|max:120', 'owner.birth_date' => 'nullable|date_format:Y-m-d|before:today',
            'owner.address' => 'nullable|string|max:500', 'owner.city' => 'nullable|string|max:120', 'owner.state' => 'nullable|string|max:120',
            'owner.country' => 'nullable|string|max:120', 'owner.postal_code' => 'nullable|string|max:24',
            'owner.identity_type' => 'nullable|string|max:100', 'owner.identity_number' => 'nullable|string|max:100',
            'office.name' => 'nullable|string|max:200', 'office.address' => 'required|string|max:500',
            'office.email' => 'nullable|email|max:200', 'office.mobile' => ['nullable', ...$mobile],
            'office.country' => 'required|string|max:120', 'office.state' => 'required|string|max:120',
            'office.city' => 'required|string|max:120', 'office.postal_code' => 'required|string|max:24',
            'office.maps_url' => $url, 'office.working_days' => 'nullable|string|max:100',
            'office.opens' => 'nullable|date_format:H:i', 'office.closes' => 'nullable|date_format:H:i',
            'admin.name' => 'required|string|max:200', 'admin.email' => 'required|email|max:200',
            'admin.mobile' => ['required', ...$mobile], 'admin.password' => 'required|string|min:12|max:72',
            'admin.active' => 'required|boolean',
            'admin.same_as_owner' => 'sometimes|boolean',
            'subscription.plan_id' => 'required|integer|min:1',
            'subscription.starts_on' => 'nullable|date_format:Y-m-d',
            'subscription.price_minor' => 'nullable|integer|min:0|max:100000000000',
            'subscription.discount_minor' => 'nullable|integer|min:0|max:100000000000',
            'subscription.tax_basis_points' => 'nullable|integer|min:0|max:10000',
            'subscription.payment_status' => 'nullable|in:pending,paid,failed',
            'subscription.payment_method' => 'nullable|string|max:120',
            'subscription.transaction_id' => 'nullable|string|max:120',
            'features' => 'sometimes|array:'.implode(',', TenantAccess::features()), 'features.*' => 'boolean',
            'limits' => 'sometimes|array:'.implode(',', TenantAccess::LIMITS), 'limits.*' => 'integer|min:0|max:1000000000',
            'integrations' => 'sometimes|array:'.implode(',', IntegrationController::PROVIDERS),
            'integrations.*' => 'array|min:1|max:20', 'integrations.*.*' => 'required|string|max:2000',
            'documents' => 'sometimes|array:rera,identity', 'documents.*' => 'required|string|max:2796204',
        ];
        if ($mode === 'draft') {
            unset($rules['admin.password'], $rules['owner.identity_number'], $rules['integrations'], $rules['integrations.*'], $rules['integrations.*.*'], $rules['documents'], $rules['documents.*']);
            foreach ($rules as &$rule) {
                $rule = array_map(fn ($item) => $item === 'required' ? 'nullable' : $item, is_array($rule) ? $rule : explode('|', $rule));
            }
            unset($rule);
        }
        $data = $request->validate($rules);
        try {
            return $this->saveTransaction($request, $actor, $draft, $mode, $data);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['admin.email' => 'The organization or Admin login is already in use.']);
        }
    }

    private function planEnd(Carbon $start, object $plan): Carbon
    {
        return $start->copy()->addMonthsNoOverflow((int) $plan->interval_months);
    }

    private function createdPayload(int $tenant, string $draft): array
    {
        return [
            'id' => $tenant, 'draft_id' => $draft,
            'organization_code' => DB::table('tenants')->where('id', $tenant)->value('organization_code'),
            'admin_email' => DB::table('users')->where('tenant_id', $tenant)->where('role', 'admin')->value('email'),
        ];
    }

    private function saveTransaction(Request $request, object $actor, string $draft, string $mode, array $data): array
    {
        return DB::transaction(function () use ($request, $actor, $draft, $mode, $data) {
            $now = now();
            DB::table('organization_onboarding')->insertOrIgnore([
                'id' => $draft, 'operator_id' => $actor->id, 'created_at' => $now, 'updated_at' => $now,
            ]);
            $query = DB::table('organization_onboarding')->where('id', $draft)->where('operator_id', $actor->id);
            $row = $query->lockForUpdate()->first();
            abort_unless($row, 404);
            if ($row->tenant_id !== null) {
                return $this->createdPayload($row->tenant_id, $draft);
            }
            if ($mode === 'draft') {
                // Select leaves again so application rules added later cannot accidentally persist credential dictionaries.
                $safe = Arr::except($data, ['admin.password', 'owner.identity_number', 'integrations', 'documents']);
                $query->update(['draft' => Crypt::encryptString(json_encode($safe, JSON_THROW_ON_ERROR)), 'updated_at' => $now]);
                return ['draft_id' => $draft];
            }
            $tenant = $this->provision($request, $actor, $mode, $data);
            $query->update(['tenant_id' => $tenant, 'draft' => null, 'updated_at' => $now]);
            return $this->createdPayload($tenant, $draft);
        });
    }

    private function provision(Request $request, object $actor, string $mode, array $data): int
    {
        $organization = $data['organization'];
        $admin = $data['admin'];
        $subscription = $data['subscription'];
        $request->validate([
            'organization.slug' => Rule::unique('tenants', 'slug'),
            'admin.email' => Rule::unique('users', 'email'),
        ]);
        abort_if(strlen($admin['password']) > 72, 422, 'Password must contain at most 72 bytes.');
        abort_if(!empty($data['integrations']) && !OperatorSecurity::permitted($request, $actor, 'integrations'), 403);
        $plan = DB::table('saas_plans')->where('active', true)->lockForUpdate()->find($subscription['plan_id']);
        abort_unless($plan, 422, 'Select an active subscription plan.');
        $limits = array_replace(TenantAccess::decode($plan->limits), $data['limits'] ?? []);
        if ($admin['active']) {
            TenantAccess::enforceLimit($limits, 'users', 0);
            TenantAccess::enforceLimit($limits, 'admins', 0);
        }
        $now = now();
        $trial = (int) $plan->trial_days;
        $anchor = !empty($subscription['starts_on']) ? Carbon::parse($subscription['starts_on'])->startOfDay() : $now->copy();
        $end = $this->planEnd($anchor, $plan);
        abort_if($end->lessThanOrEqualTo($anchor), 422, 'The subscription end must be in the future.');
        $tenantFields = Arr::only($organization, ['name', 'slug', 'email', 'mobile', 'logo_url', 'favicon_url', 'business_type', 'primary_color', 'secondary_color']);
        $tenant = DB::table('tenants')->insertGetId($tenantFields + [
            'slug' => Str::uuid()->toString(),
            'organization_code' => 'ORG-'.strtoupper(Str::random(12)),
            'active' => $mode === 'active', 'status' => $mode, 'verified_at' => $mode === 'active' ? $now : null,
            'business_details' => $organization['description'] ?? null,
            'feature_overrides' => json_encode((object) ($data['features'] ?? []), JSON_THROW_ON_ERROR),
            'limit_overrides' => json_encode((object) ($data['limits'] ?? []), JSON_THROW_ON_ERROR),
            'onboarding_details' => Crypt::encryptString(json_encode([
                'organization' => Arr::except($organization, array_keys($tenantFields)),
                'owner' => $data['owner'], 'office' => $data['office'] + Arr::only($organization, ['email', 'mobile']),
            ], JSON_THROW_ON_ERROR)),
            'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('tenants')->where('id', $tenant)->update([
            'login_secret' => \App\Services\SubscriptionLifecycle::secret($admin['password']),
        ]);
        $adminId = DB::table('users')->insertGetId(Arr::only($admin, ['name', 'email', 'mobile', 'active']) + [
            'tenant_id' => $tenant, 'role' => 'admin', 'password' => Hash::make($admin['password']),
            'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('saas_subscriptions')->insert([
            'tenant_id' => $tenant, 'plan_id' => $plan->id, 'status' => $trial ? 'trial' : 'active',
            'starts_at' => $anchor, 'ends_at' => $end,
            'created_at' => $now, 'updated_at' => $now,
        ]);
        $price = (int) ($subscription['price_minor'] ?? $plan->price_minor);
        $discount = (int) ($subscription['discount_minor'] ?? 0);
        abort_if($discount > $price, 422, 'Discount cannot exceed the subscription price.');
        $subtotal = $price - $discount;
        if (!$trial && $subtotal > 0) {
            $tax = (int) ($subscription['tax_basis_points'] ?? 0);
            $status = $subscription['payment_status'] ?? 'pending';
            abort_if($status === 'paid' && (empty($subscription['transaction_id']) || empty($subscription['payment_method'])), 422, 'Enter the payment method and transaction ID for a paid invoice.');
            abort_if($status === 'paid' && !OperatorSecurity::permitted($request, $actor, 'billing'), 403);
            DB::table('saas_payments')->insert([
                'tenant_id' => $tenant, 'reference' => 'EF-'.Str::ulid(),
                'description' => 'Initial subscription'.(!empty($subscription['transaction_id']) ? ' · '.$subscription['transaction_id'] : ''),
                'transaction_id' => $subscription['transaction_id'] ?? null, 'payment_method' => $subscription['payment_method'] ?? null,
                'subtotal_minor' => $subtotal, 'tax_basis_points' => $tax, 'total_minor' => $subtotal + intdiv($subtotal * $tax + 5000, 10000),
                'currency' => $plan->currency, 'status' => $status, 'paid_at' => $status === 'paid' ? $now : null,
                'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        foreach ($data['integrations'] ?? [] as $provider => $credentials) {
            IntegrationController::store($tenant, $provider, $credentials);
        }
        $usedBytes = 0;
        foreach ($data['documents'] ?? [] as $kind => $encoded) {
            $file = base64_decode($encoded, true);
            $mime = $file === false ? null : (new \finfo(FILEINFO_MIME_TYPE))->buffer($file);
            if (!in_array($mime, ['application/pdf', 'image/png', 'image/jpeg'], true) || strlen($file) > 2 * 1024 * 1024) {
                throw ValidationException::withMessages(['documents.'.$kind => 'Upload a PDF, PNG, or JPEG file up to 2 MiB.']);
            }
            $usedBytes += strlen($file);
            abort_if(isset($limits['document_bytes']) && $usedBytes > $limits['document_bytes'], 409, 'The documents exceed the plan storage limit.');
            DB::table('organization_documents')->insert([
                'tenant_id' => $tenant, 'kind' => $kind, 'mime' => $mime, 'size' => strlen($file),
                'encrypted_file' => Crypt::encryptString($file), 'created_at' => $now,
            ]);
        }
        PlatformAudit::write($request, 'tenant.onboarded', $actor->id, $tenant, $tenant, ['admin_id' => $adminId, 'status' => $mode]);
        return $tenant;
    }
}
