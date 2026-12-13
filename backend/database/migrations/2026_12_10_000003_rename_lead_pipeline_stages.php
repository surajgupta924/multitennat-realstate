<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        foreach (['Done Deal' => 'Completed', 'Won' => 'Completed', 'Deal final' => 'Completed'] as $old => $stage) {
            DB::table('estate_records')->where('kind', 'leads')->where('status', $old)->update(['status' => $stage]);
        }
    }

    public function down(): void
    {
        DB::table('estate_records')->where('kind', 'leads')->where('status', 'Completed')->update(['status' => 'Done Deal']);
        DB::table('estate_records')->where('kind', 'leads')->where('status', 'Follow-ups')->update(['status' => 'Warm']);
    }
};
