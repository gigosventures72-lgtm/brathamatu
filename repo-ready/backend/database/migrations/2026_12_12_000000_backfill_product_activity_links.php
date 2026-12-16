<?php

use App\Models\Tenant;
use App\Models\TenantActivity;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Products created before activity-scoped selling (or imported in bulk)
     * have no product_activities rows, which makes them invisible in the POS
     * once an activity context resolves. Link every unlinked product to the
     * tenant's primary active activity (or its only active activity) so
     * existing catalogues keep selling; tenants can widen availability per
     * product afterwards. Only products with zero existing links are touched.
     */
    public function up(): void
    {
        Tenant::query()->chunkById(100, function ($tenants): void {
            foreach ($tenants as $tenant) {
                $activity = TenantActivity::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->orderByDesc('is_primary')
                    ->orderBy('name')
                    ->first();

                if ($activity === null) {
                    continue;
                }

                DB::table('products')
                    ->where('tenant_id', $tenant->id)
                    ->whereNotExists(function ($query) use ($tenant): void {
                        $query->select(DB::raw(1))
                            ->from('product_activities')
                            ->whereColumn('product_activities.product_id', 'products.id')
                            ->where('product_activities.tenant_id', $tenant->id);
                    })
                    ->chunkById(500, function ($products) use ($tenant, $activity): void {
                        $now = now();
                        $rows = $products->map(fn ($product): array => [
                            'tenant_id' => $tenant->id,
                            'product_id' => $product->id,
                            'tenant_activity_id' => $activity->id,
                            'is_available' => true,
                            'price_override' => null,
                            'pos_settings' => null,
                            'sort_order' => 0,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ])->all();

                        foreach (array_chunk($rows, 200) as $chunk) {
                            DB::table('product_activities')->insert($chunk);
                        }
                    }, 'id');
            }
        });
    }

    public function down(): void
    {
        // Data backfill is not reversible: links created here are
        // indistinguishable from links created through the catalogue UI.
    }
};
