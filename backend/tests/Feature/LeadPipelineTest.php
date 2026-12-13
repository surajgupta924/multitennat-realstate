<?php

namespace Tests\Feature;

use App\Http\Controllers\IntegrationController;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class LeadPipelineTest extends TestCase
{
    use RefreshDatabase;

    public function test_signed_webhooks_route_once_and_preserve_history_across_stage_changes_and_transfers(): void
    {
        $this->seed(DatabaseSeeder::class);
        $this->withoutToken();
        $account = fn ($name) => DB::table('users')->where('email', $name.'@estateflow.demo')->first();
        $admin = $account('admin');
        $first = $account('employee');
        $second = $account('maya');
        DB::table('users')->where('id', $account('noah')->id)->update(['active' => false]);
        $credentials = ['app_secret' => 'test-secret', 'verify_token' => 'test-verify', 'phone_number_id' => '111', 'business_account_id' => '222', 'access_token' => 'test-token'];
        IntegrationController::store($admin->tenant_id, 'whatsapp', $credentials);
        $url = '/api/webhooks/whatsapp/'.$admin->tenant_id;
        $this->get($url.'?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=904')->assertOk()->assertSeeText('904');

        $webhook = function (array $payload, bool $valid = true) use ($url) {
            $body = json_encode($payload, JSON_THROW_ON_ERROR);
            return $this->call('POST', $url, [], [], [], [
                'CONTENT_TYPE' => 'application/json', 'HTTP_X_HUB_SIGNATURE_256' => 'sha256='.hash_hmac('sha256', $body, $valid ? 'test-secret' : 'wrong'),
            ], $body);
        };
        $send = function (string $id, string $mobile, bool $valid = true, string $phone = '111') use ($webhook) {
            return $webhook(['object' => 'whatsapp_business_account', 'entry' => [[
                'id' => '222', 'changes' => [['field' => 'messages', 'value' => [
                    'metadata' => ['phone_number_id' => $phone], 'contacts' => [['wa_id' => $mobile, 'profile' => ['name' => 'Customer']]],
                    'messages' => [['id' => $id, 'from' => $mobile, 'type' => 'text', 'text' => ['body' => 'Looking for a home'], 'timestamp' => (string) now()->timestamp]],
                ]]],
            ]]], $valid);
        };
        $send('invalid', '15550001111', false)->assertForbidden();
        $send('wrong-phone', '15550001111', phone: '333')->assertOk();
        $this->assertDatabaseMissing('estate_records', ['customer_mobile' => '+15550001111']);
        $send('m1', '15550001111')->assertOk();
        $send('m1', '15550001111')->assertOk();
        $send('m2', '15550002222')->assertOk();
        $send('m3', '15550003333')->assertOk();
        $lead = DB::table('estate_records')->where('customer_mobile', '+15550001111')->first();
        $this->assertEquals($first->id, $lead->assignee_id);
        $this->assertDatabaseHas('estate_records', ['customer_mobile' => '+15550002222', 'assignee_id' => $second->id]);
        $this->assertDatabaseHas('estate_records', ['customer_mobile' => '+15550003333', 'assignee_id' => $first->id]);
        $this->assertSame(1, DB::table('lead_events')->where('message_id', 'm1')->count());

        $login = fn ($name) => $this->postJson('/api/login', ['login' => $name.'@estateflow.demo', 'password' => 'EstateDemo24!'])->assertOk()->json('token');
        $path = '/api/leads/'.$lead->id;
        $this->withToken($login('maya'))->getJson($path)->assertNotFound();
        $this->patchJson($path.'/stage', ['stage' => 'Hot'])->assertNotFound();
        $this->withToken($login('meridian'))->getJson($path)->assertNotFound();
        $this->withToken($login('employee'))->patchJson($path.'/stage', ['stage' => 'Warm'])->assertNoContent();
        $this->postJson($path.'/interactions', ['type' => 'follow_up', 'body' => 'Call tomorrow', 'due_on' => '2026-12-11', 'update_follow_up' => true])->assertNoContent();
        $this->getJson($path)->assertOk()->assertJsonPath('lead.due_on', '2026-12-11')->assertJsonPath('last_interaction.body', 'Call tomorrow');

        config(['services.whatsapp.graph_version' => 'v25.0']);
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'out-1']]])]);
        $reply = ['send_key' => (string) Str::uuid(), 'body' => 'Thanks for your enquiry'];
        $this->postJson($path.'/whatsapp', $reply)->assertNoContent();
        $this->postJson($path.'/whatsapp', $reply)->assertConflict();
        Http::assertSentCount(1);
        $this->assertDatabaseHas('lead_events', ['lead_id' => $lead->id, 'message_id' => 'out-1', 'type' => 'whatsapp_out']);
        $webhook(['object' => 'whatsapp_business_account', 'entry' => [[
            'id' => '222', 'changes' => [['field' => 'messages', 'value' => [
                'metadata' => ['phone_number_id' => '111'],
                'statuses' => [['id' => 'out-1', 'status' => 'delivered', 'timestamp' => (string) now()->timestamp]],
            ]]],
        ]]])->assertOk();
        $this->getJson($path)->assertOk()->assertSee('delivered');

        $this->withToken($login('admin'))->patchJson('/api/records/leads/'.$lead->id, ['name' => 'Customer', 'status' => 'Warm', 'assignee_id' => $second->id])->assertOk();
        $send('m4', '15550001111')->assertOk();
        $this->assertDatabaseHas('estate_records', ['id' => $lead->id, 'assignee_id' => $second->id]);
        $this->assertDatabaseHas('lead_events', ['lead_id' => $lead->id, 'type' => 'assignment', 'actor_id' => $admin->id]);
        $this->assertDatabaseHas('lead_events', ['lead_id' => $lead->id, 'type' => 'stage', 'actor_id' => $first->id]);
        $this->getJson('/api/leads/pipeline')->assertOk()->assertJsonCount(3, 'employees');
        $this->withToken($login('employee'))->getJson($path)->assertNotFound();
        $this->withToken($login('maya'))->getJson($path)->assertOk()->assertJsonPath('lead.status', 'Warm');
        DB::table('users')->where('id', $second->id)->update(['active' => false]);
        $send('m5', '15550001111')->assertOk();
        $send('m6', '15550004444')->assertOk();
        $this->assertDatabaseHas('estate_records', ['id' => $lead->id, 'assignee_id' => $second->id]);
        $this->assertDatabaseHas('estate_records', ['customer_mobile' => '+15550004444', 'assignee_id' => $first->id]);

        $orphan = DB::table('estate_records')->insertGetId([
            'tenant_id' => $admin->tenant_id, 'kind' => 'leads', 'status' => 'Cool', 'name' => 'Orphan',
            'customer_mobile' => '+15550005555', 'lead_source' => 'WhatsApp', 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->withToken($login('admin'))->getJson('/api/leads/pipeline')->assertOk();
        $this->assertNotNull(DB::table('estate_records')->where('id', $orphan)->value('assignee_id'));
        $this->withToken($login('employee'))->getJson('/api/workspace')->assertOk()
            ->assertJsonFragment(['customer_mobile' => '+15550004444'])
            ->assertJsonMissing(['customer_mobile' => '+15550002222']);
    }
}
