<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\IpUtils;

class OperatorSecurity
{
    public const PERMISSIONS = ['overview', 'tenants', 'members', 'plans', 'subscriptions', 'billing', 'integrations', 'audit', 'sessions', 'operations', 'support', 'settings', 'announcements'];
    private const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function permitted(Request $request, object $actor, ?string $permission = null): bool
    {
        $ranges = config('platform.operator_ip_ranges');
        return $actor->role === 'superadmin' && $actor->tenant_id === null
            && (!$ranges || IpUtils::checkIp($request->ip() ?? '', $ranges))
            && ($permission === null || $actor->platform_permissions === null || in_array($permission, TenantAccess::decode($actor->platform_permissions), true));
    }

    public static function consume(object $operator, ?string $code): bool
    {
        if (!$operator->operator_totp) {
            return !config('platform.require_operator_totp');
        }
        if ($code === null || !preg_match('/^[0-9]{6}$/D', $code)) {
            return false;
        }
        $secret = Crypt::decryptString($operator->operator_totp);
        $step = intdiv(now()->timestamp, 30);
        foreach ([$step, $step - 1, $step + 1] as $counter) {
            if (hash_equals(self::code($secret, $counter), $code)) {
                return DB::table('users')->where('id', $operator->id)->where('operator_totp', $operator->operator_totp)
                    ->where(fn ($q) => $q->whereNull('operator_totp_counter')->orWhere('operator_totp_counter', '<', $counter))
                    ->update(['operator_totp_counter' => $counter]) === 1;
            }
        }
        return false;
    }

    public static function code(string $base32, int $counter): string
    {
        $bits = '';
        foreach (str_split($base32) as $character) {
            $bits .= str_pad(decbin(strpos(self::BASE32, $character)), 5, '0', STR_PAD_LEFT);
        }
        $key = '';
        foreach (str_split($bits, 8) as $octet) {
            if (strlen($octet) === 8) {
                $key .= chr(bindec($octet));
            }
        }
        $hash = hash_hmac('sha1', pack('J', $counter), $key, true);
        $offset = ord($hash[19]) & 0x0f;
        $value = unpack('N', substr($hash, $offset, 4))[1] & 0x7fffffff;
        return str_pad((string) ($value % 1000000), 6, '0', STR_PAD_LEFT);
    }
}
