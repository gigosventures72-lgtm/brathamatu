<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('products', 'pos_options')) {
            Schema::table('products', function (Blueprint $table): void {
                $table->json('pos_options')->nullable();
            });
        }

        if (! Schema::hasColumn('pos_sale_items', 'options')) {
            Schema::table('pos_sale_items', function (Blueprint $table): void {
                $table->json('options')->nullable();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('pos_sale_items', 'options')) {
            Schema::table('pos_sale_items', function (Blueprint $table): void {
                $table->dropColumn('options');
            });
        }

        if (Schema::hasColumn('products', 'pos_options')) {
            Schema::table('products', function (Blueprint $table): void {
                $table->dropColumn('pos_options');
            });
        }
    }
};
