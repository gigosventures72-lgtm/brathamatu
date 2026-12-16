<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_purchases', function (Blueprint $table): void {
            $table->foreignId('user_id')->nullable()->change();
            $table->string('source', 20)->default('pos')->after('status');
            $table->string('external_reference', 120)->nullable()->after('reference');
            $table->index(['tenant_id', 'external_reference'], 'pos_purchases_tenant_external_ref_index');
        });

        Schema::table('pos_purchase_items', function (Blueprint $table): void {
            $table->foreignId('variant_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('pos_purchase_items', function (Blueprint $table): void {
            $table->foreignId('variant_id')->nullable(false)->change();
        });

        Schema::table('pos_purchases', function (Blueprint $table): void {
            $table->dropIndex('pos_purchases_tenant_external_ref_index');
            $table->dropColumn(['source', 'external_reference']);
            $table->foreignId('user_id')->nullable(false)->change();
        });
    }
};
