<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        // Attribute historical payments to the sale's customer so statements
        // and account credit reflect every collection, not just new ones.
        DB::table('pos_sale_payments')
            ->whereNull('customer_id')
            ->whereNotNull('sale_id')
            ->update([
                'customer_id' => DB::raw(
                    '(SELECT customer_id FROM pos_sales WHERE pos_sales.id = pos_sale_payments.sale_id)'
                ),
            ]);
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // Backfilled values mirror the sales' customers; leave them in place.
    }
};
