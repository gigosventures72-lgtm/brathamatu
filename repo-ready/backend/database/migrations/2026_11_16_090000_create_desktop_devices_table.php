<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('desktop_devices', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->uuid('installation_id');
            $table->foreignId('tenant_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('platform', 16);
            $table->string('architecture', 16);
            $table->string('app_version', 64);
            $table->timestamp('last_seen_at')->nullable();
            $table->timestamp('last_sync_at')->nullable();
            $table->unsignedInteger('update_failure_count')->default(0);
            $table->string('last_update_failure_code', 40)->nullable();
            $table->timestamp('last_update_failed_at')->nullable();
            $table->boolean('reauth_required')->default(false);
            $table->timestamp('revoked_at')->nullable();
            $table->foreignId('revoked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['tenant_id', 'user_id']);
            $table->index(['platform', 'app_version']);
            $table->index(['revoked_at', 'last_seen_at']);
            $table->unique(['installation_id', 'user_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('desktop_devices');
    }
};
