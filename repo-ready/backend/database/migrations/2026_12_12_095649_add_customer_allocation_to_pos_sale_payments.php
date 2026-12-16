<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('pos_sale_payments', function (Blueprint $table) {
            $table->foreignId('sale_id')->nullable()->change();
            $table->foreignId('customer_id')->nullable()->after('sale_id')
                ->constrained('pos_customers')->nullOnDelete();
            $table->index(['tenant_id', 'customer_id']);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('pos_sale_payments', function (Blueprint $table) {
            $table->dropIndex(['tenant_id', 'customer_id']);
            $table->dropConstrainedForeignId('customer_id');
            $table->foreignId('sale_id')->nullable(false)->change();
        });
    }
};
