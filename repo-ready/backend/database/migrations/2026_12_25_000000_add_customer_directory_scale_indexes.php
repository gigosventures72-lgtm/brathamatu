<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            // The directory defaults to newest-first and offers a "recent"
            // filter; without this composite MySQL filesorts the tenant's
            // whole customer base on every page load.
            if (! Schema::hasIndex('pos_customers', 'pos_customers_tenant_created_index')) {
                $table->index(['tenant_id', 'created_at'], 'pos_customers_tenant_created_index');
            }

            // Name is the secondary sort; keeps ordering index-backed as the
            // directory grows into the tens of thousands per tenant.
            if (! Schema::hasIndex('pos_customers', 'pos_customers_tenant_name_index')) {
                $table->index(['tenant_id', 'name'], 'pos_customers_tenant_name_index');
            }
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            // Credit balances are computed per directory page via
            // customer_id IN (...) — without this index every page load
            // scans the tenant's entire sales history.
            if (! Schema::hasIndex('pos_sales', 'pos_sales_tenant_customer_index')) {
                $table->index(['tenant_id', 'customer_id'], 'pos_sales_tenant_customer_index');
            }
        });
    }

    public function down(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropIndex('pos_customers_tenant_created_index');
            $table->dropIndex('pos_customers_tenant_name_index');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropIndex('pos_sales_tenant_customer_index');
        });
    }
};
