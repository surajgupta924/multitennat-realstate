<?php

namespace App\Services;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class PlatformAudit
{
    public static function write(Request $request, string $event, ?int $actorId = null, ?int $tenantId = null, ?int $subjectId = null, array $details = []): void
    {
        DB::table('platform_audit')->insert([
            'event' => $event,
            'actor_id' => $actorId,
            'tenant_id' => $tenantId,
            'subject_id' => $subjectId,
            'ip_address' => $request->ip(),
            'details' => $details ? json_encode($details, JSON_THROW_ON_ERROR) : null,
            'created_at' => now(),
        ]);
    }
}
