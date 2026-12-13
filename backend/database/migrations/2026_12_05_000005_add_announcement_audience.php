<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('platform_announcements', fn (Blueprint $table) => $table->json('tenant_ids')->nullable());
    }

    public function down(): void
    {
        Schema::table('platform_announcements', fn (Blueprint $table) => $table->dropColumn('tenant_ids'));
    }
};
