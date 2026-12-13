<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
return new class extends Migration {
    public function up(): void { Schema::table('users', fn (Blueprint $table) => $table->string('whatsapp_number', 16)->nullable()); }
    public function down(): void { Schema::table('users', fn (Blueprint $table) => $table->dropColumn('whatsapp_number')); }
};
