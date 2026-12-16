<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Catalogue;
use App\Models\PosPurchaseItem;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductCategory;
use App\Models\ProductPriceOverride;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\UnitConversion;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\ActivityCatalogueService;
use App\Services\Catalogue\BarcodeGenerator;
use App\Services\Catalogue\CatalogueVersionService;
use App\Services\Catalogue\UnitService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class ProductController extends Controller
{
    use ChecksTenantAccess;

    /**
     * Variant attribute keys that hold the product's selling price. Once set
     * they cannot be edited — the POS always charges the catalogue price.
     */
    private const PRICE_ATTRIBUTE_KEYS = ['retail_price', 'selling_price', 'unit_price', 'price'];

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');

        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', Rule::in(['active', 'inactive', 'discontinued'])],
            'category' => ['nullable', 'string'],
            'include' => ['nullable', Rule::in(['variants'])],
            'activity' => ['nullable', 'string', 'max:64'],
            'missing_barcodes' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $query = Product::query()
            ->where('tenant_id', $tenant->id)
            ->with(['category', 'activities', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes'])
            ->when($filters['activity'] ?? null, fn ($query, $activity) => $query->whereHas(
                'activities',
                fn ($activities) => $activities->where('tenant_activities.uuid', $activity),
            ))
            ->when($filters['search'] ?? null, function ($query, $search): void {
                $query->where(function ($inner) use ($search): void {
                    $inner->where('name', 'like', "%{$search}%")
                        ->orWhere('brand', 'like', "%{$search}%")
                        ->orWhereHas('variants', fn ($variant) => $variant
                            ->where('sku', 'like', "%{$search}%")
                            ->orWhere('name', 'like', "%{$search}%")
                            ->orWhere('attributes->subcategory', 'like', "%{$search}%"))
                        ->orWhereHas('variants.barcodes', fn ($barcode) => $barcode->where('barcode', 'like', "%{$search}%"));
                });
            })
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($filters['missing_barcodes'] ?? null, fn ($query) => $query->whereHas(
                'variants',
                fn ($variant) => $variant->whereDoesntHave(
                    'barcodes',
                    fn ($barcode) => $barcode->where('is_primary', true),
                ),
            ))
            ->when($filters['category'] ?? null, function ($query, $category): void {
                $query->whereHas('category', fn ($inner) => $inner->where('uuid', $category)->orWhere('name', $category));
            })
            ->orderBy('name');

        $page = $query->paginate(50);
        $withCost = $this->canViewCost($request, $tenant);
        $detailed = ($filters['include'] ?? null) === 'variants';
        $stockMap = $this->canViewStock($request, $tenant)
            ? $this->stockTotals(collect($page->items()))
            : null;

        return ApiResponse::success(
            collect($page->items())->map(fn (Product $product) => $this->payload(
                $product,
                $withCost,
                $detailed,
                $stockMap?->get($product->id),
            ))->values(),
            200,
            [
                'current_page' => $page->currentPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
                'last_page' => $page->lastPage(),
            ],
        );
    }

    public function show(Request $request, Tenant $tenant, Product $product): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $product);

        $product->load(['category', 'activities', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes']);

        $stock = $this->canViewStock($request, $tenant)
            ? $this->stockTotals(collect([$product]))->get($product->id)
            : null;

        return ApiResponse::success($this->payload($product, $this->canViewCost($request, $tenant), true, $stock));
    }

    public function purchaseHistory(Request $request, Tenant $tenant, Product $product): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $product);

        $variantIds = $product->variants()->pluck('id');

        $lines = PosPurchaseItem::query()
            ->join('pos_purchases', 'pos_purchases.id', '=', 'pos_purchase_items.purchase_id')
            ->leftJoin('pos_suppliers', 'pos_suppliers.id', '=', 'pos_purchases.supplier_id')
            ->leftJoin('branches', 'branches.id', '=', 'pos_purchases.branch_id')
            ->leftJoin('tenant_activities', 'tenant_activities.id', '=', 'pos_purchases.activity_id')
            ->leftJoin('users', 'users.id', '=', 'pos_purchases.user_id')
            ->where('pos_purchases.tenant_id', $tenant->id)
            ->whereIn('pos_purchase_items.variant_id', $variantIds)
            ->orderByDesc('pos_purchases.created_at')
            ->orderByDesc('pos_purchases.id')
            ->limit(200)
            ->get([
                'pos_purchases.uuid as purchase_id',
                'pos_purchases.reference',
                'pos_purchases.status',
                'pos_purchases.source',
                'pos_purchases.notes',
                'pos_purchases.created_at',
                'pos_suppliers.name as supplier_name',
                'branches.name as branch_name',
                'tenant_activities.name as activity_name',
                'users.name as recorded_by',
                'pos_purchase_items.product_name',
                'pos_purchase_items.sku',
                'pos_purchase_items.quantity',
                'pos_purchase_items.unit',
                'pos_purchase_items.unit_cost',
                'pos_purchase_items.line_total',
            ])
            ->map(fn ($line) => [
                'purchase_id' => $line->purchase_id,
                'reference' => $line->reference,
                'status' => $line->status,
                'source' => $line->source ?? 'pos',
                'supplier' => $line->supplier_name,
                'branch' => $line->branch_name,
                'activity' => $line->activity_name,
                'recorded_by' => $line->recorded_by,
                'notes' => $line->notes,
                'product_name' => $line->product_name,
                'sku' => $line->sku,
                'quantity' => (float) $line->quantity,
                'unit' => $line->unit,
                'unit_cost' => (float) $line->unit_cost,
                'line_total' => (float) $line->line_total,
                'purchased_at' => $line->created_at,
            ])
            ->all();

        return ApiResponse::success($lines);
    }

    public function store(
        Request $request,
        Tenant $tenant,
        UnitService $units,
        CatalogueVersionService $versions,
        AuditLogger $audit,
        ActivityCatalogueService $activityCatalogue,
        BarcodeGenerator $barcodeGenerator,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.create');

        $data = $request->validate([
            'name' => ['required', 'string', 'max:200'],
            'sku' => ['required', 'string', 'max:80', Rule::unique('product_variants', 'sku')->where('tenant_id', $tenant->id)],
            'variant_name' => ['nullable', 'string', 'max:120'],
            'barcode' => ['nullable', 'string', 'max:80', Rule::unique('product_barcodes', 'barcode')->where('tenant_id', $tenant->id)],
            'generate_barcode' => ['nullable', 'boolean'],
            'barcode_type' => ['nullable', Rule::in(['ean13', 'upc', 'code128', 'internal'])],
            'brand' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'category_id' => ['nullable', 'string'],
            'description' => ['nullable', 'string', 'max:2000'],
            'base_unit' => ['nullable', 'string', 'max:20'],
            'packaging_unit' => ['nullable', 'string', 'max:20'],
            'packaging_factor' => ['nullable', 'numeric', 'gt:0'],
            'reorder_level' => ['nullable', 'numeric', 'min:0'],
            'tracking_mode' => ['nullable', Rule::in(['quantity', 'batch', 'serial', 'expiry', 'combination', 'service'])],
            'status' => ['nullable', Rule::in(['active', 'inactive', 'discontinued'])],
            'supplier_ref' => ['nullable', 'string', 'max:120'],
            'cost_price' => ['nullable', 'numeric', 'min:0'],
            'discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'max_discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'selling_price' => ['nullable', 'numeric', 'gt:0'],
            'second_price' => ['nullable', 'numeric', 'gt:0'],
            'attributes' => ['nullable', 'array'],
            'pos_options' => ['sometimes', 'array', 'max:30'],
            'pos_options.*.id' => ['required', 'string', 'max:80', 'regex:/^[a-z0-9][a-z0-9_-]*$/', 'distinct'],
            'pos_options.*.label' => ['required', 'string', 'max:120'],
            'pos_options.*.price' => ['required', 'numeric', 'min:0', 'max:1000000'],
            'activity_ids' => ['sometimes', 'array'],
            'activity_ids.*' => ['string', 'max:64'],
            'activities' => ['sometimes', 'array'],
            'activities.*.id' => ['required_with:activities', 'string', 'max:64'],
            'activities.*.is_available' => ['sometimes', 'boolean'],
            'activities.*.price_override' => ['nullable', 'numeric', 'min:0'],
            'activities.*.pos_settings' => ['sometimes', 'nullable', 'array'],
            'activities.*.sort_order' => ['sometimes', 'integer', 'min:0'],
            'variant_prices' => ['sometimes', 'array'],
            'variant_prices.*.activity_id' => ['required_with:variant_prices', 'string', 'max:64'],
            'variant_prices.*.variant_id' => ['required_with:variant_prices', 'string', 'max:64'],
            'variant_prices.*.price' => ['required_with:variant_prices', 'numeric', 'gt:0'],
        ]);

        if (! empty($data['packaging_unit']) && empty($data['packaging_factor'])) {
            throw ValidationException::withMessages([
                'packaging_factor' => ['Provide the number of base units in one packaging unit.'],
            ]);
        }

        $this->assertPricingRules($tenant, $data);

        $productLimit = Product::maxPerTenant();
        if (Product::query()->where('tenant_id', $tenant->id)->count() >= $productLimit) {
            throw ValidationException::withMessages([
                'catalogue' => ["This business has reached the catalogue limit of {$productLimit} products."],
            ]);
        }

        $product = DB::transaction(function () use ($data, $request, $tenant, $units, $versions, $barcodeGenerator): Product {
            $category = $this->resolveCategory($tenant, $data['category_id'] ?? null, $data['category'] ?? null);

            $product = Product::create([
                'tenant_id' => $tenant->id,
                'name' => $data['name'],
                'brand' => $data['brand'] ?? null,
                'category_id' => $category?->id,
                'description' => $data['description'] ?? null,
                'pos_options' => $data['pos_options'] ?? [],
                'status' => $data['status'] ?? 'active',
                'tracking_mode' => $data['tracking_mode'] ?? 'quantity',
                'supplier_ref' => $data['supplier_ref'] ?? null,
                'cost_price' => $data['cost_price'] ?? null,
                'discount_percent' => $data['discount_percent'] ?? 0,
                'max_discount_percent' => $data['max_discount_percent'] ?? null,
                'source_system' => 'manual',
                'created_by' => $request->user()->id,
            ]);

            $baseUnit = $units->ensure($tenant->id, $data['base_unit'] ?? 'piece');
            $packagingUnit = ! empty($data['packaging_unit'])
                ? $units->ensure($tenant->id, $data['packaging_unit'])
                : null;
            $factor = $packagingUnit !== null ? (float) $data['packaging_factor'] : null;

            if ($packagingUnit !== null && $factor !== null) {
                UnitConversion::firstOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'from_unit_id' => $packagingUnit->id,
                        'to_unit_id' => $baseUnit->id,
                    ],
                    ['factor' => $factor],
                );
            }

            $variant = ProductVariant::create([
                'tenant_id' => $tenant->id,
                'product_id' => $product->id,
                'name' => $data['variant_name'] ?? null,
                'sku' => $data['sku'],
                'base_unit_id' => $baseUnit->id,
                'packaging_unit_id' => $packagingUnit?->id,
                'packaging_factor' => $factor,
                'reorder_level' => isset($data['reorder_level']) ? (float) $data['reorder_level'] : null,
                'attributes' => array_merge(
                    $data['attributes'] ?? [],
                    isset($data['selling_price']) ? ['retail_price' => (float) $data['selling_price']] : [],
                    isset($data['second_price']) ? ['second_price' => round((float) $data['second_price'], 2)] : [],
                ),
                'status' => ($data['status'] ?? 'active') === 'discontinued' ? 'inactive' : ($data['status'] ?? 'active'),
            ]);

            if (! empty($data['barcode'])) {
                ProductBarcode::create([
                    'tenant_id' => $tenant->id,
                    'variant_id' => $variant->id,
                    'barcode' => $data['barcode'],
                    'type' => $data['barcode_type'] ?? 'internal',
                    'is_primary' => true,
                ]);
            } elseif ($data['generate_barcode'] ?? false) {
                $barcodeGenerator->generateForVariant($variant);
            }

            $catalogue = $this->catalogueFor($tenant, $request->user()->id);
            $versions->publish($catalogue, $request->user(), 'manual', 'Product added: '.$product->name);

            return $product;
        });

        $audit->log('product.created', $product, null, null, [
            'name' => $product->name,
            'sku' => $data['sku'],
        ], $tenant->id);

        $this->syncActivityAssignments($activityCatalogue, $product, $tenant, $data);
        $product->load(['category', 'activities', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes']);

        return ApiResponse::success($this->payload($product, $this->canViewCost($request, $tenant), true), 201);
    }

    public function update(
        Request $request,
        Tenant $tenant,
        Product $product,
        UnitService $units,
        CatalogueVersionService $versions,
        AuditLogger $audit,
        ActivityCatalogueService $activityCatalogue,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:200'],
            'sku' => ['sometimes', 'string', 'max:80', Rule::unique('product_variants', 'sku')->where('tenant_id', $tenant->id)->ignore($product->variants()->value('id'))],
            'variant_name' => ['nullable', 'string', 'max:120'],
            'brand' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'category_id' => ['nullable', 'string'],
            'description' => ['nullable', 'string', 'max:2000'],
            'base_unit' => ['nullable', 'string', 'max:20'],
            'packaging_unit' => ['nullable', 'string', 'max:20'],
            'packaging_factor' => ['nullable', 'numeric', 'gt:0'],
            'reorder_level' => ['nullable', 'numeric', 'min:0'],
            'tracking_mode' => ['sometimes', Rule::in(['quantity', 'batch', 'serial', 'expiry', 'combination', 'service'])],
            'status' => ['sometimes', Rule::in(['active', 'inactive', 'discontinued'])],
            'supplier_ref' => ['nullable', 'string', 'max:120'],
            'cost_price' => ['nullable', 'numeric', 'min:0'],
            'discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'max_discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'selling_price' => ['nullable', 'numeric', 'gt:0'],
            'second_price' => ['nullable', 'numeric', 'gt:0'],
            'attributes' => ['nullable', 'array'],
            'pos_options' => ['sometimes', 'array', 'max:30'],
            'pos_options.*.id' => ['required', 'string', 'max:80', 'regex:/^[a-z0-9][a-z0-9_-]*$/', 'distinct'],
            'pos_options.*.label' => ['required', 'string', 'max:120'],
            'pos_options.*.price' => ['required', 'numeric', 'min:0', 'max:1000000'],
            'activity_ids' => ['sometimes', 'array'],
            'activity_ids.*' => ['string', 'max:64'],
            'activities' => ['sometimes', 'array'],
            'activities.*.id' => ['required_with:activities', 'string', 'max:64'],
            'activities.*.is_available' => ['sometimes', 'boolean'],
            'activities.*.price_override' => ['nullable', 'numeric', 'min:0'],
            'activities.*.pos_settings' => ['sometimes', 'nullable', 'array'],
            'activities.*.sort_order' => ['sometimes', 'integer', 'min:0'],
            'variant_prices' => ['sometimes', 'array'],
            'variant_prices.*.activity_id' => ['required_with:variant_prices', 'string', 'max:64'],
            'variant_prices.*.variant_id' => ['required_with:variant_prices', 'string', 'max:64'],
            'variant_prices.*.price' => ['required_with:variant_prices', 'numeric', 'gt:0'],
        ]);

        $this->assertPricingRules($tenant, $data, $product);

        $variant = $product->variants()->orderBy('id')->first();

        $changed = DB::transaction(function () use ($data, $request, $tenant, $product, $variant, $units, $versions, $audit): bool {
            $before = $product->only(['name', 'brand', 'category_id', 'description', 'pos_options', 'status', 'tracking_mode', 'supplier_ref', 'cost_price', 'discount_percent', 'discount_amount', 'max_discount_percent', 'max_discount_amount']);

            $category = array_key_exists('category', $data) || array_key_exists('category_id', $data)
                ? $this->resolveCategory($tenant, $data['category_id'] ?? null, $data['category'] ?? null)
                : null;

            $product->fill(array_filter([
                'name' => $data['name'] ?? null,
                'brand' => array_key_exists('brand', $data) ? $data['brand'] : null,
                'category_id' => $category?->id,
                'description' => array_key_exists('description', $data) ? $data['description'] : null,
                'pos_options' => array_key_exists('pos_options', $data) ? $data['pos_options'] : null,
                'status' => $data['status'] ?? null,
                'tracking_mode' => $data['tracking_mode'] ?? null,
                'supplier_ref' => array_key_exists('supplier_ref', $data) ? $data['supplier_ref'] : null,
                'cost_price' => array_key_exists('cost_price', $data) ? $data['cost_price'] : null,
                'discount_percent' => array_key_exists('discount_percent', $data) ? $data['discount_percent'] : null,
                'max_discount_percent' => array_key_exists('max_discount_percent', $data) ? $data['max_discount_percent'] : null,
            ], fn ($value, $key) => array_key_exists($key, $data) || ($key === 'category_id' && $category !== null), ARRAY_FILTER_USE_BOTH));

            if ($product->isDirty()) {
                $product->save();
            }

            if ($variant !== null) {
                $variantChanges = [];
                if (array_key_exists('sku', $data)) {
                    $variantChanges['sku'] = $data['sku'];
                }
                if (array_key_exists('variant_name', $data)) {
                    $variantChanges['name'] = $data['variant_name'];
                }
                if (array_key_exists('attributes', $data)) {
                    // Selling prices are editable: a resent price key wins,
                    // while keys the client omitted keep their stored values.
                    $incomingAttributes = $data['attributes'];
                    $existingAttributes = $variant->attributes ?? [];
                    foreach (self::PRICE_ATTRIBUTE_KEYS as $priceKey) {
                        if (
                            ! array_key_exists($priceKey, $incomingAttributes)
                            && array_key_exists($priceKey, $existingAttributes)
                        ) {
                            $incomingAttributes[$priceKey] = $existingAttributes[$priceKey];
                        }
                    }
                    // The second price keeps its stored value when the client
                    // did not resend it inside attributes.
                    if (
                        array_key_exists('second_price', $existingAttributes)
                        && ! array_key_exists('second_price', $incomingAttributes)
                    ) {
                        $incomingAttributes['second_price'] = $existingAttributes['second_price'];
                    }
                    $variantChanges['attributes'] = $incomingAttributes;
                }
                if (! empty($data['base_unit'])) {
                    $variantChanges['base_unit_id'] = $units->ensure($tenant->id, $data['base_unit'])->id;
                }
                if (! empty($data['packaging_unit'])) {
                    $packaging = $units->ensure($tenant->id, $data['packaging_unit']);
                    $variantChanges['packaging_unit_id'] = $packaging->id;
                    if (! empty($data['packaging_factor'])) {
                        $variantChanges['packaging_factor'] = (float) $data['packaging_factor'];
                        UnitConversion::firstOrCreate(
                            [
                                'tenant_id' => $tenant->id,
                                'from_unit_id' => $packaging->id,
                                'to_unit_id' => $variantChanges['base_unit_id'] ?? $variant->base_unit_id,
                            ],
                            ['factor' => (float) $data['packaging_factor']],
                        );
                    }
                }
                if (isset($data['status'])) {
                    $variantChanges['status'] = $data['status'] === 'discontinued' ? 'inactive' : $data['status'];
                }
                if (array_key_exists('reorder_level', $data)) {
                    $variantChanges['reorder_level'] = $data['reorder_level'] !== null ? (float) $data['reorder_level'] : null;
                }

                if (isset($data['selling_price'])) {
                    $existingAttributes = $variant->attributes ?? [];
                    $variantChanges['attributes'] = array_merge(
                        is_array($variantChanges['attributes'] ?? null) ? $variantChanges['attributes'] : $existingAttributes,
                        ['retail_price' => round((float) $data['selling_price'], 2)],
                    );
                }

                // The second price is the one price admins can set, change or
                // clear after creation — it is the alternate till price tier.
                if (array_key_exists('second_price', $data)) {
                    $attributes = $variantChanges['attributes']
                        ?? ($variant->attributes ?? []);
                    if ($data['second_price'] === null) {
                        unset($attributes['second_price']);
                    } else {
                        $attributes['second_price'] = round((float) $data['second_price'], 2);
                    }
                    $variantChanges['attributes'] = $attributes;
                }

                if ($variantChanges !== []) {
                    $variant->fill($variantChanges);
                    if ($variant->isDirty()) {
                        $variant->save();
                    }
                }
            }

            $changed = $product->wasChanged() || ($variant?->wasChanged() ?? false);
            if ($changed) {
                $catalogue = $this->catalogueFor($tenant, $request->user()->id);
                $versions->publish($catalogue, $request->user(), 'manual', 'Product updated: '.$product->name);
                $audit->log('product.updated', $product, null, $before, $product->only(array_keys($before)), $tenant->id);
            }

            return $changed;
        });

        $this->syncActivityAssignments($activityCatalogue, $product, $tenant, $data);
        $product->load(['category', 'activities', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes']);

        return ApiResponse::success([
            ...$this->payload($product, $this->canViewCost($request, $tenant), true),
            'version_created' => $changed,
        ]);
    }

    public function destroy(Request $request, Tenant $tenant, Product $product, CatalogueVersionService $versions, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);

        $previousStatus = $product->status;

        $product->update(['status' => 'discontinued']);
        $product->variants()->update(['status' => 'inactive']);

        $catalogue = $this->catalogueFor($tenant, $request->user()->id);
        $versions->publish($catalogue, $request->user(), 'manual', 'Product discontinued: '.$product->name);

        $audit->log('product.discontinued', $product, 'Product marked discontinued; history preserved.', ['status' => $previousStatus], ['status' => 'discontinued'], $tenant->id);

        return ApiResponse::success(['status' => 'discontinued']);
    }

    public function uploadImage(
        Request $request,
        Tenant $tenant,
        Product $product,
        CatalogueVersionService $versions,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);

        $data = $request->validate([
            'image' => ['required', 'image', 'mimes:jpg,jpeg,png,webp', 'max:5120'],
        ]);
        $path = $data['image']->storePublicly("tenants/{$tenant->uuid}/products/{$product->uuid}", 'public');
        if (! is_string($path) || $path === '') {
            throw new \RuntimeException('The product image could not be stored.');
        }

        $previousPath = $product->image_path;
        $product->image_path = $path;
        $product->save();

        $catalogue = $this->catalogueFor($tenant, $request->user()->id);
        $versions->publish($catalogue, $request->user(), 'manual', 'Product image updated: '.$product->name);
        $audit->log(
            'product.image_updated',
            $product,
            null,
            ['image_path' => $previousPath],
            ['image_path' => $path],
            $tenant->id,
        );

        if ($previousPath !== null && $previousPath !== $path) {
            Storage::disk('public')->delete($previousPath);
        }

        $product->load(['category', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes']);

        return ApiResponse::success($this->payload($product, $this->canViewCost($request, $tenant), true));
    }

    public function addBarcode(Request $request, Tenant $tenant, Product $product, CatalogueVersionService $versions, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);

        $variant = $product->variants()->orderBy('id')->first();
        if ($variant === null) {
            return ApiResponse::error('NO_VARIANT', 'This product has no sellable variant.', 422);
        }

        $data = $request->validate([
            'barcode' => ['required', 'string', 'max:80', Rule::unique('product_barcodes', 'barcode')->where('tenant_id', $tenant->id)],
            'type' => ['nullable', Rule::in(['ean13', 'upc', 'code128', 'internal'])],
            'is_primary' => ['nullable', 'boolean'],
        ]);

        if ($data['is_primary'] ?? false) {
            ProductBarcode::query()->where('variant_id', $variant->id)->update(['is_primary' => false]);
        }

        $barcode = ProductBarcode::create([
            'tenant_id' => $tenant->id,
            'variant_id' => $variant->id,
            'barcode' => $data['barcode'],
            'type' => $data['type'] ?? 'internal',
            'is_primary' => $data['is_primary'] ?? false,
        ]);

        $catalogue = $this->catalogueFor($tenant, $request->user()->id);
        $versions->publish($catalogue, $request->user(), 'manual', 'Barcode added to '.$product->name);

        $audit->log('product.barcode_added', $barcode, null, null, ['barcode' => $barcode->barcode], $tenant->id);

        return ApiResponse::success([
            'id' => $barcode->uuid,
            'barcode' => $barcode->barcode,
            'type' => $barcode->type,
            'is_primary' => $barcode->is_primary,
        ], 201);
    }

    public function removeBarcode(Request $request, Tenant $tenant, Product $product, ProductBarcode $barcode, CatalogueVersionService $versions, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);
        $this->assertBelongsToTenant($tenant, $barcode);

        if (! $product->variants()->whereKey($barcode->variant_id)->exists()) {
            abort(404);
        }

        $barcode->delete();

        $catalogue = $this->catalogueFor($tenant, $request->user()->id);
        $versions->publish($catalogue, $request->user(), 'manual', 'Barcode removed from '.$product->name);

        $audit->log('product.barcode_removed', $product, null, ['barcode' => $barcode->barcode], null, $tenant->id);

        return ApiResponse::success(['status' => 'removed']);
    }

    public function priceOverrides(Request $request, Tenant $tenant, Product $product): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $product);

        $overrides = ProductPriceOverride::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('product_variant_id', $product->variants()->pluck('id'))
            ->with(['variant:id,uuid,name', 'branch:id,uuid,name', 'terminal:id,uuid,name'])
            ->orderBy('id')
            ->get()
            ->map(fn (ProductPriceOverride $override): array => [
                'id' => $override->uuid,
                'variant_id' => $override->variant?->uuid,
                'variant_name' => $override->variant?->name,
                'target_type' => $override->target_type,
                'branch_id' => $override->branch?->uuid,
                'branch_name' => $override->branch?->name,
                'terminal_id' => $override->terminal?->uuid,
                'terminal_name' => $override->terminal?->name,
                'price' => (float) $override->price,
            ])
            ->values();

        return ApiResponse::success([
            'enabled' => $this->locationPricingEnabled($tenant),
            'overrides' => $overrides,
        ]);
    }

    public function storePriceOverride(
        Request $request,
        Tenant $tenant,
        Product $product,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);
        $this->assertLocationPricingEnabled($tenant);

        $data = $request->validate([
            'variant_id' => ['required', 'string', 'max:64'],
            'target_type' => ['required', Rule::in([ProductPriceOverride::TARGET_BRANCH, ProductPriceOverride::TARGET_TERMINAL])],
            'branch_id' => ['nullable', 'string', 'max:64', 'required_if:target_type,branch'],
            'terminal_id' => ['nullable', 'string', 'max:64', 'required_if:target_type,terminal'],
            'price' => ['required', 'numeric', 'gt:0', 'max:10000000'],
        ]);

        $variant = $product->variants()->where('uuid', $data['variant_id'])->first();
        if ($variant === null) {
            throw ValidationException::withMessages(['variant_id' => ['The selected variety does not belong to this product.']]);
        }

        $attributes = ['tenant_id' => $tenant->id, 'product_variant_id' => $variant->id];
        if ($data['target_type'] === ProductPriceOverride::TARGET_BRANCH) {
            $branch = Branch::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $data['branch_id'])
                ->where('status', 'active')
                ->first();
            if ($branch === null) {
                throw ValidationException::withMessages(['branch_id' => ['Select an active branch belonging to this business.']]);
            }
            $attributes['target_type'] = ProductPriceOverride::TARGET_BRANCH;
            $attributes['branch_id'] = $branch->id;
            $attributes['terminal_id'] = null;
        } else {
            $terminal = PosTerminal::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $data['terminal_id'])
                ->where('status', 'active')
                ->first();
            if ($terminal === null) {
                throw ValidationException::withMessages(['terminal_id' => ['Select an active terminal belonging to this business.']]);
            }
            $attributes['target_type'] = ProductPriceOverride::TARGET_TERMINAL;
            $attributes['terminal_id'] = $terminal->id;
            $attributes['branch_id'] = null;
        }

        $override = ProductPriceOverride::query()->updateOrCreate(
            $attributes,
            ['price' => round((float) $data['price'], 2), 'created_by' => $request->user()->id],
        );

        $audit->log('product.price_override_saved', $override, null, null, [
            'variant_id' => $variant->uuid,
            'target_type' => $override->target_type,
            'branch_id' => $override->branch?->uuid,
            'terminal_id' => $override->terminal?->uuid,
            'price' => (float) $override->price,
        ], $tenant->id);

        return ApiResponse::success([
            'id' => $override->uuid,
            'price' => (float) $override->price,
        ], $override->wasRecentlyCreated ? 201 : 200);
    }

    public function destroyPriceOverride(
        Request $request,
        Tenant $tenant,
        Product $product,
        ProductPriceOverride $override,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.update');
        $this->assertBelongsToTenant($tenant, $product);
        $this->assertBelongsToTenant($tenant, $override);

        if (! $product->variants()->whereKey($override->product_variant_id)->exists()) {
            abort(404);
        }

        $audit->log('product.price_override_removed', $override, 'Location price override removed.', [
            'price' => (float) $override->price,
            'target_type' => $override->target_type,
        ], null, $tenant->id);

        $override->delete();

        return ApiResponse::success(['status' => 'removed']);
    }

    /**
     * Location pricing unlocks once the business runs at least two active
     * branches and two active terminals — the setup where a per-location
     * price actually matters.
     */
    private function locationPricingEnabled(Tenant $tenant): bool
    {
        $activeBranches = Branch::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->count();
        if ($activeBranches < 2) {
            return false;
        }

        return PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->count() >= 2;
    }

    private function assertLocationPricingEnabled(Tenant $tenant): void
    {
        if (! $this->locationPricingEnabled($tenant)) {
            throw ValidationException::withMessages([
                'price_overrides' => ['Location pricing unlocks when the business has at least two active branches and two active terminals.'],
            ]);
        }
    }

    public function storeVariant(
        Request $request,
        Tenant $tenant,
        Product $product,
        UnitService $units,
        CatalogueVersionService $versions,
        AuditLogger $audit,
        BarcodeGenerator $barcodeGenerator,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'catalogue.create');
        $this->assertBelongsToTenant($tenant, $product);

        $data = $request->validate([
            'variant_name' => ['required', 'string', 'max:120'],
            'sku' => ['required', 'string', 'max:80', Rule::unique('product_variants', 'sku')->where('tenant_id', $tenant->id)],
            'base_unit' => ['nullable', 'string', 'max:20'],
            'packaging_unit' => ['nullable', 'string', 'max:20'],
            'packaging_factor' => ['nullable', 'numeric', 'gt:0'],
            'reorder_level' => ['nullable', 'numeric', 'min:0'],
            'cost_price' => ['nullable', 'numeric', 'min:0'],
            'selling_price' => ['required', 'numeric', 'gt:0'],
            'second_price' => ['nullable', 'numeric', 'gt:0'],
            'barcode' => ['nullable', 'string', 'max:80', Rule::unique('product_barcodes', 'barcode')->where('tenant_id', $tenant->id)],
            'barcode_type' => ['nullable', Rule::in(['ean13', 'upc', 'code128', 'internal'])],
            'generate_barcode' => ['nullable', 'boolean'],
        ]);

        if (! empty($data['packaging_unit']) && empty($data['packaging_factor'])) {
            throw ValidationException::withMessages([
                'packaging_factor' => ['Provide the number of base units in one packaging unit.'],
            ]);
        }

        $variant = DB::transaction(function () use ($data, $request, $tenant, $product, $units, $versions, $barcodeGenerator): ProductVariant {
            $baseUnit = $units->ensure($tenant->id, $data['base_unit'] ?? 'piece');
            $packagingUnit = ! empty($data['packaging_unit'])
                ? $units->ensure($tenant->id, $data['packaging_unit'])
                : null;
            $factor = $packagingUnit !== null ? (float) $data['packaging_factor'] : null;

            if ($packagingUnit !== null && $factor !== null) {
                UnitConversion::firstOrCreate(
                    [
                        'tenant_id' => $tenant->id,
                        'from_unit_id' => $packagingUnit->id,
                        'to_unit_id' => $baseUnit->id,
                    ],
                    ['factor' => $factor],
                );
            }

            $attributes = ['retail_price' => (float) $data['selling_price']];
            if (isset($data['cost_price'])) {
                $attributes['cost_price'] = (float) $data['cost_price'];
            }
            if (isset($data['second_price'])) {
                $attributes['second_price'] = round((float) $data['second_price'], 2);
            }

            $variant = ProductVariant::create([
                'tenant_id' => $tenant->id,
                'product_id' => $product->id,
                'name' => $data['variant_name'],
                'sku' => $data['sku'],
                'base_unit_id' => $baseUnit->id,
                'packaging_unit_id' => $packagingUnit?->id,
                'packaging_factor' => $factor,
                'reorder_level' => isset($data['reorder_level']) ? (float) $data['reorder_level'] : null,
                'attributes' => $attributes,
                'status' => $product->status === 'active' ? 'active' : 'inactive',
            ]);

            if (! empty($data['barcode'])) {
                ProductBarcode::create([
                    'tenant_id' => $tenant->id,
                    'variant_id' => $variant->id,
                    'barcode' => $data['barcode'],
                    'type' => $data['barcode_type'] ?? 'internal',
                    'is_primary' => $product->variants()->count() === 1,
                ]);
            } elseif ($data['generate_barcode'] ?? false) {
                $barcodeGenerator->generateForVariant($variant);
            }

            $catalogue = $this->catalogueFor($tenant, $request->user()->id);
            $versions->publish($catalogue, $request->user(), 'manual', 'Variant added to '.$product->name.': '.$variant->name);

            return $variant;
        });

        $audit->log('product.variant_created', $variant, null, null, [
            'product' => $product->name,
            'variant' => $variant->name,
            'sku' => $variant->sku,
        ], $tenant->id);

        return ApiResponse::success($this->payload(
            $product->fresh(['category', 'activities', 'variants.baseUnit', 'variants.packagingUnit', 'variants.barcodes']),
            $this->canViewCost($request, $tenant),
            true,
        ), 201);
    }

    /**
     * Catalogue pricing rules:
     * - A business with a single active branch sells each product at one price,
     *   so priced POS checkout options (extra selling prices) are rejected.
     * - Selling prices are editable after creation through product updates.
     */
    private function assertPricingRules(Tenant $tenant, array $data, ?Product $product = null): void
    {
        $pricedOptionSignature = function (array $options): array {
            return collect($options)
                ->filter(fn ($option): bool => is_array($option) && (float) ($option['price'] ?? 0) > 0)
                ->map(fn ($option): string => ($option['label'] ?? '').'|'.(float) $option['price'])
                ->sort()
                ->values()
                ->all();
        };

        $incomingPricedOptions = $pricedOptionSignature($data['pos_options'] ?? []);

        // On update, resubmitting the stored priced options unchanged is fine —
        // only newly introduced or changed prices are subject to the rule.
        if ($product !== null && $incomingPricedOptions !== []) {
            $storedPricedOptions = $pricedOptionSignature($product->pos_options ?? []);
            if ($incomingPricedOptions === $storedPricedOptions) {
                $incomingPricedOptions = [];
            }
        }

        if ($incomingPricedOptions !== []) {
            $activeBranches = Branch::query()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active')
                ->count();

            if ($activeBranches <= 1) {
                throw ValidationException::withMessages([
                    'pos_options' => ['Your business has one active branch, so each product can only have one selling price. Remove the option prices or add another branch.'],
                ]);
            }
        }

        if ($product === null) {
            return;
        }
    }

    private function syncActivityAssignments(
        ActivityCatalogueService $activityCatalogue,
        Product $product,
        Tenant $tenant,
        array $data,
    ): void {
        $settings = $data['activities'] ?? null;
        if ($settings === null && ! empty($data['activity_ids'])) {
            $settings = array_map(fn (string $id): array => ['id' => $id], $data['activity_ids']);
        }

        if ($settings !== null) {
            $activityCatalogue->syncProduct($product->fresh(), $tenant, $settings);
        } else {
            $activityCatalogue->autoLinkSingleActivity($product->fresh(), $tenant);
        }

        if (! empty($data['variant_prices'])) {
            $activityCatalogue->syncVariantPrices($product->fresh(), $tenant, $data['variant_prices']);
        }
    }

    private function payload(Product $product, bool $withCost, bool $detailed = false, ?array $stock = null): array
    {
        $variants = $product->variants->sortBy('id')->values();
        $primary = $variants->first();
        $barcodes = $primary?->barcodes ?? collect();
        $primaryBarcode = $barcodes->firstWhere('is_primary', true) ?? $barcodes->first();

        $payload = [
            'id' => $product->uuid,
            'name' => $product->name,
            'image_url' => $product->publicImageUrl(),
            'brand' => $product->brand,
            'category' => $product->category ? [
                'id' => $product->category->uuid,
                'name' => $product->category->name,
            ] : null,
            'description' => $product->description,
            'pos_options' => $product->pos_options ?? [],
            'status' => $product->status,
            'tracking_mode' => $product->tracking_mode,
            'supplier_ref' => $product->supplier_ref,
            'source_system' => $product->source_system,
            'sku' => $primary?->sku,
            'variant_name' => $primary?->name,
            'barcode' => $primaryBarcode?->barcode,
            'barcode_type' => $primaryBarcode?->type,
            'base_unit' => $primary?->baseUnit?->code,
            'packaging_unit' => $primary?->packagingUnit?->code,
            'packaging_factor' => $primary?->packaging_factor !== null ? (float) $primary->packaging_factor : null,
            'reorder_level' => $primary?->reorder_level !== null ? (float) $primary->reorder_level : null,
            'selling_price' => $this->configuredSellingPrice($primary),
            'second_price' => $this->configuredSecondPrice($primary),
            'activities' => $product->activities->map(fn ($activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'is_available' => (bool) $activity->pivot->is_available,
                'price_override' => $activity->pivot->price_override !== null
                    ? (float) $activity->pivot->price_override
                    : null,
                'pos_settings' => $activity->pivot->pos_settings !== null
                    ? json_decode((string) $activity->pivot->pos_settings, true)
                    : null,
                'sort_order' => (int) $activity->pivot->sort_order,
            ])->values()->all(),
            'variants_count' => $variants->count(),
            'created_at' => $product->created_at?->toIso8601String(),
            'updated_at' => $product->updated_at?->toIso8601String(),
        ];

        if ($withCost) {
            $payload['cost_price'] = $product->cost_price !== null ? (float) $product->cost_price : null;
            $payload['discount_percent'] = $product->discount_percent !== null ? (float) $product->discount_percent : 0.0;
            $payload['discount_amount'] = $product->discount_amount !== null ? (float) $product->discount_amount : null;
            $payload['max_discount_percent'] = $product->max_discount_percent !== null ? (float) $product->max_discount_percent : null;
            $payload['max_discount_amount'] = $product->max_discount_amount !== null ? (float) $product->max_discount_amount : null;
        }

        if ($stock !== null) {
            $payload['stock_on_hand'] = $stock['on_hand'];
            $payload['stock_reserved'] = $stock['reserved'];
        }

        if ($detailed) {
            $payload['barcodes'] = $barcodes->map(fn (ProductBarcode $barcode) => [
                'id' => $barcode->uuid,
                'barcode' => $barcode->barcode,
                'type' => $barcode->type,
                'is_primary' => $barcode->is_primary,
            ])->values();
            $payload['variant_activity_prices'] = $product->variantActivityPrices()
                ->with('activity:id,uuid,name')
                ->get()
                ->map(fn ($price): array => [
                    'activity_id' => $price->activity?->uuid,
                    'variant_id' => $variants->firstWhere('id', $price->product_variant_id)?->uuid,
                    'price' => (float) $price->price,
                ])->values()->all();
            $payload['variants'] = $variants->map(fn (ProductVariant $variant) => [
                'id' => $variant->uuid,
                'name' => $variant->name,
                'sku' => $variant->sku,
                'status' => $variant->status,
                'base_unit' => $variant->baseUnit?->code,
                'packaging_unit' => $variant->packagingUnit?->code,
                'packaging_factor' => $variant->packaging_factor !== null ? (float) $variant->packaging_factor : null,
                'reorder_level' => $variant->reorder_level !== null ? (float) $variant->reorder_level : null,
                'attributes' => (object) ($variant->attributes ?? []),
                'barcodes' => $variant->barcodes->map(fn (ProductBarcode $barcode) => [
                    'id' => $barcode->uuid,
                    'barcode' => $barcode->barcode,
                    'type' => $barcode->type,
                    'is_primary' => $barcode->is_primary,
                ])->values(),
            ])->values();
        }

        return $payload;
    }

    private function resolveCategory(Tenant $tenant, ?string $categoryId, ?string $categoryName): ?ProductCategory
    {
        if (! empty($categoryId)) {
            $category = ProductCategory::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $categoryId)
                ->first();

            if ($category === null) {
                throw ValidationException::withMessages(['category_id' => ['The selected category does not belong to this business.']]);
            }

            return $category;
        }

        $name = trim((string) $categoryName);
        if ($name === '') {
            return null;
        }

        return ProductCategory::firstOrCreate(
            ['tenant_id' => $tenant->id, 'name' => $name],
            ['status' => 'active'],
        );
    }

    private function canViewCost(Request $request, Tenant $tenant): bool
    {
        return $request->user()->hasPermission('catalogue.update', $tenant->id);
    }

    private function canViewStock(Request $request, Tenant $tenant): bool
    {
        return $request->user()->hasPermission('inventory.view', $tenant->id)
            || $request->user()->hasPermission('pos.sales.create', $tenant->id);
    }

    /**
     * @param  Collection<int, Product>  $products
     * @return Collection<int, array{on_hand: float, reserved: float}>
     */
    private function stockTotals(Collection $products): Collection
    {
        $variantIds = $products->flatMap(fn (Product $product) => $product->variants->pluck('id'));

        if ($variantIds->isEmpty()) {
            return collect();
        }

        return DB::table('inventory_balances')
            ->join('product_variants', 'product_variants.id', '=', 'inventory_balances.variant_id')
            ->whereIn('inventory_balances.variant_id', $variantIds)
            ->groupBy('product_variants.product_id')
            ->selectRaw('product_variants.product_id, COALESCE(SUM(inventory_balances.quantity), 0) as on_hand')
            ->selectRaw('COALESCE(SUM(inventory_balances.reserved_quantity), 0) as reserved')
            ->get()
            ->mapWithKeys(fn ($row): array => [
                (int) $row->product_id => [
                    'on_hand' => (float) $row->on_hand,
                    'reserved' => (float) $row->reserved,
                ],
            ]);
    }

    private function catalogueFor(Tenant $tenant, ?int $userId): Catalogue
    {
        $catalogue = Catalogue::query()->where('tenant_id', $tenant->id)->orderByDesc('id')->first();

        return $catalogue ?? Catalogue::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main catalogue',
            'status' => 'draft',
            'created_by' => $userId,
        ]);
    }

    private function configuredSellingPrice(?ProductVariant $variant): ?float
    {
        foreach (['retail_price', 'selling_price', 'unit_price', 'price'] as $key) {
            $price = $variant?->attributes[$key] ?? null;
            if (is_numeric($price) && is_finite((float) $price) && (float) $price > 0) {
                return round((float) $price, 2);
            }
        }

        return null;
    }

    private function configuredSecondPrice(?ProductVariant $variant): ?float
    {
        foreach (['second_price', 'second_selling_price'] as $key) {
            $price = $variant?->attributes[$key] ?? null;
            if (is_numeric($price) && is_finite((float) $price) && (float) $price > 0) {
                return round((float) $price, 2);
            }
        }

        return null;
    }
}
