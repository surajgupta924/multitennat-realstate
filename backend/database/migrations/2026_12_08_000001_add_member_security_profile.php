<?php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void {
        Schema::table('users', function (Blueprint $table) {
            $table->string('employee_code', 40)->nullable()->index();
            $table->string('designation', 120)->nullable();
            $table->string('emergency_contact', 30)->nullable();
            $table->text('address')->nullable();
            $table->string('identity_type', 60)->nullable();
            $table->string('identity_last4', 4)->nullable();
        });
    }
    public function down(): void { Schema::table('users', fn (Blueprint $table) => $table->dropColumn(['employee_code','designation','emergency_contact','address','identity_type','identity_last4'])); }
};
