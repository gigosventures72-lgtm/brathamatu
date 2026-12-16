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
        Schema::table('tenant_memberships', function (Blueprint $table) {
            $table->foreignId('active_branch_id')
                ->nullable()
                ->after('status')
                ->constrained('branches')
                ->nullOnDelete();
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('tenant_memberships', function (Blueprint $table) {
            $table->dropConstrainedForeignId('active_branch_id');
        });
    }
};
