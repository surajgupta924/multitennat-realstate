<?php

namespace App\Http\Controllers;

use App\Services\OperatorSecurity;
use App\Services\LeadPipeline;
use App\Services\PlatformAudit;
use App\Services\PlatformSettings;
use App\Services\TenantAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class WorkspaceController extends Controller
{
    public const STATUSES = [
        'properties' => ['Available', 'Under offer', 'Sold', 'Leased'],
        'leads' => LeadPipeline::STAGES,
        'clients' => ['Scheduled', 'Visit completed', 'Cancelled'],
        'deals' => ['Negotiation', 'Contract', 'Won', 'Lost'],
        'appointments' => ['Scheduled', 'Completed', 'Cancelled'],
        'tasks' => ['To do', 'In progress', 'Completed'],
        'payments' => ['Pending', 'Paid', 'Overdue'],
        'expenses' => ['Pending', 'Paid', 'Reimbursed'],
        'documents' => ['Uploaded', 'Verified', 'Archived'],
    ];

    private function users()
    {
        return DB::table('users')->leftJoin('tenants', 'tenants.id', '=', 'users.tenant_id')
            ->where('users.active', true)
            ->when(app()->isProduction(), fn ($query) => $query->where('users.email', 'not like', '%@estateflow.demo'))
            ->where(fn ($query) => $query->whereNull('users.tenant_id')->orWhere('tenants.active', true))
            ->whereNull('tenants.deleted_at')
            ->select('users.id', 'users.name', 'users.email', 'users.role', 'users.tenant_id', 'users.module_permissions', 'users.platform_permissions', 'tenants.name as tenant_name', 'tenants.logo_url as tenant_logo');
    }

    protected function actor(Request $request)
    {
        abort_unless($request->bearerToken(), 401, 'Please sign in.');
        $user = $this->users()->join('access_tokens', 'access_tokens.user_id', '=', 'users.id')
            ->where('digest', hash('sha256', $request->bearerToken()))
            ->where('expires_at', '>', now())->first();
        abort_unless($user, 401, 'Your session has expired.');
        abort_if($user->role === 'superadmin' && !OperatorSecurity::permitted($request, $user), 403, 'Platform access unavailable from this network.');
        abort_if($user->role === 'superadmin' && config('platform.require_operator_totp')
            && !DB::table('users')->where('id', $user->id)->value('operator_totp'), 403, 'Operator enrollment required.');
        abort_if($user->tenant_id !== null && PlatformSettings::current()['maintenance'], 503, 'The platform is undergoing maintenance.');
        abort_if($user->role !== 'superadmin' && $user->tenant_id === null, 403, 'Workspace access unavailable.');
        $policy = $user->tenant_id === null ? null : $this->policy($user);
        abort_unless($policy === null || $policy['allowed'], 403, 'Workspace access is suspended or expired.');
        if ($policy !== null) {
            $user->_policy = $policy;
        }
        return $user;
    }

    private function policy(object $actor): array
    {
        return TenantAccess::policy(DB::table('tenants')->find($actor->tenant_id), $actor);
    }

    public function login(Request $request)
    {
        $data = $request->validate([
            'email' => 'required_without:login|email|max:255', 'login' => 'required_without:email|string|max:255',
            'organization_code' => 'nullable|string|max:20', 'password' => 'required|string|max:255', 'totp' => 'nullable|string|max:6',
        ]);
        $identifier = $data['login'] ?? $data['email'];
        $code = $data['organization_code'] ?? null;
        $isMobile = preg_match('/^\+[1-9][0-9]{7,14}$/D', $identifier);
        $user = ($isMobile && !$code) ? null : $this->users()
            ->where($isMobile ? 'users.mobile' : 'users.email', $identifier)
            ->when($code, fn ($query) => $query->where('tenants.organization_code', strtoupper($code)))
            ->addSelect('users.password', 'users.operator_totp')->first();
        $policy = ($user && $user->tenant_id !== null) ? $this->policy($user) : null;
        if (!$user || !Hash::check($data['password'], $user->password) || ($policy !== null && !$policy['allowed'])) {
            PlatformAudit::write($request, 'auth.login_failed', null, $user?->tenant_id, $user?->id);
            abort(401, 'Invalid credentials or workspace unavailable.');
        }
        if ($user->role === 'superadmin') {
            $permitted = OperatorSecurity::permitted($request, $user);
            if ($permitted && $user->operator_totp && empty($data['totp'])) {
                return response()->json(['code' => 'authenticator_required', 'message' => 'Enter your authenticator code to continue.'], 401);
            }
            if (!$permitted || !OperatorSecurity::consume($user, $data['totp'] ?? null)) {
                PlatformAudit::write($request, 'auth.operator_challenge_failed', null, null, $user->id);
                abort(401, 'Operator access requires a valid authenticator code and an allowed network.');
            }
        }
        abort_if($user->tenant_id !== null && PlatformSettings::current()['maintenance'], 503, 'The platform is undergoing maintenance.');
        $token = Str::random(64);
        DB::transaction(function () use ($request, $token, $user) {
            DB::table('access_tokens')->insert([
                'digest' => hash('sha256', $token), 'user_id' => $user->id, 'expires_at' => now()->addHours(12),
                'session_id' => Str::uuid()->toString(), 'ip_address' => $request->ip(), 'created_at' => now(),
            ]);
            PlatformAudit::write($request, 'auth.login', $user->id, $user->tenant_id, $user->id);
        });
        unset($user->password, $user->operator_totp);
        return ['token' => $token, 'workspace' => $this->workspacePayload($request, $user, $policy)];
    }

    public function logout(Request $request)
    {
        $actor = $this->actor($request);
        DB::transaction(function () use ($request, $actor) {
            DB::table('access_tokens')->where('digest', hash('sha256', $request->bearerToken()))->delete();
            PlatformAudit::write($request, 'auth.logout', $actor->id, $actor->tenant_id, $actor->id);
        });
        return response()->noContent();
    }

    protected function scopedRecords($actor)
    {
        return DB::table('estate_records')->where('tenant_id', $actor->tenant_id)
            ->when($actor->role === 'employee', fn ($query) => $query->where('kind', '!=', 'payments')
                ->where(fn ($scope) => $scope->where('assignee_id', $actor->id)->orWhere('kind', 'properties')));
    }

    public function workspace(Request $request)
    {
        $actor = $this->actor($request);
        return $this->workspacePayload($request, $actor, $actor->_policy ?? null);
    }

    private function workspacePayload(Request $request, object $actor, ?array $policy = null): array
    {
        $super = $actor->role === 'superadmin';
        $memberQuery = DB::table('users')->whereNotNull('tenant_id');
        $policy ??= $super ? null : $this->policy($actor);
        unset($actor->_policy);
        $features = $super ? [] : $policy['features'];
        $organization = $super ? null : DB::table('tenants')->where('id', $actor->tenant_id)
            ->first(['name', 'slug', 'organization_code', 'logo_url', 'favicon_url', 'primary_color', 'secondary_color', 'email', 'mobile']);

        return [
            'user' => $actor,
            'organization' => $organization,
            'features' => $features,
            'announcements' => $super ? [] : DB::table('tenant_announcements as delivery')
                ->join('platform_announcements as announcement', 'announcement.id', '=', 'delivery.announcement_id')
                ->where('delivery.tenant_id', $actor->tenant_id)->whereNotNull('announcement.sent_at')->latest('announcement.id')->limit(20)
                ->get(['announcement.id', 'announcement.title', 'announcement.body', 'announcement.sent_at']),
            'statuses' => $super ? self::STATUSES : array_intersect_key(self::STATUSES, array_flip($features)),
            'records' => $super ? [] : $this->scopedRecords($actor)->whereIn('kind', $features)->latest('id')->get(),
            'tenants' => $super ? DB::table('tenants')->whereNull('deleted_at')->latest('id')->get(['id', 'name', 'slug']) : [],
            'members' => $actor->role === 'employee' || ($super && !OperatorSecurity::permitted($request, $actor, 'members')) || (!$super && !in_array('members', $features, true)) ? [] : $memberQuery
                ->when(!$super, fn ($query) => $query->where('tenant_id', $actor->tenant_id))
            ->get(['id', 'tenant_id', 'name', 'email', 'role', 'active', 'mobile', 'whatsapp_number', 'avatar_url', 'employee_code', 'designation', 'emergency_contact', 'address', 'identity_type', 'identity_last4', 'module_permissions']),
        ];
    }

    public function records(Request $request, string $kind, ?int $id = null)
    {
        $actor = $this->actor($request);
        $employee = $actor->role === 'employee';
        abort_unless(isset(self::STATUSES[$kind]), 404);
        abort_if($actor->role === 'superadmin' || ($employee && in_array($kind, ['properties', 'payments'])), 403);
        abort_if($employee && $request->isMethod('DELETE'), 403);
        abort_if($request->isMethod('POST') === ($id !== null), 405);
        return DB::transaction(fn () => $this->writeRecord($request, $actor, $kind, $id));
    }

    private function writeRecord(Request $request, object $actor, string $kind, ?int $id)
    {
        $policy = TenantAccess::locked($actor, $kind);
        $query = $this->scopedRecords($actor)->where('kind', $kind);
        $existing = null;
        if ($id !== null) {
            $query->where('id', $id);
            $existing = $query->first();
            abort_unless($existing, 404);
        }
        if ($request->isMethod('DELETE')) {
            abort_if($kind === 'leads' && $existing->customer_mobile, 409, 'This lead retains the customer routing and conversation history.');
            $query->delete();
            PlatformAudit::write($request, 'record.deleted', $actor->id, $actor->tenant_id, $id, ['kind' => $kind]);
            return response()->noContent();
        }
        if ($kind === 'leads') {
            $legacyStages = ['New' => 'Cool', 'Contacted' => 'Warm', 'Qualified' => 'Warm', 'Visit' => 'Hot', 'Won' => 'Completed', 'Deal final' => 'Completed', 'Done Deal' => 'Completed', 'Lost' => 'Completed'];
            $stage = $request->input('status');
            if (is_string($stage) && isset($legacyStages[$stage])) {
                $request->merge(['status' => $legacyStages[$stage]]);
            }
        }
        if ($kind === 'clients') {
            $legacyClients = ['Active' => 'Scheduled', 'Prospect' => 'Scheduled', 'Archived' => 'Visit completed'];
            $stage = $request->input('status');
            if (is_string($stage) && isset($legacyClients[$stage])) {
                $request->merge(['status' => $legacyClients[$stage]]);
            }
        }
        $data = $request->validate([
            'name' => 'required|string|max:200',
            'status' => ['required', Rule::in(self::STATUSES[$kind])],
            'detail' => 'nullable|string|max:255',
            'amount' => 'nullable|numeric|min:0|max:999999999999.99',
            'due_on' => 'nullable|date_format:Y-m-d',
            'assignee_id' => ['nullable', 'integer', Rule::exists('users', 'id')->where('tenant_id', $actor->tenant_id)],
        ] + (in_array($kind, ['leads', 'clients'], true) ? [
            'customer_mobile' => ['nullable', 'regex:/^\+[1-9][0-9]{7,14}$/D'],
            'property_requirement' => 'nullable|string|max:500',
            'preferred_location' => 'nullable|string|max:255',
            'property_type' => 'nullable|string|max:255',
            'lead_source' => ['nullable', Rule::in(['WhatsApp', 'Website', 'Manual', 'Referral', 'Other', 'Walk-in', 'Campaign'])],
        ] : []));
        $data['updated_at'] = now();
        if ($kind === 'leads') {
            $mobile = $data['customer_mobile'] ?? null;
            abort_if($existing?->customer_mobile && $request->exists('customer_mobile') && $mobile !== $existing->customer_mobile,
                409, 'This customer number is linked to the lead’s routing history.');
            abort_if($mobile && DB::table('estate_records')->where('tenant_id', $actor->tenant_id)->where('kind', 'leads')
                ->where('customer_mobile', $mobile)->when($existing, fn ($q) => $q->where('id', '<>', $id))->exists(), 409, 'A lead already exists for this customer number.');
            if ($actor->role === 'admin' && !empty($data['assignee_id']) && $data['assignee_id'] != $existing?->assignee_id) {
                abort_unless(LeadPipeline::employees($actor->tenant_id)->where('active', true)->where('id', $data['assignee_id'])->exists(), 422, 'Choose an active employee.');
            }
            if ($existing && empty($data['assignee_id'])) {
                unset($data['assignee_id']);
            }
            if (!$existing) {
                $data['lead_source'] ??= 'Manual';
            }
        }
        if ($actor->role === 'employee') {
            $data['assignee_id'] = $actor->id;
        } elseif (in_array($kind, ['leads', 'clients'], true) && !$existing && empty($data['assignee_id'])) {
            $data['assignee_id'] = LeadPipeline::nextAssignee($actor->tenant_id);
        }
        $inventory = DB::table('estate_records')->where('tenant_id', $actor->tenant_id);
        $active = ['Available', 'Under offer'];
        if ($kind === 'properties' && isset($policy['limits']['active_properties']) && in_array($data['status'], $active, true)
            && ($id === null || !in_array($query->value('status'), $active, true))) {
            TenantAccess::enforceLimit($policy['limits'], 'active_properties', (clone $inventory)->where('kind', $kind)->whereIn('status', $active)->count());
        }
        if ($id !== null) {
            $query->update($data);
            $event = 'record.updated';
        } else {
            if (isset($policy['limits']['records'])) {
                TenantAccess::enforceLimit($policy['limits'], 'records', (clone $inventory)->count());
            }
            if (in_array($kind, ['properties', 'leads'], true) && isset($policy['limits'][$kind])) {
                TenantAccess::enforceLimit($policy['limits'], $kind, $inventory->where('kind', $kind)->count());
            }
            $id = DB::table('estate_records')->insertGetId($data + [
                'tenant_id' => $actor->tenant_id, 'kind' => $kind, 'created_at' => now(),
            ]);
            $event = 'record.created';
        }
        if ($kind === 'leads') {
            if ($existing?->status !== $data['status']) {
                LeadPipeline::event($actor->tenant_id, $id, 'stage', $actor, metadata: ['from' => $existing?->status, 'to' => $data['status']]);
            }
            if (isset($data['assignee_id']) && $existing?->assignee_id != $data['assignee_id']) {
                LeadPipeline::assigned($actor->tenant_id, $id, $existing?->assignee_id, $data['assignee_id'], $actor);
            }
            if (array_key_exists('due_on', $data) && $existing?->due_on !== $data['due_on']) {
                LeadPipeline::event($actor->tenant_id, $id, 'follow_up', $actor, 'Follow-up date updated.', ['due_on' => $data['due_on']]);
            }
        }
        PlatformAudit::write($request, $event, $actor->id, $actor->tenant_id, $id, ['kind' => $kind]);
        return ['id' => $id];
    }

    public function tenants(Request $request, ?int $id = null)
    {
        $actor = $this->actor($request);
        abort_unless(OperatorSecurity::permitted($request, $actor, 'tenants'), 403);
        abort_if($request->isMethod('POST') === ($id !== null), 405);
        $data = $request->validate([
            'name' => 'required|string|max:200', 'email' => 'required|email|max:200',
            'active' => 'required_without:status|boolean', 'status' => 'required_without:active|in:active,inactive,suspended,pending,deactivated',
            'slug' => ['sometimes', 'required', 'alpha_dash:ascii', 'lowercase', 'max:100', Rule::unique('tenants')->ignore($id)],
            'logo_url' => ['sometimes', 'nullable', 'string', 'max:500', OrganizationImageController::referenceRule('logo')],
            'favicon_url' => 'sometimes|nullable|url:https|max:500',
            'mobile' => ['sometimes', 'nullable', 'regex:/^\+[1-9][0-9]{7,14}$/D'],
            'primary_color' => ['sometimes', 'nullable', 'regex:/^#[0-9a-fA-F]{6}$/D'],
            'secondary_color' => ['sometimes', 'nullable', 'regex:/^#[0-9a-fA-F]{6}$/D'],
            'business_details' => 'sometimes|nullable|string|max:5000',
            'verified' => 'sometimes|boolean',
        ]);
        $data['status'] ??= $data['active'] ? 'active' : 'inactive';
        $data['active'] = $data['status'] === 'active';
        return DB::transaction(function () use ($request, $actor, $data, $id) {
            $data['updated_at'] = now();
            if (array_key_exists('verified', $data)) {
                $data['verified_at'] = $data['verified'] ? now() : null;
                unset($data['verified']);
            }
            if ($id === null) {
                $data['slug'] ??= Str::uuid()->toString();
                $id = DB::table('tenants')->insertGetId($data + ['created_at' => now()]);
                $event = 'tenant.created';
            } else {
                $query = DB::table('tenants')->where('id', $id);
                abort_unless($query->whereNull('deleted_at')->lockForUpdate()->first(), 404);
                $query->update($data);
                if (!$data['active']) {
                    DB::table('access_tokens')->whereIn('user_id', DB::table('users')->where('tenant_id', $id)->select('id'))->delete();
                }
                $event = 'tenant.updated';
            }
            PlatformAudit::write($request, $event, $actor->id, $id, $id, ['status' => $data['status']]);
            return ['id' => $id];
        });
    }

    public function members(Request $request, ?int $id = null)
    {
        $actor = $this->actor($request);
        abort_if($actor->role === 'employee', 403);
        abort_if($request->isMethod('POST') === ($id !== null), 405);
        $super = $actor->role === 'superadmin';
        abort_if($super && !OperatorSecurity::permitted($request, $actor, 'members'), 403);
        $member = $id === null ? null : DB::table('users')->where('id', $id)->whereNotNull('tenant_id')
            ->when(!$super, fn ($query) => $query->where('tenant_id', $actor->tenant_id)->where('role', 'employee'))->first();
        abort_if($id !== null && !$member, 404);
        $data = $request->validate([
            'name' => 'required|string|max:200',
            'email' => ['required', 'email', 'max:200', Rule::unique('users')->ignore($id)],
            'mobile' => ['nullable', 'regex:/^\+[1-9][0-9]{7,14}$/D'],
            'whatsapp_number' => ['nullable', 'regex:/^\+[1-9][0-9]{7,14}$/D'],
            'avatar_url' => 'nullable|url:https|max:500',
            'employee_code' => 'nullable|string|max:40', 'designation' => 'nullable|string|max:120',
            'emergency_contact' => ['nullable', 'regex:/^\+[1-9][0-9]{7,14}$/D'],
            'address' => 'nullable|string|max:500', 'identity_type' => 'nullable|string|max:60',
            'identity_last4' => 'nullable|digits:4',
            'password' => [$id === null ? 'required' : 'nullable', 'string', $super ? 'min:12' : 'min:8', 'max:72'],
            'active' => 'required|boolean',
            'role' => [$super ? 'required' : 'nullable', Rule::in(['admin', 'employee'])],
            'tenant_id' => [$super && !$member ? 'required' : 'nullable', 'integer', 'exists:tenants,id'],
            'module_permissions' => $super ? 'sometimes|nullable|array' : 'prohibited',
            'module_permissions.*' => [Rule::in(TenantAccess::features()), 'distinct'],
        ]);
        $data['tenant_id'] = $member?->tenant_id ?? ($super ? $data['tenant_id'] : $actor->tenant_id);
        $data['role'] = $super ? $data['role'] : 'employee';
        if (isset($data['module_permissions'])) {
            $data['module_permissions'] = json_encode($data['module_permissions'], JSON_THROW_ON_ERROR);
        }
        if (empty($data['password'])) {
            unset($data['password']);
        } else {
            abort_if(strlen($data['password']) > 72, 422, 'Password must contain at most 72 bytes.');
            $data['password'] = Hash::make($data['password']);
        }
        $data['updated_at'] = now();

        return DB::transaction(function () use ($request, $actor, $super, $id, $data) {
            $tenant = DB::table('tenants')->where('id', $data['tenant_id'])->whereNull('deleted_at')->lockForUpdate()->first();
            abort_unless($tenant, 404, 'Organization unavailable.');
            $policy = $super ? TenantAccess::policy($tenant) : TenantAccess::locked($actor, 'members');
            $users = DB::table('users')->where('tenant_id', $tenant->id);
            $current = $id === null ? null : (clone $users)->where('id', $id)->first();
            abort_if($id !== null && (!$current || (!$super && $current->role !== 'employee')), 404);
            if ($data['active'] && !$current?->active) {
                TenantAccess::enforceLimit($policy['limits'], 'users', (clone $users)->where('active', true)->count());
            }
            if ($data['active'] && (!$current?->active || $current->role !== $data['role'])) {
                TenantAccess::enforceLimit($policy['limits'], $data['role'].'s', (clone $users)->where('active', true)->where('role', $data['role'])->count());
            }
            if ($id === null) {
                $id = DB::table('users')->insertGetId($data + ['created_at' => now()]);
            } else {
                DB::table('users')->where('id', $id)->update($data);
                if (!$data['active'] || isset($data['password']) || $current->role !== $data['role']) {
                    DB::table('access_tokens')->where('user_id', $id)->delete();
                }
            }
            if (($data['role'] ?? $current?->role) === 'admin' && isset($data['password']) && $request->filled('password')) {
                DB::table('tenants')->where('id', $tenant->id)->update([
                    'login_secret' => \App\Services\SubscriptionLifecycle::secret($request->input('password')),
                    'updated_at' => now(),
                ]);
            }
            PlatformAudit::write($request, $current ? 'member.updated' : 'member.created', $actor->id, $tenant->id, $id, [
                'role' => $data['role'], 'active' => $data['active'], 'password_changed' => isset($data['password']),
            ]);
            return ['id' => $id];
        });
    }
}
