<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('pos_sale_items') && ! Schema::hasColumn('pos_sale_items', 'cost_price')) {
            Schema::table('pos_sale_items', function (Blueprint $table): void {
                $table->decimal('cost_price', 14, 2)->nullable()->after('unit_price');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('pos_sale_items') && Schema::hasColumn('pos_sale_items', 'cost_price')) {
            Schema::table('pos_sale_items', function (Blueprint $table): void {
                $table->dropColumn('cost_price');
            });
        }
    }
};
