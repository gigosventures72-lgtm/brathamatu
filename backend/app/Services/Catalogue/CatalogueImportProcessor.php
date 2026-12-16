<?php

namespace App\Services\Catalogue;

use App\Models\Catalogue;
use App\Models\CatalogueImport;
use App\Models\CatalogueImportRow;
use App\Models\CatalogueVersion;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\UnitConversion;
use App\Models\User;
use App\Services\Inventory\InventoryService;
use App\Support\Csv;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;

final class CatalogueImportProcessor
{
    public const CANONICAL_FIELDS = [
        'name' => 'Product name',
        'variant_name' => 'Variant / pack description',
        'sku' => 'SKU / item code',
        'barcode' => 'Barcode',
        'barcode_type' => 'Barcode type',
        'brand' => 'Brand',
        'category' => 'Category',
        'subcategory' => 'Subcategory',
        'description' => 'Description',
        'unit' => 'Base unit',
        'packaging_unit' => 'Packaging unit',
        'packaging_factor' => 'Units per package',
        'tracking_mode' => 'Tracking mode',
        'status' => 'Status',
        'supplier_ref' => 'Supplier reference',
        'cost_price' => 'Cost price',
        'discount_percent' => 'Product discount (%)',
        'discount_amount' => 'Product discount amount',
        'max_discount_percent' => 'Max discount limit (%)',
        'max_discount_amount' => 'Max discount limit amount',
        'selling_price' => 'Selling price',
        'second_price' => 'Second price',
        'quantity' => 'Opening stock quantity (base units)',
    ];

    private const ALIASES = [
        'name' => ['product name', 'product', 'item name', 'item', 'description name', 'name'],
        'variant_name' => ['variant', 'variant name', 'pack description', 'option'],
        'sku' => ['sku', 'item code', 'product code', 'code', 'sku code', 'item number'],
        'barcode' => ['barcode', 'bar code', 'ean', 'upc', 'barcode number'],
        'barcode_type' => ['barcode type', 'bar code type', 'ean type'],
        'brand' => ['brand', 'manufacturer'],
        'category' => ['category', 'category name', 'product category'],
        'subcategory' => ['subcategory', 'sub category', 'sub-category'],
        'description' => ['description', 'product description', 'long description'],
        'unit' => ['unit', 'uom', 'base unit', 'unit of measure'],
        'packaging_unit' => ['packaging unit', 'package unit', 'pack unit', 'outer unit'],
        'packaging_factor' => ['packaging factor', 'units per package', 'units per pack', 'pack size', 'conversion factor', 'carton size', 'case size', 'box size', 'units per carton', 'pieces per carton'],
        'tracking_mode' => ['tracking mode', 'tracking', 'inventory tracking'],
        'status' => ['status', 'product status'],
        'supplier_ref' => ['supplier reference', 'supplier ref', 'supplier'],
        'cost_price' => ['cost price', 'cost', 'buying price', 'unit cost', 'purchase price'],
        'discount_percent' => ['product discount', 'discount %', 'discount percent', 'discount pct', 'promo discount'],
        'discount_amount' => ['discount amount', 'product discount amount', 'discount value', 'discount kes', 'fixed discount'],
        'max_discount_percent' => ['max discount', 'discount limit', 'maximum discount', 'max discount %', 'discount cap', 'staff discount limit'],
        'max_discount_amount' => ['max discount amount', 'discount limit amount', 'maximum discount amount', 'discount cap amount'],
        'selling_price' => ['selling price', 'sale price', 'sales price', 'retail price', 'unit price', 'price', 'selling', 'retail'],
        'second_price' => ['second price', 'second selling price', 'alternate price', 'alt price', 'price 2', 'wholesale price', 'bulk price'],
        'quantity' => ['quantity', 'opening stock', 'opening stock quantity', 'opening quantity', 'stock quantity', 'qty', 'on hand', 'on-hand quantity', 'initial stock'],
    ];

    public function __construct(
        private readonly TabularFileReader $reader,
        private readonly UnitService $units,
    ) {}

    public function autoMap(array $headers): array
    {
        $mapping = [];
        $used = [];

        foreach (self::CANONICAL_FIELDS as $field => $label) {
            $normalisedHeaders = array_map(fn ($header) => $this->normalise((string) $header), $headers);
            $match = null;

            foreach (self::ALIASES[$field] ?? [] as $alias) {
                foreach ($normalisedHeaders as $index => $header) {
                    if ($header === $alias && ! isset($used[$index])) {
                        $match = $index;
                        break 2;
                    }
                }
            }

            if ($match === null) {
                foreach (self::ALIASES[$field] ?? [] as $alias) {
                    foreach ($normalisedHeaders as $index => $header) {
                        if ($header !== '' && str_contains($header, $alias) && ! isset($used[$index])) {
                            $match = $index;
                            break 2;
                        }
                    }
                }
            }

            if ($match !== null) {
                $mapping[$field] = $headers[$match];
                $used[$match] = true;
            }
        }

        return $mapping;
    }

    public function process(CatalogueImport $import): CatalogueImport
    {
        $import->update(['status' => 'processing', 'error_message' => null]);

        try {
            $absolutePath = Storage::disk($import->disk)->path($import->path);

            if (in_array($import->extension, ['csv', 'txt'], true)) {
                ['headers' => $headers, 'rows' => $stream] = $this->reader->streamCsv($absolutePath);
                $mapping = $this->sanitiseMapping($import->mapping ?: $this->autoMap($headers), $headers);

                $import->forceFill([
                    'headers' => $headers,
                    'mapping' => $mapping,
                ])->save();

                $this->storeRowsFromStream($import, $stream);
            } else {
                $parsed = $this->reader->read($absolutePath, $import->extension);

                $mapping = $this->sanitiseMapping($import->mapping ?: $this->autoMap($parsed['headers']), $parsed['headers']);

                $import->forceFill([
                    'headers' => $parsed['headers'],
                    'mapping' => $mapping,
                ])->save();

                $this->storeRows($import, $parsed['rows']);
            }

            return $this->revalidate($import, $import->mapping ?? []);
        } catch (Throwable $exception) {
            $import->update([
                'status' => 'failed',
                'error_message' => $exception->getMessage(),
            ]);

            throw $exception;
        }
    }

    /**
     * @param  array<string, string>  $mapping
     */
    public function revalidate(CatalogueImport $import, array $mapping): CatalogueImport
    {
        $mapping = $this->sanitiseMapping($mapping, $import->headers ?? []);

        $skuCounts = [];
        $barcodeCounts = [];
        $skuFirstRow = [];
        $barcodeFirstRow = [];
        $rawSkus = [];
        $rawBarcodes = [];

        // Pass 1: collect in-file duplicate keys without loading every row.
        $import->rows()->chunkById(500, function ($chunk) use (
            &$skuCounts, &$barcodeCounts, &$skuFirstRow, &$barcodeFirstRow, &$rawSkus, &$rawBarcodes, $mapping,
        ): void {
            foreach ($chunk as $row) {
                $rawSku = trim($this->value($row->data, $mapping, 'sku'));
                $rawBarcode = trim($this->value($row->data, $mapping, 'barcode'));
                $sku = $this->normaliseValue($rawSku);
                $barcode = $this->normaliseValue($rawBarcode);
                if ($sku !== '') {
                    $skuCounts[$sku] = ($skuCounts[$sku] ?? 0) + 1;
                    $skuFirstRow[$sku] ??= $row->row_number;
                    $rawSkus[$sku] = $rawSku;
                }
                if ($barcode !== '') {
                    $barcodeCounts[$barcode] = ($barcodeCounts[$barcode] ?? 0) + 1;
                    $barcodeFirstRow[$barcode] ??= $row->row_number;
                    $rawBarcodes[$barcode] = $rawBarcode;
                }
            }
        });

        $tenantId = $import->tenant_id;
        $existingSkus = ProductVariant::query()
            ->where('tenant_id', $tenantId)
            ->whereIn('sku', array_values($rawSkus))
            ->pluck('sku')
            ->map(fn ($sku) => $this->normaliseValue((string) $sku))
            ->all();
        $existingBarcodes = ProductBarcode::query()
            ->where('tenant_id', $tenantId)
            ->whereIn('barcode', array_values($rawBarcodes))
            ->pluck('barcode')
            ->map(fn ($barcode) => $this->normaliseValue((string) $barcode))
            ->all();

        // Pass 2: validate each row and persist statuses in bulk.
        $counts = ['valid' => 0, 'error' => 0, 'duplicate' => 0];
        $totalRows = 0;

        $import->rows()->chunkById(500, function ($chunk) use (
            &$counts, &$totalRows, $mapping, $skuCounts, $skuFirstRow, $barcodeCounts, $barcodeFirstRow, $existingSkus, $existingBarcodes,
        ): void {
            $updates = [];
            $now = now();

            foreach ($chunk as $row) {
                [$errors, $status] = $this->validateRow(
                    $row->data,
                    $mapping,
                    $row->row_number,
                    $skuCounts,
                    $skuFirstRow,
                    $barcodeCounts,
                    $barcodeFirstRow,
                    $existingSkus,
                    $existingBarcodes,
                );

                $counts[$status]++;
                $totalRows++;
                $updates[] = [
                    'id' => $row->id,
                    'tenant_id' => $row->tenant_id,
                    'import_id' => $row->import_id,
                    'row_number' => $row->row_number,
                    'data' => json_encode($row->data),
                    'status' => $status,
                    'errors' => $errors !== [] ? json_encode($errors) : null,
                    'created_at' => $row->created_at,
                    'updated_at' => $now,
                ];
            }

            DB::table('catalogue_import_rows')->upsert(
                $updates,
                ['id'],
                ['status', 'errors', 'updated_at'],
            );
        });

        $import->forceFill([
            'mapping' => $mapping,
            'status' => 'ready',
            'total_rows' => $totalRows,
            'valid_rows' => $counts['valid'],
            'error_rows' => $counts['error'],
            'duplicate_rows' => $counts['duplicate'],
        ])->save();

        return $import->fresh();
    }

    /**
     * @return array{import: CatalogueImport, mapping: array<string, string>, rows: list<array<string, mixed>>}
     */
    public function preview(CatalogueImport $import, int $limit = 20): array
    {
        $mapping = $import->mapping ?? [];
        $rows = $import->rows()->orderBy('row_number')->limit($limit)->get()->map(fn (CatalogueImportRow $row) => [
            'row_number' => $row->row_number,
            'status' => $row->status,
            'errors' => $row->errors ?? [],
            'values' => collect(self::CANONICAL_FIELDS)
                ->map(fn ($label, $field) => $this->value($row->data, $mapping, $field))
                ->all(),
            'raw' => $row->data,
        ])->values()->all();

        return ['import' => $import, 'mapping' => $mapping, 'rows' => $rows];
    }

    public function commit(CatalogueImport $import, string $strategy, ?User $actor = null): CatalogueVersion
    {
        if (! in_array($import->status, ['ready', 'failed', 'committing'], true)) {
            throw ValidationException::withMessages(['import' => ['This import is not ready to commit.']]);
        }

        $import = $this->revalidate($import, $import->mapping ?? []);
        $import->forceFill(['status' => 'committing'])->save();

        if ($import->partial_policy === 'all_or_nothing' && $import->error_rows > 0) {
            throw ValidationException::withMessages([
                'import' => ['This import is set to all-or-nothing and still has rows with errors.'],
            ]);
        }

        $strategy = in_array($strategy, ['skip', 'update'], true) ? $strategy : 'skip';

        $query = $import->rows()
            ->where(function ($q) use ($strategy): void {
                $q->where('status', 'valid');
                if ($strategy === 'update') {
                    $q->orWhere('status', 'duplicate');
                }
            })
            ->orderBy('row_number');

        if (! $query->exists()) {
            throw ValidationException::withMessages(['import' => ['There are no rows available to import.']]);
        }

        $tenantId = $import->tenant_id;
        $mapping = $import->mapping ?? [];

        // Products are matched on (name, brand) — preload the tenant's existing
        // keys so the per-tenant catalogue cap can be enforced without a query
        // per row. MySQL's case-insensitive collation makes the lowercase key
        // an accurate stand-in for firstOrCreate matching.
        $productKeys = [];
        foreach (Product::query()->where('tenant_id', $tenantId)->select('name', 'brand')->cursor() as $existing) {
            $productKeys[mb_strtolower((string) $existing->name).'|'.mb_strtolower((string) ($existing->brand ?? ''))] = true;
        }
        $productTotal = Product::query()->where('tenant_id', $tenantId)->count();
        $productLimit = Product::maxPerTenant();
        $skippedProducts = 0;

        $catalogue = Catalogue::query()
            ->where('tenant_id', $tenantId)
            ->orderByDesc('id')
            ->first();

        if ($catalogue === null) {
            $catalogue = Catalogue::create([
                'tenant_id' => $tenantId,
                'name' => 'Main catalogue',
                'status' => 'draft',
                'created_by' => $actor?->id,
            ]);
        }

        $tenant = Tenant::findOrFail($tenantId);
        $location = StockLocation::query()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->orderBy('id')
            ->first();

        $categoryCache = [];
        $unitCache = [];
        $openingLines = [];
        $openingReference = "catalogue-import:{$import->uuid}";

        $flushOpeningStock = function () use (&$openingLines, $tenant, $location, $actor, $openingReference): void {
            if ($openingLines !== [] && $location !== null) {
                app(InventoryService::class)->recordMovement(
                    $tenant,
                    [
                        'stock_location_id' => $location->uuid,
                        'type' => 'opening',
                        'reference' => $openingReference,
                        'notes' => 'Opening stock quantities imported with the catalogue.',
                        'lines' => $openingLines,
                    ],
                    $actor,
                    'import',
                );
            }
            $openingLines = [];
        };

        // Rows are committed in chunks so very large files do not exhaust
        // memory or hold one giant transaction open.
        $query->chunkById(500, function ($rows) use (
            &$categoryCache, &$unitCache, &$openingLines, $flushOpeningStock,
            $tenantId, $mapping, $strategy, $actor,
            &$productKeys, &$productTotal, $productLimit, &$skippedProducts,
        ): void {
            DB::transaction(function () use (
                $rows, &$categoryCache, &$unitCache, &$openingLines, $flushOpeningStock,
                $tenantId, $mapping, $strategy, $actor,
                &$productKeys, &$productTotal, $productLimit, &$skippedProducts,
            ): void {
                foreach ($rows as $row) {
                    $data = $row->data;
                    $name = trim($this->value($data, $mapping, 'name'));
                    $sku = trim($this->value($data, $mapping, 'sku'));

                    if ($name === '' || $sku === '') {
                        continue;
                    }

                    $brand = trim($this->value($data, $mapping, 'brand')) ?: null;
                    $categoryName = trim($this->value($data, $mapping, 'category'));
                    $subcategoryName = trim($this->value($data, $mapping, 'subcategory'));

                    $category = null;
                    if ($categoryName !== '') {
                        $category = $categoryCache[$categoryName] ??= ProductCategory::firstOrCreate(
                            ['tenant_id' => $tenantId, 'name' => $categoryName],
                            ['status' => 'active'],
                        );
                    }

                    $subcategory = null;
                    if ($subcategoryName !== '' && $category !== null) {
                        $subcategory = ProductCategory::firstOrCreate(
                            ['tenant_id' => $tenantId, 'parent_id' => $category->id, 'name' => $subcategoryName],
                            ['status' => 'active'],
                        );
                    }
                    $effectiveCategory = $subcategory ?? $category;

                    $unitCode = $this->unitCode($this->value($data, $mapping, 'unit')) ?: 'piece';
                    $unit = $unitCache[$unitCode] ??= $this->units->ensure($tenantId, $unitCode);

                    $tracking = strtolower(trim($this->value($data, $mapping, 'tracking_mode'))) ?: 'quantity';
                    $status = strtolower(trim($this->value($data, $mapping, 'status'))) ?: 'active';
                    $cost = $this->value($data, $mapping, 'cost_price');
                    $discountPct = $this->value($data, $mapping, 'discount_percent');
                    $discountAmt = $this->value($data, $mapping, 'discount_amount');
                    $maxDiscountPct = $this->value($data, $mapping, 'max_discount_percent');
                    $maxDiscountAmt = $this->value($data, $mapping, 'max_discount_amount');
                    $variantName = trim($this->value($data, $mapping, 'variant_name')) ?: null;
                    $description = trim($this->value($data, $mapping, 'description')) ?: null;

                    $productKey = mb_strtolower($name).'|'.mb_strtolower((string) ($brand ?? ''));
                    $isNewProduct = ! isset($productKeys[$productKey]);
                    if ($isNewProduct && $productTotal >= $productLimit) {
                        $skippedProducts++;

                        continue;
                    }

                    $product = Product::firstOrCreate(
                        ['tenant_id' => $tenantId, 'name' => $name, 'brand' => $brand],
                        [
                            'category_id' => $effectiveCategory?->id,
                            'description' => $description,
                            'status' => $status,
                            'tracking_mode' => $tracking,
                            'supplier_ref' => trim($this->value($data, $mapping, 'supplier_ref')) ?: null,
                            'cost_price' => is_numeric($cost) ? $cost : null,
                            'discount_percent' => is_numeric($discountPct) ? min(100.0, max(0.0, (float) $discountPct)) : 0,
                            'discount_amount' => is_numeric($discountAmt) ? max(0.0, (float) $discountAmt) : null,
                            'max_discount_percent' => is_numeric($maxDiscountPct) ? min(100.0, max(0.0, (float) $maxDiscountPct)) : null,
                            'max_discount_amount' => is_numeric($maxDiscountAmt) ? max(0.0, (float) $maxDiscountAmt) : null,
                            'source_system' => 'import',
                            'created_by' => $actor?->id,
                        ],
                    );

                    $productKeys[$productKey] = true;
                    if ($product->wasRecentlyCreated) {
                        $productTotal++;
                    }

                    if ($strategy === 'update' && ! $product->wasRecentlyCreated) {
                        $updates = [
                            'category_id' => $effectiveCategory?->id ?? $product->category_id,
                            'description' => $description ?? $product->description,
                            'status' => $status,
                            'tracking_mode' => $tracking,
                        ];
                        if (is_numeric($discountPct)) {
                            $updates['discount_percent'] = min(100.0, max(0.0, (float) $discountPct));
                        }
                        if (is_numeric($discountAmt)) {
                            $updates['discount_amount'] = max(0.0, (float) $discountAmt);
                        }
                        if (is_numeric($maxDiscountPct)) {
                            $updates['max_discount_percent'] = min(100.0, max(0.0, (float) $maxDiscountPct));
                        }
                        if (is_numeric($maxDiscountAmt)) {
                            $updates['max_discount_amount'] = max(0.0, (float) $maxDiscountAmt);
                        }
                        $product->fill($updates);
                        if ($product->isDirty()) {
                            $product->save();
                        }
                    }

                    $packagingCode = $this->unitCode($this->value($data, $mapping, 'packaging_unit'));
                    $packagingUnit = null;
                    $packagingFactor = null;

                    if ($packagingCode !== '' && $packagingCode !== $unitCode) {
                        $packagingUnit = $unitCache[$packagingCode] ??= $this->units->ensure($tenantId, $packagingCode);
                        $factor = $this->value($data, $mapping, 'packaging_factor');
                        $packagingFactor = is_numeric($factor) && (float) $factor > 0 ? (float) $factor : null;

                        if ($packagingFactor !== null) {
                            UnitConversion::firstOrCreate(
                                [
                                    'tenant_id' => $tenantId,
                                    'from_unit_id' => $packagingUnit->id,
                                    'to_unit_id' => $unit->id,
                                ],
                                ['factor' => $packagingFactor],
                            );
                        }
                    }

                    $variant = ProductVariant::query()
                        ->where('tenant_id', $tenantId)
                        ->whereRaw('lower(sku) = ?', [mb_strtolower($sku)])
                        ->first();

                    $sellingPrice = $this->value($data, $mapping, 'selling_price');
                    $secondPrice = $this->value($data, $mapping, 'second_price');
                    $variantAttributes = $subcategoryName !== '' ? ['subcategory' => $subcategoryName] : [];
                    if (is_numeric($sellingPrice) && (float) $sellingPrice > 0) {
                        $variantAttributes['retail_price'] = round((float) $sellingPrice, 2);
                    }
                    if (is_numeric($secondPrice) && (float) $secondPrice > 0) {
                        $variantAttributes['second_price'] = round((float) $secondPrice, 2);
                    }

                    if ($variant === null) {
                        $variant = new ProductVariant(['tenant_id' => $tenantId, 'sku' => $sku]);
                        $variant->fill([
                            'product_id' => $product->id,
                            'name' => $variantName,
                            'base_unit_id' => $unit->id,
                            'packaging_unit_id' => $packagingUnit?->id,
                            'packaging_factor' => $packagingFactor,
                            'attributes' => $variantAttributes !== [] ? $variantAttributes : null,
                            'status' => $status === 'discontinued' ? 'inactive' : $status,
                        ]);
                        $variant->save();
                    } elseif ($strategy === 'update') {
                        $attributes = $variant->attributes ?? [];
                        // Selling prices are write-once: a re-import may set a
                        // price only when the variant does not have one yet.
                        $priceKeys = ['retail_price', 'selling_price', 'unit_price', 'price'];
                        $hasPrice = collect($priceKeys)->contains(
                            fn (string $key): bool => isset($attributes[$key])
                                && is_numeric($attributes[$key])
                                && (float) $attributes[$key] > 0,
                        );
                        foreach ($variantAttributes as $key => $value) {
                            if ($hasPrice && in_array($key, $priceKeys, true)) {
                                continue;
                            }
                            $attributes[$key] = $value;
                        }
                        $variant->fill([
                            'product_id' => $product->id,
                            'name' => $variantName ?? $variant->name,
                            'base_unit_id' => $unit->id,
                            'packaging_unit_id' => $packagingUnit?->id ?? $variant->packaging_unit_id,
                            'packaging_factor' => $packagingFactor ?? $variant->packaging_factor,
                            'attributes' => $attributes !== [] ? $attributes : null,
                            'status' => $status === 'discontinued' ? 'inactive' : $status,
                        ]);
                        if ($variant->isDirty()) {
                            $variant->save();
                        }
                    }

                    $quantityRaw = $this->value($data, $mapping, 'quantity');
                    if ($variant->wasRecentlyCreated && $tracking === 'quantity' && is_numeric($quantityRaw) && (float) $quantityRaw > 0) {
                        $openingLines[] = ['variant_id' => $variant->uuid, 'quantity' => (float) $quantityRaw];
                    }

                    $barcode = trim($this->value($data, $mapping, 'barcode'));
                    if ($barcode !== '') {
                        $type = strtolower(trim($this->value($data, $mapping, 'barcode_type'))) ?: 'internal';
                        $existingBarcode = ProductBarcode::query()
                            ->where('tenant_id', $tenantId)
                            ->whereRaw('lower(barcode) = ?', [mb_strtolower($barcode)])
                            ->first();

                        if ($existingBarcode === null) {
                            ProductBarcode::create([
                                'tenant_id' => $tenantId,
                                'variant_id' => $variant->id,
                                'barcode' => $barcode,
                                'type' => in_array($type, ['ean13', 'upc', 'code128', 'internal'], true) ? $type : 'internal',
                                'is_primary' => true,
                            ]);
                        }
                    }
                }
                $flushOpeningStock();
            });
        });

        $productCount = ProductVariant::query()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->count();

        $lastVersion = (int) CatalogueVersion::query()
            ->where('catalogue_id', $catalogue->id)
            ->max('version_number');

        CatalogueVersion::query()
            ->where('catalogue_id', $catalogue->id)
            ->where('status', 'active')
            ->update(['status' => 'superseded']);

        $version = CatalogueVersion::create([
            'tenant_id' => $tenantId,
            'catalogue_id' => $catalogue->id,
            'version_number' => $lastVersion + 1,
            'status' => 'active',
            'product_count' => $productCount,
            'source' => 'import',
            'import_id' => $import->id,
            'created_by' => $actor?->id,
            'notes' => "Imported from {$import->original_name}"
                .($skippedProducts > 0
                    ? " — {$skippedProducts} row(s) skipped: catalogue limit of {$productLimit} products reached"
                    : ''),
        ]);

        $catalogue->update([
            'current_version_id' => $version->id,
            'status' => 'active',
            'confirmed_at' => null,
        ]);

        $import->update([
            'catalogue_id' => $catalogue->id,
            'status' => 'committed',
            'committed_version_id' => $version->id,
        ]);

        return $version;
    }

    public function errorReport(CatalogueImport $import): string
    {
        $mapping = $import->mapping ?? [];
        $handle = fopen('php://temp', 'r+');
        $headers = ['row_number', 'status', 'errors', ...array_values(self::CANONICAL_FIELDS)];
        fputcsv($handle, $headers, ',', '"', '\\');

        $import->rows()
            ->whereIn('status', ['error', 'duplicate'])
            ->orderBy('row_number')
            ->chunkById(500, function ($chunk) use ($handle, $mapping): void {
                foreach ($chunk as $row) {
                    $line = [$row->row_number, $row->status, implode(' | ', $row->errors ?? [])];
                    foreach (array_keys(self::CANONICAL_FIELDS) as $field) {
                        $line[] = $this->value($row->data, $mapping, $field);
                    }
                    fputcsv($handle, Csv::row($line), ',', '"', '\\');
                }
            });

        rewind($handle);
        $csv = stream_get_contents($handle) ?: '';
        fclose($handle);

        return $csv;
    }

    /**
     * @param  list<string>  $headers
     * @return array<string, string>
     */
    private function sanitiseMapping(array $mapping, array $headers): array
    {
        $clean = [];
        foreach ($mapping as $field => $header) {
            if (! array_key_exists($field, self::CANONICAL_FIELDS)) {
                continue;
            }
            if (! in_array($header, $headers, true)) {
                continue;
            }
            $clean[$field] = $header;
        }

        return $clean;
    }

    /**
     * Persist streamed CSV rows in batches so arbitrarily large files
     * never accumulate in memory.
     *
     * @param  \Generator<int, array<string, string>>  $stream
     */
    private function storeRowsFromStream(CatalogueImport $import, \Generator $stream): void
    {
        $import->rows()->delete();

        $records = [];
        $rowNumber = 0;

        foreach ($stream as $row) {
            $rowNumber++;
            $records[] = [
                'tenant_id' => $import->tenant_id,
                'import_id' => $import->id,
                'row_number' => (int) ($row['__row_number'] ?? $rowNumber + 1),
                'data' => json_encode($row),
                'status' => 'valid',
                'created_at' => now(),
                'updated_at' => now(),
            ];

            if (count($records) >= 1000) {
                DB::table('catalogue_import_rows')->insert($records);
                $records = [];
            }
        }

        if ($records !== []) {
            DB::table('catalogue_import_rows')->insert($records);
        }
    }

    /**
     * @param  list<array<string, string>>  $rows
     */
    private function storeRows(CatalogueImport $import, array $rows): void
    {
        $import->rows()->delete();

        $records = [];
        foreach ($rows as $row) {
            $records[] = [
                'tenant_id' => $import->tenant_id,
                'import_id' => $import->id,
                'row_number' => (int) ($row['__row_number'] ?? count($records) + 2),
                'data' => json_encode($row),
                'status' => 'valid',
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }

        foreach (array_chunk($records, 200) as $chunk) {
            DB::table('catalogue_import_rows')->insert($chunk);
        }
    }

    /**
     * @return array{0: list<string>, 1: string}
     */
    private function validateRow(
        array $data,
        array $mapping,
        int $rowNumber,
        array $skuCounts,
        array $skuFirstRow,
        array $barcodeCounts,
        array $barcodeFirstRow,
        array $existingSkus,
        array $existingBarcodes,
    ): array {
        $errors = [];

        $name = trim($this->value($data, $mapping, 'name'));
        $sku = $this->normaliseValue($this->value($data, $mapping, 'sku'));
        $barcode = $this->normaliseValue($this->value($data, $mapping, 'barcode'));

        if ($name === '') {
            $errors[] = 'Product name is required.';
        }

        if ($sku === '') {
            $errors[] = 'SKU / item code is required.';
        } elseif (($skuCounts[$sku] ?? 0) > 1 && ($skuFirstRow[$sku] ?? $rowNumber) !== $rowNumber) {
            $errors[] = 'This SKU appears more than once in the file.';
        }

        if ($barcode !== '' && ($barcodeCounts[$barcode] ?? 0) > 1 && ($barcodeFirstRow[$barcode] ?? $rowNumber) !== $rowNumber) {
            $errors[] = 'This barcode appears more than once in the file.';
        }

        if ($barcode !== '' && in_array($barcode, $existingBarcodes, true)) {
            $errors[] = 'This barcode is already registered to another product.';
        }

        $status = strtolower(trim($this->value($data, $mapping, 'status')));
        if ($status !== '' && ! in_array($status, ['active', 'inactive', 'discontinued'], true)) {
            $errors[] = 'Status must be active, inactive or discontinued.';
        }

        $tracking = strtolower(trim($this->value($data, $mapping, 'tracking_mode')));
        if (in_array($tracking, ['non-stock', 'non stock', 'nonstock', 'intangible', 'service'], true)) {
            $tracking = 'service';
        }
        if ($tracking !== '' && ! in_array($tracking, ['quantity', 'batch', 'serial', 'expiry', 'combination', 'service'], true)) {
            $errors[] = 'Tracking mode is not recognised.';
        }

        $packagingUnit = $this->unitCode($this->value($data, $mapping, 'packaging_unit'));
        $factor = $this->value($data, $mapping, 'packaging_factor');
        if ($packagingUnit !== '' && (! is_numeric($factor) || (float) $factor <= 0)) {
            $errors[] = 'Packaging unit requires a conversion factor greater than zero.';
        }

        $cost = $this->value($data, $mapping, 'cost_price');
        if ($cost !== '' && (! is_numeric($cost) || (float) $cost < 0)) {
            $errors[] = 'Cost price must be a non-negative number.';
        }

        $selling = $this->value($data, $mapping, 'selling_price');
        if ($selling !== '' && (! is_numeric($selling) || (float) $selling <= 0)) {
            $errors[] = 'Selling price must be a positive number.';
        }

        $second = $this->value($data, $mapping, 'second_price');
        if ($second !== '' && (! is_numeric($second) || (float) $second <= 0)) {
            $errors[] = 'Second price must be a positive number.';
        }

        $quantity = $this->value($data, $mapping, 'quantity');
        if ($quantity !== '' && (! is_numeric($quantity) || (float) $quantity < 0)) {
            $errors[] = 'Opening stock quantity must be a non-negative number.';
        }

        if ($errors !== []) {
            return [$errors, 'error'];
        }

        if ($sku !== '' && in_array($sku, $existingSkus, true)) {
            return [[], 'duplicate'];
        }

        return [[], 'valid'];
    }

    private function value(array $data, array $mapping, string $field): string
    {
        $header = $mapping[$field] ?? null;
        if ($header === null) {
            return '';
        }

        return trim((string) ($data[$header] ?? ''));
    }

    private function normaliseValue(string $value): string
    {
        return strtolower(trim($value));
    }

    private function normalise(string $value): string
    {
        $value = strtolower(trim($value));

        return trim((string) preg_replace('/[^a-z0-9]+/', ' ', $value));
    }

    private function unitCode(string $value): string
    {
        return $this->units->normaliseCode($value);
    }
}
