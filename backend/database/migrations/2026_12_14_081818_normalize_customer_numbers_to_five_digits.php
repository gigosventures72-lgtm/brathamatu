<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Customer numbers are displayed as five digits (C-00123). The value is
     * still derived from the globally unique row id, so it stays unique for
     * every customer across all tenants; ids beyond 99999 simply produce a
     * longer number rather than colliding.
     */
    public function up(): void
    {
        DB::table('pos_customers')
            ->orderBy('id')
            ->chunkById(500, function ($customers): void {
                foreach ($customers as $customer) {
                    DB::table('pos_customers')
                        ->where('id', $customer->id)
                        ->update(['customer_number' => $this->formatNumber($customer->id)]);
                }
            });
    }

    public function down(): void
    {
        // Numbers are display-only identifiers; reverting the padding is not
        // required for correctness, so this is intentionally a no-op.
    }

    private function formatNumber(int $id): string
    {
        return 'C-'.str_pad((string) $id, 5, '0', STR_PAD_LEFT);
    }
};
