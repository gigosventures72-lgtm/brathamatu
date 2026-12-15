<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('products')) {
            Schema::table('products', function (Blueprint $table): void {
                if (! Schema::hasColumn('products', 'discount_percent')) {
                    $table->decimal('discount_percent', 5, 2)->default(0)->after('cost_price');
                }
                if (! Schema::hasColumn('products', 'max_discount_percent')) {
                    $table->decimal('max_discount_percent', 5, 2)->nullable()->after('discount_percent');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('products')) {
            Schema::table('products', function (Blueprint $table): void {
                $table->dropColumn(['discount_percent', 'max_discount_percent']);
            });
        }
    }
};
