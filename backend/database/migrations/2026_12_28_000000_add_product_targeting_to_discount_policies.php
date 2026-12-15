<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('discount_policies')) {
            Schema::table('discount_policies', function (Blueprint $table): void {
                if (! Schema::hasColumn('discount_policies', 'product_id')) {
                    $table->foreignId('product_id')->nullable()->after('product_category_id')->constrained('products')->nullOnDelete();
                }
                if (! Schema::hasColumn('discount_policies', 'starts_at')) {
                    $table->timestamp('starts_at')->nullable()->after('priority');
                }
                if (! Schema::hasColumn('discount_policies', 'ends_at')) {
                    $table->timestamp('ends_at')->nullable()->after('starts_at');
                }
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('discount_policies')) {
            Schema::table('discount_policies', function (Blueprint $table): void {
                if (Schema::hasColumn('discount_policies', 'product_id')) {
                    $table->dropConstrainedForeignId('product_id');
                }
                $table->dropColumn(['starts_at', 'ends_at']);
            });
        }
    }
};
