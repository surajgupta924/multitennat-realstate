<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organization_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('tenant_id')->constrained();
            $table->string('kind', 16);
            $table->string('mime', 32);
            $table->unsignedInteger('size');
            $table->longText('encrypted_file');
            $table->timestamp('created_at');
            $table->unique(['tenant_id', 'kind']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('organization_documents');
    }
};
