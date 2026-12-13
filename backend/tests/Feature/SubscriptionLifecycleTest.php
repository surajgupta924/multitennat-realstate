<?php

namespace Tests\Feature;

use App\Services\SubscriptionLifecycle;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class SubscriptionLifecycleTest extends TestCase
{
    use RefreshDatabase;

    public function test_reminders_then_disable_login_when_subscription_ends(): void
    {
        $password = 'Onboarding-test-only-514';
        $this->travelTo(now()->startOfDay());
        $now = now();
        $tenant = DB::table('tenants')->insertGetId([
            'name' => 'Notice Org', 'email' => 'notice@example.test', 'active' => true, 'status' => 'active',
            'login_secret' => SubscriptionLifecycle::secret($password), 'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('users')->insert([
            'name' => 'Admin', 'email' => 'notice-admin@example.test', 'role' => 'admin', 'tenant_id' => $tenant,
            'password' => Hash::make($password), 'active' => true, 'created_at' => $now, 'updated_at' => $now,
        ]);
        $plan = DB::table('saas_plans')->insertGetId([
            'name' => 'Notice plan', 'interval_months' => 1, 'price_minor' => 1000, 'currency' => 'INR',
            'trial_days' => 0, 'grace_days' => 0, 'active' => true, 'features' => '[]', 'limits' => '[]',
            'created_at' => $now, 'updated_at' => $now,
        ]);
        DB::table('saas_subscriptions')->insert([
            'tenant_id' => $tenant, 'plan_id' => $plan, 'status' => 'active',
            'starts_at' => $now, 'ends_at' => $now->copy()->addDays(10), 'created_at' => $now, 'updated_at' => $now,
        ]);

        $this->assertSame(['reminded' => 1, 'expired' => 0], SubscriptionLifecycle::run());
        $this->travel(1)->days();
        $this->assertSame(['reminded' => 1, 'expired' => 0], SubscriptionLifecycle::run());
        $this->assertEquals(2, DB::table('subscription_notices')->where('tenant_id', $tenant)->count());
        $this->assertEquals(2, DB::table('tenant_announcements')->where('tenant_id', $tenant)->count());
        $this->postJson('/api/login', ['email' => 'notice-admin@example.test', 'password' => $password])->assertOk();

        $this->travel(9)->days();
        $this->assertSame(['reminded' => 0, 'expired' => 1], SubscriptionLifecycle::run());
        $this->postJson('/api/login', ['email' => 'notice-admin@example.test', 'password' => $password])->assertUnauthorized();
        $this->assertDatabaseHas('saas_subscriptions', ['tenant_id' => $tenant, 'status' => 'expired']);
        $this->assertDatabaseHas('users', ['tenant_id' => $tenant, 'active' => false]);
    }
}
