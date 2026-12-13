<?php

namespace App\Http\Controllers;

use App\Services\PlatformAudit;
use App\Services\TenantAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

class IntegrationController extends WorkspaceController
{
    public const PROVIDERS = ['whatsapp', 'smtp', 'sms', 'razorpay', 'cashfree', 'stripe', 'ai', 'webhook'];

    public static function store(int $tenant, string $provider, array $credentials): void
    {
        DB::table('tenant_integrations')->upsert([
            'tenant_id' => $tenant, 'provider' => $provider,
            'encrypted_credentials' => Crypt::encryptString(json_encode($credentials, JSON_THROW_ON_ERROR)),
            'created_at' => now(), 'updated_at' => now(),
        ], ['tenant_id', 'provider'], ['encrypted_credentials', 'updated_at']);
    }

    public function index(Request $request): array
    {
        $actor = $this->actor($request);
        abort_unless($actor->role === 'admin', 403);
        return DB::transaction(function () use ($actor) {
            TenantAccess::locked($actor, 'integrations');
            return ['providers' => self::PROVIDERS, 'configured' => DB::table('tenant_integrations')
                ->where('tenant_id', $actor->tenant_id)->orderBy('provider')->get(['provider', 'updated_at'])];
        });
    }

    public function update(Request $request, string $provider)
    {
        $actor = $this->actor($request);
        abort_unless($actor->role === 'admin', 403);
        abort_unless(in_array($provider, self::PROVIDERS, true), 404);
        $remove = $request->isMethod('DELETE');
        $data = $remove ? [] : $request->validate(['credentials' => 'required|array|min:1|max:20', 'credentials.*' => 'required|string|max:2000']);
        return DB::transaction(function () use ($request, $actor, $provider, $remove, $data) {
            TenantAccess::locked($actor, 'integrations');
            if ($remove) {
                DB::table('tenant_integrations')->where('tenant_id', $actor->tenant_id)->where('provider', $provider)->delete();
            } else {
                self::store($actor->tenant_id, $provider, $data['credentials']);
            }
            PlatformAudit::write($request, 'integration.'.($remove ? 'removed' : 'rotated'), $actor->id, $actor->tenant_id, details: ['provider' => $provider]);
            return response()->noContent();
        });
    }
}
