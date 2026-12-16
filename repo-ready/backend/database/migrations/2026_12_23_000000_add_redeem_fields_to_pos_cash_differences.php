<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('pos_cash_differences', function (Blueprint $table) {
            $table->enum('status', ['pending', 'approved', 'rejected', 'redeemed'])
                ->default('pending')
                ->change();
            $table->string('resolution_method', 50)->nullable()->after('explanation');
            $table->text('resolution_note')->nullable()->after('resolution_method');
            $table->foreignId('redeemed_by')->nullable()->after('approved_at')->constrained('users')->nullOnDelete();
            $table->timestamp('redeemed_at')->nullable()->after('redeemed_by');
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('pos_cash_differences', function (Blueprint $table) {
            $table->enum('status', ['pending', 'approved', 'rejected'])
                ->default('pending')
                ->change();
            $table->dropConstrainedForeignId('redeemed_by');
            $table->dropColumn(['resolution_method', 'resolution_note', 'redeemed_at']);
        });
    }
};
