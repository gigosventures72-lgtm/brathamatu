<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->decimal('credit_limit', 14, 2)->nullable()->after('loyalty_id');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->string('channel', 60)->nullable()->after('source');
        });

        Schema::table('pos_sale_payments', function (Blueprint $table): void {
            $table->foreignId('shift_id')->nullable()->after('sale_id')
                ->constrained('pos_shifts')->nullOnDelete();
            $table->foreignId('user_id')->nullable()->after('shift_id')
                ->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('pos_sale_payments', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('user_id');
            $table->dropConstrainedForeignId('shift_id');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropColumn('channel');
        });

        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropColumn('credit_limit');
        });
    }
};
