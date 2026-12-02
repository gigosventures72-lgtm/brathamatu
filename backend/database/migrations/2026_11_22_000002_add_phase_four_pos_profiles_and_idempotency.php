<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_terminals', function (Blueprint $table): void {
            $table->string('profile_key')->default('general')->after('device_id');
            $table->json('profile_settings')->nullable()->after('profile_key');
            $table->string('cart_mode')->default('retail')->after('profile_settings');
            $table->index(['tenant_id', 'profile_key']);
        });

        Schema::table('pos_shifts', function (Blueprint $table): void {
            $table->string('idempotency_key', 200)->nullable()->after('notes');
            $table->string('request_hash', 255)->nullable()->after('idempotency_key');
            $table->unique(['tenant_id', 'idempotency_key'], 'pos_shifts_tenant_idempotency');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->string('idempotency_key', 200)->nullable()->after('notes');
            $table->string('request_hash', 255)->nullable()->after('idempotency_key');
            $table->unique(['tenant_id', 'idempotency_key'], 'pos_sales_tenant_idempotency');
        });

        Schema::table('pos_returns', function (Blueprint $table): void {
            $table->string('idempotency_key', 200)->nullable()->after('reason');
            $table->string('request_hash', 255)->nullable()->after('idempotency_key');
            $table->unique(['tenant_id', 'idempotency_key'], 'pos_returns_tenant_idempotency');
        });
    }

    public function down(): void
    {
        Schema::table('pos_returns', function (Blueprint $table): void {
            $table->dropUnique('pos_returns_tenant_idempotency');
            $table->dropColumn(['idempotency_key', 'request_hash']);
        });
        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropUnique('pos_sales_tenant_idempotency');
            $table->dropColumn(['idempotency_key', 'request_hash']);
        });
        Schema::table('pos_shifts', function (Blueprint $table): void {
            $table->dropUnique('pos_shifts_tenant_idempotency');
            $table->dropColumn(['idempotency_key', 'request_hash']);
        });
        Schema::table('pos_terminals', function (Blueprint $table): void {
            $table->dropIndex(['tenant_id', 'profile_key']);
            $table->dropColumn(['profile_key', 'profile_settings', 'cart_mode']);
        });
    }
};
