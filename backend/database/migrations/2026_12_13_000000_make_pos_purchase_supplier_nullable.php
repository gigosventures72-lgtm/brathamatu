<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_purchases', function (Blueprint $table): void {
            $table->foreignId('supplier_id')->nullable()->change();
        });

        if (Schema::getConnection()->getDriverName() !== 'sqlite') {
            Schema::table('pos_purchases', function (Blueprint $table): void {
                $table->dropForeign(['supplier_id']);
                $table->foreign('supplier_id')->references('id')->on('pos_suppliers')->nullOnDelete();
            });
        }
    }

    public function down(): void
    {
        if (Schema::getConnection()->getDriverName() !== 'sqlite') {
            Schema::table('pos_purchases', function (Blueprint $table): void {
                $table->dropForeign(['supplier_id']);
                $table->foreign('supplier_id')->references('id')->on('pos_suppliers')->cascadeOnDelete();
            });
        }

        Schema::table('pos_purchases', function (Blueprint $table): void {
            $table->foreignId('supplier_id')->nullable(false)->change();
        });
    }
};
