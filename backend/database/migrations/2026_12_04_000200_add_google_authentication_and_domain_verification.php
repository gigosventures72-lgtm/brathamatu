<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table): void {
            $table->string('google_id', 64)->nullable()->unique()->after('email');
            $table->string('avatar_url', 2048)->nullable()->after('google_id');
        });

        Schema::table('tenant_domains', function (Blueprint $table): void {
            $table->string('verification_token', 128)->nullable()->after('custom_domain');
            $table->string('verification_status', 32)->default('unverified')->after('verification_token');
            $table->timestamp('verified_at')->nullable()->after('verification_status');
            $table->timestamp('last_domain_checked_at')->nullable()->after('verified_at');
            $table->index(['tenant_id', 'verification_status'], 'tenant_domains_tenant_verification_index');
        });
    }

    public function down(): void
    {
        Schema::table('tenant_domains', function (Blueprint $table): void {
            $table->dropIndex('tenant_domains_tenant_verification_index');
            $table->dropColumn(['verification_token', 'verification_status', 'verified_at', 'last_domain_checked_at']);
        });

        Schema::table('users', function (Blueprint $table): void {
            $table->dropUnique(['google_id']);
            $table->dropColumn(['google_id', 'avatar_url']);
        });
    }
};
