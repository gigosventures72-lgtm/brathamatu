<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->unsignedInteger('points_balance')->default(0)->after('reward_member');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->decimal('loyalty_discount_amount', 14, 2)->default(0)->after('discount_amount');
            $table->unsignedInteger('loyalty_points_redeemed')->default(0)->after('loyalty_discount_amount');
            $table->unsignedInteger('loyalty_points_earned')->default(0)->after('loyalty_points_redeemed');
        });

        Schema::create('pos_loyalty_entries', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('customer_id')->constrained('pos_customers')->cascadeOnDelete();
            $table->foreignId('sale_id')->nullable()->constrained('pos_sales')->nullOnDelete();
            $table->string('type', 20);
            $table->integer('points');
            $table->unsignedInteger('balance_after');
            $table->string('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['tenant_id', 'customer_id', 'created_at']);
            $table->index(['sale_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pos_loyalty_entries');

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropColumn(['loyalty_discount_amount', 'loyalty_points_redeemed', 'loyalty_points_earned']);
        });

        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropColumn('points_balance');
        });
    }
};
