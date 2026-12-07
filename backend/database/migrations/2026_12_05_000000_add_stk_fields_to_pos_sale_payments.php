<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_sale_payments', function (Blueprint $table): void {
            $table->string('provider', 40)->nullable()->after('method');
            $table->string('provider_reference', 80)->nullable()->after('reference');
            $table->string('status', 20)->default('recorded')->after('provider_reference');
            $table->string('phone', 30)->nullable()->after('status');
            $table->index('provider_reference');
        });
    }

    public function down(): void
    {
        Schema::table('pos_sale_payments', function (Blueprint $table): void {
            $table->dropIndex(['provider_reference']);
            $table->dropColumn(['provider', 'provider_reference', 'status', 'phone']);
        });
    }
};
