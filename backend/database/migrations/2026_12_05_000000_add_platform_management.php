<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('slug', 100)->nullable()->unique();
            $table->string('status', 16)->nullable()->index();
            $table->string('logo_url', 500)->nullable();
            $table->text('business_details')->nullable();
            $table->timestamp('verified_at')->nullable();
            $table->json('feature_overrides')->nullable();
            $table->softDeletes();
        });
        Schema::table('users', function (Blueprint $table) {
            $table->json('module_permissions')->nullable();
            $table->json('platform_permissions')->nullable();
            $table->text('operator_totp')->nullable();
            $table->unsignedBigInteger('operator_totp_counter')->nullable();
        });
        Schema::table('access_tokens', function (Blueprint $table) {
            $table->uuid('session_id')->nullable()->unique();
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('created_at')->nullable();
        });
        DB::table('tenants')->orderBy('id')->chunkById(200, function ($tenants) {
            foreach ($tenants as $tenant) {
                DB::table('tenants')->where('id', $tenant->id)->update([
                    'slug' => 'tenant-'.$tenant->id,
                    'status' => $tenant->active ? 'active' : 'inactive',
                ]);
            }
        });

        Schema::create('saas_plans', function (Blueprint $table) {
            $table->id();
            $table->string('name', 120)->unique();
            $table->unsignedTinyInteger('interval_months');
            $table->unsignedBigInteger('price_minor');
            $table->char('currency', 3);
            $table->unsignedSmallInteger('trial_days')->default(0);
            $table->unsignedSmallInteger('grace_days')->default(0);
            $table->boolean('active')->default(true);
            $table->json('features');
            $table->json('limits');
            $table->timestamps();
        });
        Schema::create('saas_subscriptions', function (Blueprint $table) {
            $table->foreignId('tenant_id')->primary()->constrained();
            $table->foreignId('plan_id')->constrained('saas_plans');
            $table->string('status', 16);
            $table->timestamp('starts_at');
            $table->timestamp('ends_at');
            $table->timestamps();
            $table->index(['status', 'ends_at']);
        });
        Schema::create('platform_audit', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->nullable()->constrained();
            $table->unsignedBigInteger('actor_id')->nullable();
            $table->unsignedBigInteger('subject_id')->nullable();
            $table->string('event', 60);
            $table->string('ip_address', 45)->nullable();
            $table->json('details')->nullable();
            $table->timestamp('created_at')->index();
            $table->index(['tenant_id', 'id']);
            $table->index(['subject_id', 'event']);
        });
        Schema::create('saas_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->string('reference', 120)->unique();
            $table->string('description', 255);
            $table->unsignedBigInteger('subtotal_minor');
            $table->unsignedSmallInteger('tax_basis_points');
            $table->unsignedBigInteger('total_minor');
            $table->char('currency', 3);
            $table->string('status', 16);
            $table->timestamp('paid_at')->nullable();
            $table->timestamps();
            $table->index(['status', 'paid_at']);
        });
        Schema::create('tenant_integrations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->string('provider', 32);
            $table->text('encrypted_credentials');
            $table->timestamps();
            $table->unique(['tenant_id', 'provider']);
        });
        Schema::create('support_tickets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->foreignId('opened_by')->constrained('users');
            $table->foreignId('assigned_to')->nullable()->constrained('users');
            $table->string('title', 180);
            $table->string('status', 20);
            $table->string('priority', 16);
            $table->timestamp('due_at');
            $table->timestamp('resolved_at')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'status', 'id']);
        });
        Schema::create('support_messages', function (Blueprint $table) {
            $table->id();
            $table->foreignId('ticket_id')->constrained('support_tickets');
            $table->foreignId('author_id')->constrained('users');
            $table->text('body');
            $table->boolean('internal')->default(false);
            $table->timestamp('created_at');
        });
    }

    public function down(): void
    {
        foreach (['support_messages', 'support_tickets', 'tenant_integrations', 'saas_payments', 'platform_audit', 'saas_subscriptions', 'saas_plans'] as $table) {
            Schema::dropIfExists($table);
        }
        Schema::table('access_tokens', function (Blueprint $table) {
            $table->dropUnique(['session_id']);
            $table->dropColumn(['session_id', 'ip_address', 'created_at']);
        });
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn(['module_permissions', 'platform_permissions', 'operator_totp', 'operator_totp_counter']));
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropUnique(['slug']);
            $table->dropIndex(['status']);
            $table->dropColumn(['slug', 'status', 'logo_url', 'business_details', 'verified_at', 'feature_overrides', 'deleted_at']);
        });
    }
};
