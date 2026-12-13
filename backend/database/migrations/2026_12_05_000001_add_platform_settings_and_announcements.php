<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('platform_settings', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->json('value');
            $table->timestamp('updated_at');
        });
        Schema::create('platform_announcements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->nullable()->constrained();
            $table->string('title', 180);
            $table->text('body');
            $table->timestamp('publish_at');
            $table->timestamp('sent_at')->nullable();
            $table->timestamps();
        });
        Schema::create('tenant_announcements', function (Blueprint $table) {
            $table->foreignId('tenant_id')->constrained();
            $table->foreignId('announcement_id')->constrained('platform_announcements')->cascadeOnDelete();
            $table->primary(['tenant_id', 'announcement_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tenant_announcements');
        Schema::dropIfExists('platform_announcements');
        Schema::dropIfExists('platform_settings');
    }
};
