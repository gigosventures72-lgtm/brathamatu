<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_sales', function (Blueprint $table): void {
            // Sales lists filter tenant + status and order by created_at;
            // without this composite MySQL filesorts the tenant's whole
            // history on every page load.
            if (! Schema::hasIndex('pos_sales', 'pos_sales_tenant_status_created_index')) {
                $table->index(['tenant_id', 'status', 'created_at'], 'pos_sales_tenant_status_created_index');
            }

            // Dashboard/report aggregates filter tenant + date range with
            // no status predicate.
            if (! Schema::hasIndex('pos_sales', 'pos_sales_tenant_created_index')) {
                $table->index(['tenant_id', 'created_at'], 'pos_sales_tenant_created_index');
            }
        });
    }

    public function down(): void
    {
        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropIndex('pos_sales_tenant_status_created_index');
            $table->dropIndex('pos_sales_tenant_created_index');
        });
    }
};
