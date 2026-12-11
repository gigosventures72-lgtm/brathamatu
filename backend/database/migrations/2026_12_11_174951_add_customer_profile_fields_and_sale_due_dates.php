<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->string('address', 500)->nullable()->after('email');
        });

        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->date('credit_due_date')->nullable()->after('channel');
        });
    }

    public function down(): void
    {
        Schema::table('pos_sales', function (Blueprint $table): void {
            $table->dropColumn('credit_due_date');
        });

        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropColumn('address');
        });
    }
};
