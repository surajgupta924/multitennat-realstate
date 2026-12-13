<?php

namespace App\Services;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

class WhatsAppBusiness
{
    public static function credentials(int $tenant): array
    {
        $encrypted = DB::table('tenant_integrations')->where('tenant_id', $tenant)
            ->where('provider', 'whatsapp')->value('encrypted_credentials');
        return $encrypted ? json_decode(Crypt::decryptString($encrypted), true, flags: JSON_THROW_ON_ERROR) : [];
    }

    public static function sendText(array $credentials, string $mobile, string $text, string $sendKey): string
    {
        $number = $credentials['phone_number_id'] ?? '';
        $version = config('services.whatsapp.graph_version');
        abort_unless(ctype_digit($number) && !empty($credentials['access_token']) && preg_match('/^v\d+\.\d+$/D', $version ?? ''),
            409, 'Configure the WhatsApp phone ID, access token and Graph API version before sending.');
        $response = Http::withToken($credentials['access_token'])->connectTimeout(3)->timeout(8)
            ->post("https://graph.facebook.com/{$version}/{$number}/messages", [
                'messaging_product' => 'whatsapp', 'recipient_type' => 'individual',
                'to' => ltrim($mobile, '+'), 'type' => 'text', 'text' => ['body' => $text],
                'biz_opaque_callback_data' => $sendKey,
            ]);
        $id = $response->json('messages.0.id');
        abort_unless($response->successful() && is_string($id) && $id !== '', 502,
            'WhatsApp did not accept the message. Check the connection and the customer service window.');
        return $id;
    }
}
