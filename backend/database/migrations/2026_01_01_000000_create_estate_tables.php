<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::create('tenants', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('email');
            $table->boolean('active')->default(true);
            $table->timestamps();
        });
        Schema::table('users', function (Blueprint $table) {
            $table->foreignId('tenant_id')->nullable()->constrained();
            $table->string('role')->default('employee');
            $table->boolean('active')->default(true);
        });
        Schema::create('access_tokens', function (Blueprint $table) {
            $table->string('digest', 64)->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->timestamp('expires_at');
        });
        Schema::create('estate_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->foreignId('assignee_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('kind', 24);
            $table->string('name');
            $table->string('status');
            $table->string('detail')->nullable();
            $table->decimal('amount', 14, 2)->nullable();
            $table->date('due_on')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'kind', 'assignee_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('estate_records');
        Schema::dropIfExists('access_tokens');
        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('tenant_id');
            $table->dropColumn(['role', 'active']);
        });
        Schema::dropIfExists('tenants');
    }
};
