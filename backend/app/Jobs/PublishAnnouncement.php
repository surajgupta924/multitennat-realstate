<?php

namespace App\Jobs;

use App\Services\TenantAccess;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\DB;

class PublishAnnouncement implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    public function __construct(public int $announcementId) {}

    public function handle(): void
    {
        $announcement = DB::table('platform_announcements')->find($this->announcementId);
        if (!$announcement || $announcement->sent_at !== null) {
            return;
        }
        DB::table('tenants')->whereNull('deleted_at')->where('active', true)
            ->when($announcement->tenant_id, fn ($query, $tenant) => $query->where('id', $tenant))
            ->when($announcement->tenant_ids !== null, fn ($query) => $query->whereIn('id', TenantAccess::decode($announcement->tenant_ids)))
            ->select('id')->chunkById(200, function ($tenants) {
                DB::table('tenant_announcements')->insertOrIgnore($tenants->map(fn ($tenant) => [
                    'tenant_id' => $tenant->id, 'announcement_id' => $this->announcementId,
                ])->all());
            });
        DB::table('platform_announcements')->where('id', $this->announcementId)->whereNull('sent_at')->update(['sent_at' => now()]);
    }
}
