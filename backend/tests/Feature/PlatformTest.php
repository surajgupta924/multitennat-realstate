<?php

namespace Tests\Feature;

use App\Services\OperatorSecurity;
use App\Jobs\PublishAnnouncement;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class PlatformTest extends TestCase
{
    use RefreshDatabase;

    private const PASSWORD = 'Tests-only-password-521';

    public function test_super_admin_changes_are_enforced_in_the_tenant_workspace(): void
    {
        $this->account('operator', 'superadmin');
        $operator = $this->token('operator');
        $this->withToken($operator);
        $tenant = $this->postJson('/api/tenants', ['name' => 'First agency', 'email' => 'one@example.com', 'status' => 'active', 'slug' => 'first-agency'])->assertOk()->json('id');
        $other = $this->postJson('/api/tenants', ['name' => 'Second agency', 'email' => 'two@example.com', 'status' => 'active', 'slug' => 'second-agency'])->assertOk()->json('id');
        $this->account('admin', 'admin', $tenant);
        $this->account('outsider', 'admin', $other);
        $admin = $this->token('admin');
        $outsider = $this->token('outsider');
        $plan = [
            'name' => 'Starter', 'interval_months' => 1, 'price_minor' => 120000, 'currency' => 'INR',
            'trial_days' => 7, 'grace_days' => 2, 'active' => true,
            'features' => ['properties', 'members', 'support'], 'limits' => ['records' => 1, 'employees' => 0],
        ];
        $planId = $this->postJson('/api/platform/plans', $plan)->assertOk()->json('id');
        $this->postJson("/api/platform/tenants/$tenant/subscription", ['action' => 'trial', 'plan_id' => $planId])->assertOk();

        $this->withToken($admin)->getJson('/api/platform/summary')->assertForbidden();
        $this->getJson('/api/workspace')->assertJsonMissingPath('statuses.leads')->assertJsonPath('statuses.properties.0', 'Available');
        $this->postJson('/api/records/leads', ['name' => 'Forbidden', 'status' => 'New'])->assertForbidden();
        $property = $this->postJson('/api/records/properties', ['name' => 'Lot 80', 'status' => 'Available'])->assertOk()->json('id');
        $this->postJson('/api/records/properties', ['name' => 'Lot 81', 'status' => 'Available'])->assertConflict();
        $this->postJson('/api/members', [
            'name' => 'New agent', 'email' => 'agent@example.com', 'password' => self::PASSWORD, 'active' => true,
        ])->assertConflict();
        $this->withToken($outsider)->patchJson("/api/records/properties/$property", ['name' => 'Foreign write', 'status' => 'Sold'])->assertNotFound();

        $this->withToken($operator)->postJson("/api/platform/tenants/$tenant/control", ['action' => 'features', 'features' => ['properties' => false]])->assertOk();
        $this->withToken($admin)->getJson('/api/workspace')->assertJsonCount(0, 'records');
        $this->patchJson("/api/records/properties/$property", ['name' => 'Lot 80', 'status' => 'Sold'])->assertForbidden();
        $this->withToken($operator)->postJson("/api/platform/tenants/$tenant/control", ['action' => 'features', 'features' => []])->assertOk();
        $this->withToken($admin)->getJson('/api/workspace')->assertJsonCount(1, 'records');
        $this->travel(10)->days();
        $this->withToken($operator = $this->token('operator'))->getJson('/api/platform/summary')->assertOk()->assertJsonPath('subscriptions.expired', 1);
        $this->withToken($admin)->getJson('/api/workspace')->assertUnauthorized();
        $this->postJson('/api/login', ['email' => 'admin@example.com', 'password' => self::PASSWORD])->assertUnauthorized();
        $this->withToken($operator)->postJson("/api/platform/tenants/$tenant/subscription", ['action' => 'renew'])->assertOk();
        $this->withToken($admin = $this->token('admin'))->getJson('/api/workspace')->assertOk();
        $this->withToken($operator)->postJson("/api/platform/tenants/$tenant/control", ['action' => 'archive', 'confirm' => 'invalid'])->assertUnprocessable();
        $this->postJson("/api/platform/tenants/$tenant/control", ['action' => 'archive', 'confirm' => (string) $tenant])->assertOk();
        $this->getJson('/api/platform/directory/tenants?archived=1')->assertOk()->assertJsonPath('data.0.slug', 'first-agency');
        $this->withToken($admin)->getJson('/api/workspace')->assertUnauthorized();
        $this->withToken($operator)->postJson("/api/platform/tenants/$tenant/control", ['action' => 'restore', 'confirm' => 'first-agency'])->assertOk();
        $this->assertDatabaseHas('tenants', ['id' => $tenant, 'status' => 'inactive', 'deleted_at' => null]);
    }

    public function test_credentials_billing_support_and_sessions_are_scoped_and_audited(): void
    {
        $tenant = DB::table('tenants')->insertGetId(['name' => 'Alpha', 'email' => 'alpha@example.com']);
        $other = DB::table('tenants')->insertGetId(['name' => 'Beta', 'email' => 'beta@example.com']);
        $this->account('operator', 'superadmin');
        $this->account('alpha', 'admin', $tenant);
        $this->account('beta', 'admin', $other);
        $operator = $this->token('operator');
        $admin = $this->token('alpha');
        $outside = $this->token('beta');

        $this->withToken($admin)->putJson("/api/platform/tenants/$tenant/integrations/stripe", ['credentials' => ['secret_key' => 'test-secret']])->assertForbidden();
        $stripe = ['secret_key' => 'sk_test_AlphaSecret', 'account_id' => 'acct_Alpha'];
        $this->withToken($operator)->putJson("/api/platform/tenants/$tenant/integrations/stripe", ['credentials' => $stripe])->assertNoContent();
        $this->putJson("/api/platform/tenants/$other/integrations/stripe", ['credentials' => ['secret_key' => 'sk_test_BetaSecret', 'account_id' => 'acct_Beta']])->assertNoContent();
        $cipher = DB::table('tenant_integrations')->where('tenant_id', $tenant)->value('encrypted_credentials');
        $this->assertSame($stripe, json_decode(Crypt::decryptString($cipher), true));
        $this->getJson('/api/platform/directory/integrations')->assertOk()->assertDontSee($stripe['secret_key'])->assertJsonMissingPath('data.0.encrypted_credentials');
        Http::preventStrayRequests();
        Http::fake(['https://api.stripe.com/v1/accounts/acct_Alpha' => Http::response(['id' => 'acct_Alpha'])]);
        $this->postJson("/api/platform/tenants/$tenant/integrations/stripe/test")->assertOk()->assertJsonPath('connected', true)
            ->assertDontSee($stripe['secret_key']);
        Http::assertSent(fn ($request) => $request->url() === 'https://api.stripe.com/v1/accounts/acct_Alpha'
            && $request->hasHeader('Authorization', 'Basic '.base64_encode($stripe['secret_key'].':')));

        $invoice = $this->postJson('/api/platform/billing', [
            'tenant_id' => $tenant, 'description' => 'First term', 'subtotal_minor' => 10000, 'tax_basis_points' => 1800, 'currency' => 'INR',
        ])->assertOk()->json('id');
        $reference = $this->getJson('/api/platform/directory/billing')->assertOk()->assertJsonPath('data.0.total_minor', 11800)->json('data.0.reference');
        $this->patchJson("/api/platform/billing/$invoice", ['status' => 'paid', 'reference' => $reference, 'transaction_id' => 'receipt-123', 'payment_method' => 'Bank transfer'])->assertOk();
        $this->getJson('/api/platform/directory/billing?q=receipt-123')->assertOk()->assertJsonPath('data.0.payment_method', 'Bank transfer');
        $this->getJson('/api/platform/summary')->assertOk()->assertJsonPath('monthly_revenue.0.currency', 'INR');
        $export = $this->get('/api/platform/directory/billing?tenant_id='.$tenant.'&export=csv')->assertOk();
        $csv = $export->streamedContent();
        $this->assertStringContainsString($reference, $csv);
        $this->assertStringContainsString('receipt-123', $csv);
        $this->patchJson("/api/platform/billing/$invoice", ['status' => 'refunded', 'reference' => $reference])->assertOk();
        $this->getJson('/api/platform/summary')->assertJsonCount(0, 'monthly_revenue');

        $ticket = $this->withToken($admin)->postJson('/api/support', ['title' => 'Access issue', 'body' => 'Please help', 'priority' => 'normal'])->assertOk()->json('id');
        $this->withToken($outside)->getJson("/api/support/$ticket")->assertNotFound();
        $this->postJson("/api/support/$ticket/messages", ['body' => 'Foreign write'])->assertNotFound();
        $this->withToken($operator)->postJson("/api/support/$ticket/messages", ['body' => 'Private analysis', 'internal' => true])->assertOk();
        $this->withToken($admin)->getJson("/api/support/$ticket")->assertOk()->assertDontSee('Private analysis')->assertSee('Please help');
        $this->withToken($operator)->getJson("/api/support/$ticket")->assertOk()->assertSee('Private analysis');
        $session = $this->getJson('/api/platform/directory/sessions?q=alpha')->assertOk()->assertJsonMissingPath('data.0.digest')->json('data.0.session_id');
        $this->deleteJson('/api/platform/sessions/'.$session)->assertNoContent();
        $this->withToken($admin)->getJson('/api/workspace')->assertUnauthorized();
        $this->withToken($operator)->getJson('/api/platform/directory/audit?tenant_id='.$tenant)->assertOk()->assertSee('auth.session_revoked')->assertDontSee($stripe['secret_key'])->assertDontSee('Private analysis');
        $this->getJson('/api/platform/directory/members?role=admin&tenant_id='.$tenant)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/platform/directory/members?role=employee&tenant_id='.$tenant)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/platform/directory/audit?tenant_id='.$tenant.'&category=login')->assertOk()->assertSee('auth.login')->assertDontSee('billing.paid');
    }

    public function test_platform_operator_permissions_ip_restrictions_and_totp_replay_protection(): void
    {
        $this->account('security', 'superadmin');
        config(['platform.require_operator_totp' => true, 'platform.operator_ip_ranges' => ['127.0.0.1']]);
        $credentials = ['email' => 'security@example.com', 'password' => self::PASSWORD];
        $this->postJson('/api/login', $credentials)->assertUnauthorized();

        $key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
        $this->assertSame('287082', OperatorSecurity::code($key, 1));
        DB::table('users')->where('email', $credentials['email'])->update([
            'operator_totp' => Crypt::encryptString($key), 'platform_permissions' => '["overview"]',
        ]);
        $this->postJson('/api/login', $credentials)->assertUnauthorized()
            ->assertJsonPath('code', 'authenticator_required')->assertJsonMissingPath('token');
        $credentials['totp'] = OperatorSecurity::code($key, intdiv(now()->timestamp, 30));
        $token = $this->postJson('/api/login', $credentials)->assertOk()->json('token');
        $this->postJson('/api/login', $credentials)->assertUnauthorized();
        $this->withToken($token)->getJson('/api/platform/summary')->assertOk();
        $this->getJson('/api/platform/directory/members')->assertForbidden();
        $this->getJson('/api/support')->assertForbidden();
        $this->postJson('/api/tenants', ['name' => 'Rejected', 'email' => 'tenant@example.com', 'active' => true])->assertForbidden();
        config(['platform.operator_ip_ranges' => ['192.0.2.0/24']]);
        $this->getJson('/api/platform/summary')->assertForbidden();
    }

    public function test_announcements_and_maintenance_apply_to_tenant_workspaces(): void
    {
        config(['queue.default' => 'database']);
        Queue::fake();
        $tenant = DB::table('tenants')->insertGetId(['name' => 'Alpha', 'email' => 'alpha@example.com']);
        $other = DB::table('tenants')->insertGetId(['name' => 'Beta', 'email' => 'beta@example.com']);
        $this->account('operator', 'superadmin');
        $this->account('alpha', 'admin', $tenant);
        $this->account('beta', 'admin', $other);
        $operator = $this->token('operator');
        $alpha = $this->token('alpha');
        $beta = $this->token('beta');

        $this->withToken($beta)->postJson('/api/platform/announcements', [])->assertForbidden();
        $id = $this->withToken($operator)->postJson('/api/platform/announcements', [
            'tenant_ids' => [$tenant], 'title' => 'Tenant maintenance', 'body' => 'Upcoming maintenance window.',
        ])->assertOk()->json('id');
        Queue::assertPushed(PublishAnnouncement::class, fn (PublishAnnouncement $job) => $job->announcementId === $id);
        $job = new PublishAnnouncement($id);
        $job->handle();
        $job->handle();
        $this->assertDatabaseCount('tenant_announcements', 1);
        $this->getJson('/api/platform/directory/announcements?tenant_id='.$tenant)->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/platform/directory/announcements?tenant_id='.$other)->assertOk()->assertJsonCount(0, 'data');
        $this->withToken($beta)->getJson('/api/workspace')->assertJsonCount(0, 'announcements');
        $this->withToken($alpha)->getJson('/api/workspace')->assertJsonPath('announcements.0.title', 'Tenant maintenance');

        $settings = ['name' => 'Real Workspace', 'logo_url' => null, 'favicon_url' => null, 'terms_url' => null, 'privacy_url' => null, 'currency' => 'INR', 'tax_basis_points' => 1800, 'timezone' => 'Asia/Kolkata'];
        $this->withToken($operator)->putJson('/api/platform/settings', ['maintenance' => true] + $settings)->assertOk()->assertJsonPath('timezone', 'Asia/Kolkata');
        $this->getJson('/api/branding')->assertOk()->assertJsonPath('maintenance', true)->assertJsonMissingPath('tax_basis_points');
        $this->withToken($alpha)->getJson('/api/workspace')->assertStatus(503);
        $this->withToken($operator)->getJson('/api/platform/summary')->assertOk();
        $this->putJson('/api/platform/settings', ['maintenance' => false] + $settings)->assertOk();
        $this->withToken($alpha)->getJson('/api/workspace')->assertOk();
    }

    public function test_transfer_and_bulk_status_changes_preserve_tenant_boundaries(): void
    {
        $from = DB::table('tenants')->insertGetId(['name' => 'From', 'email' => 'from@example.com', 'slug' => 'from']);
        $to = DB::table('tenants')->insertGetId(['name' => 'To', 'email' => 'to@example.com', 'slug' => 'to']);
        $this->account('operator', 'superadmin');
        $this->account('agent', 'employee', $from);
        $operator = $this->token('operator');
        $agent = $this->token('agent');
        $member = DB::table('users')->where('email', 'agent@example.com')->value('id');
        $record = $this->withToken($agent)->postJson('/api/records/leads', ['name' => 'Source lead', 'status' => 'New'])->assertOk()->json('id');
        $this->withToken($operator)->postJson("/api/platform/members/$member/transfer", ['tenant_id' => $to, 'confirm' => 'wrong'])->assertUnprocessable();
        $this->postJson("/api/platform/members/$member/transfer", ['tenant_id' => $to, 'confirm' => (string) $to])->assertOk();
        $this->assertDatabaseHas('estate_records', ['id' => $record, 'tenant_id' => $from, 'assignee_id' => null]);
        $this->withToken($agent)->getJson('/api/workspace')->assertUnauthorized();
        $new = $this->token('agent');
        $this->withToken($new)->getJson('/api/workspace')->assertJsonPath('user.tenant_id', $to)->assertJsonCount(0, 'records');
        $payload = ['ids' => [$from, $to], 'status' => 'suspended', 'confirm' => 'CHANGE ACCESS'];
        $this->withToken($operator)->postJson('/api/platform/tenants/bulk-status', $payload)->assertOk()->assertJsonPath('updated', 2);
        $this->withToken($new)->getJson('/api/workspace')->assertUnauthorized();
        $this->withToken($operator)->getJson('/api/platform/summary')->assertOk()->assertJsonPath('tenant_statuses.suspended', 2);
    }

    private function account(string $name, string $role, ?int $tenant = null): void
    {
        DB::table('users')->insert(['name' => $name, 'email' => "$name@example.com", 'role' => $role, 'tenant_id' => $tenant, 'password' => Hash::make(self::PASSWORD)]);
    }

    private function token(string $name): string
    {
        return $this->postJson('/api/login', ['email' => "$name@example.com", 'password' => self::PASSWORD])->assertOk()->json('token');
    }
}
