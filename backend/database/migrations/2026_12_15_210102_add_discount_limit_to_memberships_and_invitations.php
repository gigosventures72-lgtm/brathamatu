<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenant_memberships', function (Blueprint $table): void {
            $table->decimal('discount_limit_percent', 5, 2)->nullable()->after('active_branch_id');
        });

        Schema::table('invitations', function (Blueprint $table): void {
            $table->decimal('discount_limit_percent', 5, 2)->nullable()->after('permissions');
        });
    }

    public function down(): void
    {
        Schema::table('tenant_memberships', function (Blueprint $table): void {
            $table->dropColumn('discount_limit_percent');
        });

        Schema::table('invitations', function (Blueprint $table): void {
            $table->dropColumn('discount_limit_percent');
        });
    }
};
