<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pos_sale_payments', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('sale_id')->constrained('pos_sales')->cascadeOnDelete();
            $table->string('method', 20);
            $table->decimal('amount', 14, 2);
            $table->string('reference', 100)->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'sale_id']);
            $table->index(['sale_id', 'method']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pos_sale_payments');
    }
};
