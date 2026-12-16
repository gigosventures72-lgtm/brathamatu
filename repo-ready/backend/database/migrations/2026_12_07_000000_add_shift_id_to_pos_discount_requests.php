<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_discount_requests', function (Blueprint $table): void {
            $table->foreignId('shift_id')->nullable()->after('terminal_id')
                ->constrained('pos_shifts')->nullOnDelete();
            $table->index(['tenant_id', 'shift_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::table('pos_discount_requests', function (Blueprint $table): void {
            $table->dropIndex(['tenant_id', 'shift_id', 'status']);
            $table->dropConstrainedForeignId('shift_id');
        });
    }
};
