<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->unsignedBigInteger('last_lead_assignee_id')->nullable();
        });
        Schema::table('estate_records', function (Blueprint $table) {
            $table->string('customer_mobile', 16)->nullable();
            $table->string('property_requirement', 500)->nullable();
            $table->string('preferred_location')->nullable();
            $table->string('property_type')->nullable();
            $table->string('lead_source', 40)->nullable();
            $table->unique(['tenant_id', 'kind', 'customer_mobile'], 'estate_customer_unique');
        });
        Schema::create('lead_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->foreignId('lead_id')->constrained('estate_records')->cascadeOnDelete();
            $table->unsignedBigInteger('actor_id')->nullable();
            $table->string('actor_name')->nullable();
            $table->string('type', 30);
            $table->text('body')->nullable();
            $table->json('metadata')->nullable();
            $table->string('message_id', 255)->nullable();
            $table->uuid('send_key')->nullable();
            $table->timestamp('occurred_at');
            $table->unique(['tenant_id', 'message_id']);
            $table->unique(['tenant_id', 'send_key']);
            $table->index(['lead_id', 'occurred_at', 'id']);
            $table->index(['tenant_id', 'occurred_at', 'id']);
        });
        foreach (['New' => 'Cool', 'Contacted' => 'Warm', 'Qualified' => 'Warm', 'Visit' => 'Hot', 'Won' => 'Done Deal', 'Deal final' => 'Done Deal'] as $old => $stage) {
            DB::table('estate_records')->where('kind', 'leads')->where('status', $old)->update(['status' => $stage]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('lead_events');
        Schema::table('estate_records', function (Blueprint $table) {
            $table->dropUnique('estate_customer_unique');
            $table->dropColumn(['customer_mobile', 'property_requirement', 'preferred_location', 'property_type', 'lead_source']);
        });
        Schema::table('tenants', fn (Blueprint $table) => $table->dropColumn('last_lead_assignee_id'));
    }
};
