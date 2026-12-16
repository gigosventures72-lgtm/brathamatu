<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pwa_installations', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->string('installation_id', 100)->unique();
            $table->string('user_agent', 500)->nullable();
            $table->string('platform', 50)->nullable();
            $table->string('tenant_slug', 100)->nullable();
            $table->uuid('tenant_uuid')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_uuid', 'platform']);
            $table->index('last_seen_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pwa_installations');
    }
};
