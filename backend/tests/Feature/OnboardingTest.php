<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class OnboardingTest extends TestCase
{
    use RefreshDatabase;

    public function test_onboarded_organizations_share_login_and_keep_separate_data_and_credentials(): void
    {
        $password = 'Onboarding-test-only-514';
        DB::table('users')->insert(['name' => 'Operator', 'email' => 'operator@example.test', 'role' => 'superadmin', 'password' => Hash::make($password)]);
        $operator = $this->postJson('/api/login', ['email' => 'operator@example.test', 'password' => $password])->assertOk()->json('token');
        $this->withToken($operator);
        $plan = $this->postJson('/api/platform/plans', [
            'name' => 'Onboarding plan', 'interval_months' => 6, 'price_minor' => 10000, 'currency' => 'INR',
            'trial_days' => 0, 'grace_days' => 0, 'active' => true, 'features' => ['properties', 'leads', 'clients', 'integrations'],
            'limits' => ['properties' => 2, 'active_properties' => 1],
        ])->assertOk()->json('id');
        $organizations = [];
        Storage::fake('local');
        $image = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/7i8AAAAASUVORK5CYII=');
        $logo = $this->post('/api/platform/organization-images/logo', ['file' => UploadedFile::fake()->createWithContent('logo.png', $image)])->assertOk()->json('url');
        $photo = $this->post('/api/platform/organization-images/owner-photo', ['file' => UploadedFile::fake()->createWithContent('owner.png', $image)])->assertOk()->json('url');
        $this->get($logo)->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->get($photo)->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->withoutToken()->getJson($photo)->assertUnauthorized();
        $this->withToken($operator);
        $this->getJson('/api/platform/onboarding')->assertOk()->assertJsonStructure(['plans' => [['starts_at', 'ends_at']]]);
        $document = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n";
        foreach (['alpha', 'beta'] as $agency) {
            $draft = Str::uuid()->toString();
            $url = '/api/platform/onboarding/'.$draft;
            $data = [
                'organization' => ['name' => ucfirst($agency), 'email' => "$agency@example.test",
                    'primary_color' => '#345678', 'mobile' => '+919876543210'],
                'owner' => ['name' => "$agency owner", 'email' => "owner-$agency@example.test", 'mobile' => '+919812345678', 'identity_number' => 'sensitive-id'],
                'office' => ['address' => 'Office address', 'country' => 'India', 'state' => 'Delhi', 'city' => 'New Delhi', 'postal_code' => '110001'],
                'admin' => ['name' => "$agency admin", 'email' => "admin-$agency@example.test", 'mobile' => '+919876543211', 'password' => $password, 'active' => true],
                'subscription' => ['plan_id' => $plan],
                'limits' => ['leads' => 1],
                'integrations' => ['whatsapp' => ['access_token' => "$agency-tenant-token"]],
                'documents' => ['rera' => base64_encode($document)],
            ];
            if ($agency === 'alpha') {
                $data['organization']['logo_url'] = $logo;
                $data['owner']['photo_url'] = $photo;
            } else {
                $data['owner']['email'] = 'admin-beta@example.test';
                unset($data['admin']['name'], $data['admin']['email'], $data['admin']['mobile']);
                $data['admin']['same_as_owner'] = true;
            }
            $this->putJson($url, ['mode' => 'draft'] + $data)->assertOk();
            $this->getJson($url)->assertOk()->assertJsonMissingPath('admin.password')->assertJsonMissingPath('owner.identity_number')->assertJsonMissingPath('integrations')->assertJsonMissingPath('documents');
            $this->putJson($url, ['mode' => 'active', 'limits' => ['document_bytes' => 0]] + $data)->assertConflict();
            $this->assertDatabaseMissing('tenants', ['email' => "$agency@example.test"]);
            $id = $this->putJson($url, ['mode' => 'active'] + $data)->assertOk()->json('id');
            $this->putJson($url, ['mode' => 'active'] + $data)->assertOk()->assertJsonPath('id', $id);
            $this->getJson("/api/platform/tenants/$id/profile")->assertOk()->assertJsonPath('owner.name', "$agency owner")
                ->assertJsonMissingPath('organization.slug')->assertJsonPath('usage.document_bytes', strlen($document))->assertDontSee('sensitive-id');
            $this->assertSame($document, $this->get("/api/platform/tenants/$id/documents/rera")->assertOk()->streamedContent());
            $organizations[$agency] = DB::table('tenants')->find($id);
            $this->assertTrue(Str::isUuid($organizations[$agency]->slug));
            $subscription = DB::table('saas_subscriptions')->where('tenant_id', $id)->first();
            $this->assertSame($organizations[$agency]->created_at, $subscription->starts_at);
            $this->assertSame(\Illuminate\Support\Carbon::parse($subscription->starts_at)->addMonthsNoOverflow(6)->toDateTimeString(), $subscription->ends_at);
        }
        $this->assertDatabaseCount('saas_payments', 2);
        $this->assertDatabaseCount('users', 3);
        $this->getJson('/api/platform/directory/tenants')->assertOk()->assertJsonMissingPath('data.0.onboarding_details');

        $this->postJson('/api/login', ['login' => '+919876543211', 'password' => $password])->assertUnauthorized();
        $alpha = $this->postJson('/api/login', ['login' => '+919876543211', 'password' => $password,
            'organization_code' => $organizations['alpha']->organization_code])->assertOk()->json('token');
        $this->postJson('/api/login', ['login' => 'admin-alpha@example.test', 'password' => $password,
            'organization_code' => $organizations['beta']->organization_code])->assertUnauthorized();
        $beta = $this->postJson('/api/login', ['login' => 'admin-beta@example.test', 'password' => $password])->assertOk()->json('token');
        $this->withToken($alpha)->getJson('/api/workspace')->assertOk()->assertJsonPath('organization.logo_url', $logo);
        $this->getJson($photo)->assertForbidden();
        $this->getJson('/api/workspace/integrations')->assertOk()->assertJsonPath('configured.0.provider', 'whatsapp')->assertDontSee('tenant-token');
        $this->putJson('/api/workspace/integrations/whatsapp', ['tenant_id' => $organizations['beta']->id, 'credentials' => ['access_token' => 'alpha-replacement']])->assertNoContent();
        $betaCredentials = DB::table('tenant_integrations')->where('tenant_id', $organizations['beta']->id)->value('encrypted_credentials');
        $this->assertSame('beta-tenant-token', json_decode(Crypt::decryptString($betaCredentials), true)['access_token']);
        $property = $this->postJson('/api/records/properties', ['name' => 'Alpha property', 'status' => 'Available'])->assertOk()->json('id');
        $this->postJson('/api/records/properties', ['name' => 'Too many active listings', 'status' => 'Available'])->assertConflict();
        $this->postJson('/api/records/leads', ['name' => 'Alpha lead', 'status' => 'New'])->assertOk();
        $this->postJson('/api/records/leads', ['name' => 'Second lead', 'status' => 'New'])->assertConflict();
        $this->postJson('/api/records/clients', ['name' => 'Alpha customer', 'status' => 'Scheduled'])->assertOk();

        $this->withToken($beta)->getJson('/api/workspace')->assertOk()->assertJsonPath('organization.name', 'Beta')->assertJsonCount(0, 'records');
        $this->patchJson("/api/records/properties/$property", ['name' => 'Foreign edit', 'status' => 'Sold'])->assertNotFound();
        $this->getJson('/api/platform/tenants/'.$organizations['alpha']->id.'/profile')->assertForbidden();
        $this->getJson('/api/platform/tenants/'.$organizations['alpha']->id.'/documents/rera')->assertForbidden();
        $this->withToken($operator)->getJson('/api/platform/summary?tenant_id='.$organizations['alpha']->id.'&plan_id='.$plan.'&status=active')
            ->assertOk()->assertJsonPath('properties.Available', 1)->assertJsonPath('leads', 1)->assertJsonPath('tenant_statuses.active', 1);
    }
}
