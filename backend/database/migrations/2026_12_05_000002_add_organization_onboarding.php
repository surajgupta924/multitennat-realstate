<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('organization_code', 20)->nullable()->unique();
            $table->string('business_type', 40)->nullable();
            $table->string('mobile', 16)->nullable();
            $table->string('favicon_url', 500)->nullable();
            $table->char('primary_color', 7)->nullable();
            $table->char('secondary_color', 7)->nullable();
            $table->json('limit_overrides')->nullable();
            $table->longText('onboarding_details')->nullable();
        });
        Schema::table('users', function (Blueprint $table) {
            $table->string('mobile', 16)->nullable();
            $table->unique(['tenant_id', 'mobile']);
        });
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->unsignedSmallInteger('grace_override')->nullable();
        });
        Schema::create('organization_onboarding', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('operator_id')->constrained('users');
            $table->foreignId('tenant_id')->nullable()->constrained();
            $table->longText('draft')->nullable();
            $table->timestamps();
            $table->index(['operator_id', 'tenant_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('organization_onboarding');
        Schema::table('saas_subscriptions', fn (Blueprint $table) => $table->dropColumn('grace_override'));
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['tenant_id', 'mobile']);
            $table->dropColumn('mobile');
        });
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropUnique(['organization_code']);
            $table->dropColumn(['organization_code', 'business_type', 'mobile', 'favicon_url', 'primary_color', 'secondary_color', 'limit_overrides', 'onboarding_details']);
        });
    }
};
