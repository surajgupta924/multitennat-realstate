<?php

namespace Tests\Feature;

use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WorkspaceTest extends TestCase
{
    use RefreshDatabase;

    private function token(string $account): string
    {
        return $this->postJson('/api/login', [
            'email' => "$account@estateflow.demo",
            'password' => 'EstateDemo24!',
        ])->assertOk()->json('token');
    }

    public function test_workspace_enforces_role_and_tenant_boundaries(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->getJson('/api/workspace')->assertUnauthorized();

        $this->withToken($this->token('super'))->getJson('/api/workspace')
            ->assertOk()->assertJsonPath('user.role', 'superadmin')
            ->assertJsonCount(4, 'tenants')->assertJsonCount(0, 'records');
        $this->postJson('/api/tenants', ['name' => 'Agency', 'email' => 'agency@example.com', 'active' => true])
            ->assertOk();

        $this->withToken($this->token('admin'))->getJson('/api/workspace')
            ->assertOk()->assertJsonPath('user.role', 'admin')->assertJsonCount(0, 'tenants')
            ->assertDontSee('Meridian Garden Townhouse');
        $this->postJson('/api/tenants', [])->assertForbidden();
        $data = ['name' => 'Test listing', 'status' => 'Available'];
        $id = $this->postJson('/api/records/properties', $data)->assertOk()->json('id');
        $this->patchJson("/api/records/properties/$id", ['status' => 'Sold'] + $data)->assertOk();
        $this->deleteJson("/api/records/properties/$id")->assertNoContent();

        $this->withToken($this->token('employee'))->getJson('/api/workspace')
            ->assertOk()->assertJsonPath('user.role', 'employee')->assertJsonCount(0, 'members')
            ->assertDontSee('Westbridge retainer')->assertDontSee('Prepare Parkside offer');
        $this->postJson('/api/records/properties', $data)->assertForbidden();
        $lead = ['name' => 'New referral', 'status' => 'New'];
        $leadId = $this->postJson('/api/records/leads', $lead)->assertOk()->json('id');
        $this->deleteJson("/api/records/leads/$leadId")->assertForbidden();
        $this->getJson('/api/workspace')->assertSee('New referral');
        $this->deleteJson('/api/session')->assertNoContent();
        $this->getJson('/api/workspace')->assertUnauthorized();

        $this->withToken($this->token('meridian'))->getJson('/api/workspace')
            ->assertOk()->assertJsonCount(1, 'records')->assertSee('Meridian Garden Townhouse');
        $this->patchJson("/api/records/leads/$leadId", $lead)->assertNotFound();
    }
}
