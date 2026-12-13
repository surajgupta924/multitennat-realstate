<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class PlatformSettings
{
    public const DEFAULTS = [
        'name' => 'Estateflow',
        'logo_url' => null,
        'favicon_url' => null,
        'terms_url' => null,
        'privacy_url' => null,
        'maintenance' => false,
        'currency' => 'INR',
        'timezone' => 'UTC',
        'tax_basis_points' => 0,
    ];

    public static function current(): array
    {
        $stored = DB::table('platform_settings')->where('key', 'general')->value('value');
        return array_replace(self::DEFAULTS, array_intersect_key(TenantAccess::decode($stored), self::DEFAULTS));
    }
}
