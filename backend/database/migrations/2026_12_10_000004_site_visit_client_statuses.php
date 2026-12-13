<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $map = ['Active' => 'Scheduled', 'Prospect' => 'Scheduled', 'Archived' => 'Visit completed'];
        foreach ($map as $old => $status) {
            DB::table('estate_records')->where('kind', 'clients')->where('status', $old)->update(['status' => $status]);
        }
    }

    public function down(): void
    {
        DB::table('estate_records')->where('kind', 'clients')->where('status', 'Scheduled')->update(['status' => 'Active']);
        DB::table('estate_records')->where('kind', 'clients')->where('status', 'Visit completed')->update(['status' => 'Archived']);
        DB::table('estate_records')->where('kind', 'clients')->where('status', 'Cancelled')->update(['status' => 'Prospect']);
    }
};
