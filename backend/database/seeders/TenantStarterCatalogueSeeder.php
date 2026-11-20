<?php

namespace Database\Seeders;

use App\Models\Branch;
use App\Models\InventoryBalance;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Services\Catalogue\UnitService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TenantStarterCatalogueSeeder extends Seeder
{
    public function run(): void
    {
        $units = app(UnitService::class);

        Tenant::withoutGlobalScope('tenant')
            ->where('status', 'active')
            ->orderBy('id')
            ->each(function (Tenant $tenant) use ($units): void {
                DB::transaction(function () use ($tenant, $units): void {
                    $products = $this->templateFor($tenant);
                    $branch = Branch::withoutGlobalScope('tenant')
                        ->where('tenant_id', $tenant->id)
                        ->where('is_default', true)
                        ->first()
                        ?? Branch::withoutGlobalScope('tenant')
                            ->where('tenant_id', $tenant->id)
                            ->orderBy('id')
                            ->first();

                    $location = StockLocation::withoutGlobalScope('tenant')->firstOrCreate(
                        ['tenant_id' => $tenant->id, 'name' => 'Shop floor'],
                        [
                            'branch_id' => $branch?->id,
                            'type' => 'floor',
                            'status' => 'active',
                        ],
                    );

                    $seedPrefix = str_pad((string) $tenant->id, 3, '0', STR_PAD_LEFT);

                    foreach ($products as $index => $item) {
                        [$categoryName, $name, $unitCode, $cost, $price] = $item;

                        $category = ProductCategory::withoutGlobalScope('tenant')->firstOrCreate(
                            ['tenant_id' => $tenant->id, 'name' => $categoryName],
                            ['status' => 'active'],
                        );

                        $product = Product::withoutGlobalScope('tenant')->firstOrCreate(
                            ['tenant_id' => $tenant->id, 'name' => $name],
                            [
                                'category_id' => $category->id,
                                'status' => 'active',
                                'tracking_mode' => 'quantity',
                                'cost_price' => $cost,
                                'source_system' => 'starter_seed',
                                'created_by' => $tenant->created_by,
                            ],
                        );

                        $unit = $units->ensure($tenant->id, $unitCode);
                        $sku = 'BM-'.Str::upper(Str::slug($tenant->name, '')) . '-'.$seedPrefix.'-'.str_pad((string) ($index + 1), 3, '0', STR_PAD_LEFT);
                        $sku = substr($sku, 0, 100);

                        $variant = ProductVariant::withoutGlobalScope('tenant')->firstOrCreate(
                            ['tenant_id' => $tenant->id, 'sku' => $sku],
                            [
                                'product_id' => $product->id,
                                'name' => null,
                                'base_unit_id' => $unit->id,
                                'attributes' => ['retail_price' => $price],
                                'status' => 'active',
                            ],
                        );

                        if ($variant->wasRecentlyCreated) {
                            $barcode = (string) (9000000000000 + ($tenant->id * 100) + ($index + 1));
                            ProductBarcode::withoutGlobalScope('tenant')->firstOrCreate(
                                ['tenant_id' => $tenant->id, 'barcode' => $barcode],
                                [
                                    'variant_id' => $variant->id,
                                    'type' => 'ean13',
                                    'is_primary' => true,
                                ],
                            );

                            InventoryBalance::withoutGlobalScope('tenant')->firstOrCreate(
                                [
                                    'tenant_id' => $tenant->id,
                                    'stock_location_id' => $location->id,
                                    'variant_id' => $variant->id,
                                    'batch_key' => '',
                                ],
                                [
                                    'branch_id' => $location->branch_id,
                                    'quantity' => 25,
                                    'reserved_quantity' => 0,
                                    'last_movement_at' => now(),
                                ],
                            );
                        }
                    }

                    if ($tenant->operating_mode === 'brathamatu_pos') {
                        PosTerminal::withoutGlobalScope('tenant')->firstOrCreate(
                            ['tenant_id' => $tenant->id, 'name' => 'Main Till'],
                            [
                                'branch_id' => $branch?->id,
                                'device_id' => 'BM-'.str_pad((string) $tenant->id, 4, '0', STR_PAD_LEFT).'-POS-01',
                                'status' => 'active',
                            ],
                        );
                    }

                    $this->command?->line("Seeded starter catalogue: {$tenant->name}");
                });
            });
    }

    private function templateFor(Tenant $tenant): array
    {
        $industry = Str::lower(($tenant->industry ?? '').' '.$tenant->name);

        if (str_contains($industry, 'restaurant') || str_contains($industry, 'hotel') || str_contains($industry, 'cafe') || str_contains($industry, 'catering') || str_contains($industry, 'hospitality')) {
            return [
                ['Meals', 'Chicken Plate', 'piece', 180, 350],
                ['Meals', 'Beef Plate', 'piece', 220, 400],
                ['Meals', 'Ugali Portion', 'piece', 25, 50],
                ['Drinks', 'Soda 300ml', 'piece', 45, 70],
                ['Drinks', 'Mineral Water 500ml', 'piece', 30, 50],
                ['Sides', 'Rice Portion', 'piece', 60, 100],
            ];
        }

        if (str_contains($industry, 'pharm') || str_contains($industry, 'chemist') || str_contains($industry, 'health')) {
            return [
                ['Pharmacy', 'Paracetamol Tablets', 'pack', 80, 120],
                ['Pharmacy', 'Cough Syrup', 'bottle', 180, 250],
                ['First Aid', 'Antiseptic 100ml', 'bottle', 110, 160],
                ['Personal Care', 'Hand Sanitizer 250ml', 'bottle', 160, 220],
                ['Pharmacy', 'Oral Rehydration Salts', 'sachet', 25, 40],
                ['Personal Care', 'Face Mask Pack', 'pack', 150, 220],
            ];
        }

        if (str_contains($industry, 'hardware') || str_contains($industry, 'construction') || str_contains($industry, 'building')) {
            return [
                ['Hardware', 'Cement 50kg', 'piece', 650, 850],
                ['Hardware', 'Paint 4L', 'piece', 850, 1250],
                ['Hardware', 'Steel Nails 1kg', 'kg', 180, 250],
                ['Hardware', 'PVC Pipe 4m', 'piece', 450, 650],
                ['Tools', 'Claw Hammer', 'piece', 650, 900],
                ['Tools', 'Tape Measure 5m', 'piece', 400, 550],
            ];
        }

        if (str_contains($industry, 'book') || str_contains($industry, 'stationery') || str_contains($industry, 'printing')) {
            return [
                ['Stationery', 'A4 Exercise Book', 'piece', 65, 100],
                ['Stationery', 'Ballpoint Pen', 'piece', 15, 30],
                ['Paper', 'A4 Printing Paper Ream', 'ream', 650, 850],
                ['Office', 'Stapler', 'piece', 220, 350],
                ['Office', 'Desk Diary', 'piece', 300, 450],
                ['Books', 'Fiction Novel', 'piece', 500, 750],
            ];
        }

        if (str_contains($industry, 'cosmetic') || str_contains($industry, 'beauty') || str_contains($industry, 'skin') || str_contains($industry, 'salon') || str_contains($industry, 'makeup')) {
            return [
                ['Skincare', 'Facial Cleanser', 'bottle', 450, 700],
                ['Skincare', 'Body Lotion', 'bottle', 380, 600],
                ['Beauty', 'Lipstick', 'piece', 250, 450],
                ['Hair Care', 'Shampoo 400ml', 'bottle', 350, 550],
                ['Hair Care', 'Hair Oil', 'bottle', 300, 500],
                ['Cosmetics', 'Makeup Kit', 'piece', 900, 1400],
            ];
        }

        if (str_contains($industry, 'retail') || str_contains($industry, 'supermarket') || str_contains($industry, 'grocery') || str_contains($industry, 'fmcg')) {
            return [
                ['Groceries', 'Sugar 1kg', 'piece', 118, 140],
                ['Groceries', 'Maize Flour 2kg', 'piece', 145, 175],
                ['Groceries', 'Cooking Oil 1L', 'litre', 265, 320],
                ['Groceries', 'Rice 5kg', 'piece', 640, 780],
                ['Groceries', 'Milk 500ml', 'piece', 52, 65],
                ['Bakery', 'Bread 400g', 'piece', 55, 70],
                ['Household', 'Soap Bar 800g', 'piece', 180, 220],
                ['Groceries', 'Tea Leaves 250g', 'piece', 95, 120],
            ];
        }

        return [
            ['General', 'Starter Item 1', 'piece', 100, 150],
            ['General', 'Starter Item 2', 'piece', 200, 300],
            ['General', 'Starter Item 3', 'piece', 300, 450],
            ['General', 'Starter Item 4', 'piece', 400, 600],
            ['General', 'Starter Item 5', 'piece', 500, 750],
        ];
    }
}
