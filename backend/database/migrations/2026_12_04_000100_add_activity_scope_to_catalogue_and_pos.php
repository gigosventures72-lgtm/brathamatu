<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('product_activities')) {
            Schema::create('product_activities', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained('products')->cascadeOnDelete();
                $table->foreignId('tenant_activity_id')->constrained('tenant_activities')->cascadeOnDelete();
                $table->boolean('is_available')->default(true);
                $table->decimal('price_override', 14, 2)->nullable();
                $table->json('pos_settings')->nullable();
                $table->unsignedInteger('sort_order')->default(0);
                $table->timestamps();
                $table->unique(['product_id', 'tenant_activity_id'], 'product_activities_product_activity_unique');
                $table->index(['tenant_id', 'tenant_activity_id'], 'product_activities_tenant_activity_index');
                $table->index(['tenant_id', 'product_id'], 'product_activities_tenant_product_index');
            });
        }

        if (! Schema::hasTable('product_variant_activity_prices')) {
            Schema::create('product_variant_activity_prices', function (Blueprint $table): void {
                $table->id();
                $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_variant_id')->constrained('product_variants')->cascadeOnDelete();
                $table->foreignId('tenant_activity_id')->constrained('tenant_activities')->cascadeOnDelete();
                $table->decimal('price', 14, 2);
                $table->timestamps();
                $table->unique(
                    ['product_variant_id', 'tenant_activity_id'],
                    'variant_activity_price_unique',
                );
                $table->index(['tenant_id', 'tenant_activity_id'], 'variant_activity_price_tenant_activity_index');
            });
        }

        $this->addActivityColumn('pos_sales');
        $this->addActivityColumn('pos_sale_items');
        $this->addActivityColumn('pos_sale_payments');
        $this->addActivityColumn('pos_returns');
        $this->addActivityColumn('pos_return_items');
        $this->addActivityColumn('pos_purchases');
        $this->addActivityColumn('pos_purchase_items');
        $this->addActivityColumn('pos_transfers');
        $this->addActivityColumn('inventory_movements');
        $this->addActivityColumn('inventory_movement_lines');

        if (Schema::hasTable('pos_sales') && ! Schema::hasColumn('pos_sales', 'activity_resolution')) {
            Schema::table('pos_sales', function (Blueprint $table): void {
                $table->string('activity_resolution', 40)->nullable()->after('activity_id');
                $table->timestamp('activity_resolved_at')->nullable()->after('activity_resolution');
            });
        }

        if (Schema::hasTable('pos_sales') && ! Schema::hasIndex('pos_sales', 'pos_sales_tenant_activity_created_index')) {
            Schema::table('pos_sales', function (Blueprint $table): void {
                $table->index(
                    ['tenant_id', 'activity_id', 'created_at'],
                    'pos_sales_tenant_activity_created_index',
                );
            });
        }

        $this->backfillStoreActivityLinks();
        $this->backfillSaleActivity();
    }

    public function down(): void
    {
        $this->dropActivityColumn('inventory_movement_lines');
        $this->dropActivityColumn('inventory_movements');
        $this->dropActivityColumn('pos_transfers');
        $this->dropActivityColumn('pos_purchase_items');
        $this->dropActivityColumn('pos_purchases');
        $this->dropActivityColumn('pos_return_items');
        $this->dropActivityColumn('pos_returns');
        $this->dropActivityColumn('pos_sale_payments');
        $this->dropActivityColumn('pos_sale_items');
        $this->dropActivityColumn('pos_sales');

        if (Schema::hasTable('pos_sales') && Schema::hasColumn('pos_sales', 'activity_resolution')) {
            Schema::table('pos_sales', function (Blueprint $table): void {
                $table->dropColumn(['activity_resolution', 'activity_resolved_at']);
            });
        }

        Schema::dropIfExists('product_variant_activity_prices');
        Schema::dropIfExists('product_activities');
    }

    private function addActivityColumn(string $tableName): void
    {
        if (! Schema::hasTable($tableName) || Schema::hasColumn($tableName, 'activity_id')) {
            return;
        }

        Schema::table($tableName, function (Blueprint $table): void {
            $table->foreignId('activity_id')
                ->nullable()
                ->constrained('tenant_activities')
                ->nullOnDelete();
        });
    }

    private function dropActivityColumn(string $tableName): void
    {
        if (! Schema::hasTable($tableName) || ! Schema::hasColumn($tableName, 'activity_id')) {
            return;
        }

        Schema::table($tableName, function (Blueprint $table): void {
            $table->dropConstrainedForeignId('activity_id');
        });
    }

    /**
     * Existing single-activity tenants have unambiguous catalogue scope, so link their products.
     * Multi-activity tenants are left untouched: an automatic link there would expose every
     * product to every activity, which the approved hybrid model forbids.
     */
    private function backfillStoreActivityLinks(): void
    {
        if (! Schema::hasTable('product_activities')) {
            return;
        }

        DB::table('tenants')->select('id')->orderBy('id')->chunkById(100, function ($tenants): void {
            foreach ($tenants as $tenant) {
                $activityIds = DB::table('tenant_activities')
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->pluck('id');

                if ($activityIds->count() !== 1) {
                    continue;
                }

                $activityId = (int) $activityIds->first();

                DB::table('products')
                    ->where('tenant_id', $tenant->id)
                    ->select('id')
                    ->orderBy('id')
                    ->chunkById(200, function ($products) use ($tenant, $activityId): void {
                        $now = now();
                        $rows = $products->map(fn ($product): array => [
                            'tenant_id' => $tenant->id,
                            'product_id' => $product->id,
                            'tenant_activity_id' => $activityId,
                            'is_available' => true,
                            'sort_order' => 0,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ])->all();

                        if ($rows !== []) {
                            DB::table('product_activities')->insertOrIgnore($rows);
                        }
                    });
            }
        });
    }

    /**
     * Historical sales are resolved only where the terminal assignment or a single tenant
     * activity makes the activity unambiguous. Everything else is flagged for reconciliation.
     */
    private function backfillSaleActivity(): void
    {
        if (! Schema::hasTable('pos_sales') || ! Schema::hasColumn('pos_sales', 'activity_id')) {
            return;
        }

        DB::table('pos_sales')
            ->whereNull('activity_id')
            ->select(['id', 'tenant_id', 'terminal_id', 'uuid'])
            ->orderBy('id')
            ->chunkById(200, function ($sales): void {
                foreach ($sales as $sale) {
                    [$activityId, $resolution] = $this->resolveHistoricalSaleActivity($sale);

                    DB::table('pos_sales')->where('id', $sale->id)->update([
                        'activity_id' => $activityId,
                        'activity_resolution' => $resolution,
                        'activity_resolved_at' => $activityId === null ? null : now(),
                    ]);

                    if ($activityId === null) {
                        continue;
                    }

                    foreach ([
                        'pos_sale_items' => 'sale_id',
                        'pos_sale_payments' => 'sale_id',
                        'pos_returns' => 'sale_id',
                    ] as $table => $column) {
                        if (Schema::hasTable($table) && Schema::hasColumn($table, 'activity_id')) {
                            DB::table($table)->where($column, $sale->id)->whereNull('activity_id')
                                ->update(['activity_id' => $activityId]);
                        }
                    }

                    if (Schema::hasTable('pos_return_items') && Schema::hasTable('pos_returns')
                        && Schema::hasColumn('pos_return_items', 'activity_id')) {
                        $returnIds = DB::table('pos_returns')->where('sale_id', $sale->id)->pluck('id');
                        if ($returnIds->isNotEmpty()) {
                            DB::table('pos_return_items')->whereIn('return_id', $returnIds)
                                ->whereNull('activity_id')->update(['activity_id' => $activityId]);
                        }
                    }

                    if (Schema::hasTable('inventory_movements')
                        && Schema::hasColumn('inventory_movements', 'activity_id')) {
                        DB::table('inventory_movements')
                            ->where('tenant_id', $sale->tenant_id)
                            ->where('source', 'brathamatu_pos')
                            ->where('external_id', $sale->uuid)
                            ->whereNull('activity_id')
                            ->update(['activity_id' => $activityId]);
                    }
                }
            });
    }

    /**
     * @return array{0: ?int, 1: string}
     */
    private function resolveHistoricalSaleActivity(object $sale): array
    {
        $assignedActivityIds = DB::table('tenant_activity_terminal_assignments')
            ->join('tenant_activities', 'tenant_activities.id', '=', 'tenant_activity_terminal_assignments.tenant_activity_id')
            ->where('tenant_activity_terminal_assignments.tenant_id', $sale->tenant_id)
            ->where('tenant_activity_terminal_assignments.pos_terminal_id', $sale->terminal_id)
            ->where('tenant_activity_terminal_assignments.status', 'active')
            ->where('tenant_activities.status', 'active')
            ->pluck('tenant_activity_terminal_assignments.tenant_activity_id');

        if ($assignedActivityIds->count() === 1) {
            return [(int) $assignedActivityIds->first(), 'backfill_terminal_assignment'];
        }

        $tenantActivityIds = DB::table('tenant_activities')
            ->where('tenant_id', $sale->tenant_id)
            ->where('status', 'active')
            ->pluck('id');

        if ($tenantActivityIds->count() === 1) {
            return [(int) $tenantActivityIds->first(), 'backfill_single_activity'];
        }

        return [null, 'unresolved'];
    }
};
