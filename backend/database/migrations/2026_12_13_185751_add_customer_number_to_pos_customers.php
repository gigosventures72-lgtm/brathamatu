<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->string('customer_number', 32)->nullable()->after('uuid');
            $table->unique(['tenant_id', 'customer_number']);
        });

        // Backfill existing customers with the same C-XXXXXX format the
        // application assigns to new records (derived from the row id, which
        // is globally unique, so per-tenant uniqueness holds automatically).
        DB::table('pos_customers')
            ->whereNull('customer_number')
            ->orderBy('id')
            ->chunkById(500, function ($customers): void {
                foreach ($customers as $customer) {
                    DB::table('pos_customers')
                        ->where('id', $customer->id)
                        ->update(['customer_number' => $this->formatNumber($customer->id)]);
                }
            });

        // Column stays nullable: the application assigns the number right
        // after insert (it derives from the row id), and MySQL/SQLite unique
        // indexes permit multiple NULLs so legacy rows are unaffected.
    }

    public function down(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropUnique(['tenant_id', 'customer_number']);
            $table->dropColumn('customer_number');
        });
    }

    private function formatNumber(int $id): string
    {
        return 'C-'.str_pad((string) $id, 6, '0', STR_PAD_LEFT);
    }
};
