<?php

return [
    'operator_ip_ranges' => array_values(array_filter(array_map('trim', explode(',', (string) env('PLATFORM_OPERATOR_IP_RANGES', ''))))),
    'require_operator_totp' => (bool) env('PLATFORM_REQUIRE_OPERATOR_TOTP', env('APP_ENV') === 'production'),
];
