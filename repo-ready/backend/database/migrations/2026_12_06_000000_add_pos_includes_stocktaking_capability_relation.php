<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $posSalesId = DB::table('business_capabilities')->where('slug', 'pos.sales')->value('id');
        $stocktakingId = DB::table('business_capabilities')->where('slug', 'stocktaking.core')->value('id');

        if ($posSalesId === null || $stocktakingId === null) {
            return;
        }

        DB::table('capability_relations')->insertOrIgnore([
            'capability_id' => $posSalesId,
            'related_capability_id' => $stocktakingId,
            'relationship' => 'includes',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function down(): void
    {
        $posSalesId = DB::table('business_capabilities')->where('slug', 'pos.sales')->value('id');
        $stocktakingId = DB::table('business_capabilities')->where('slug', 'stocktaking.core')->value('id');

        if ($posSalesId === null || $stocktakingId === null) {
            return;
        }

        DB::table('capability_relations')
            ->where('capability_id', $posSalesId)
            ->where('related_capability_id', $stocktakingId)
            ->where('relationship', 'includes')
            ->delete();
    }
};
