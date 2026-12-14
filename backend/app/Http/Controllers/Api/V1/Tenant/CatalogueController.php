<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Catalogue;
use App\Models\CatalogueDeclaration;
use App\Models\CatalogueImport;
use App\Models\CatalogueInvoice;
use App\Models\CatalogueVersion;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Services\Catalogue\CatalogueImportProcessor;
use App\Services\Catalogue\CatalogueSpreadsheet;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogueController extends Controller
{
    use ChecksTenantAccess;

    public function summary(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');

        $catalogue = Catalogue::query()
            ->where('tenant_id', $tenant->id)
            ->with(['versions' => fn ($query) => $query->limit(10)])
            ->latest('id')
            ->first();

        $currentVersion = $catalogue?->currentVersion;
        $productCount = ProductVariant::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->count();

        $latestDeclaration = $catalogue
            ? CatalogueDeclaration::query()
                ->where('tenant_id', $tenant->id)
                ->where('catalogue_id', $catalogue->id)
                ->with('declaredBy')
                ->latest('accepted_at')
                ->first()
            : null;

        $invoice = $catalogue
            ? CatalogueInvoice::query()
                ->where('tenant_id', $tenant->id)
                ->where('catalogue_id', $catalogue->id)
                ->latest('id')
                ->first()
            : null;

        $latestImport = CatalogueImport::query()
            ->where('tenant_id', $tenant->id)
            ->latest('id')
            ->first();

        $confirmed = $catalogue?->confirmed_at !== null;
        $reasons = [];
        if ($catalogue === null || $currentVersion === null) {
            $reasons[] = 'Import or add products to create a catalogue version.';
        }
        if ($productCount === 0) {
            $reasons[] = 'Your catalogue has no active products.';
        }
        if ($latestImport !== null && in_array($latestImport->status, ['queued', 'processing'], true)) {
            $reasons[] = 'An import is still being processed.';
        }

        return ApiResponse::success([
            'id' => $catalogue?->uuid,
            'name' => $catalogue?->name ?? 'Main catalogue',
            'status' => $catalogue?->status ?? 'draft',
            'confirmed' => $confirmed,
            'confirmed_at' => $catalogue?->confirmed_at?->toIso8601String(),
            'current_version' => $currentVersion ? $this->versionPayload($currentVersion) : null,
            'versions' => $catalogue
                ? $catalogue->versions->map(fn (CatalogueVersion $version) => $this->versionPayload($version))->values()
                : [],
            'product_count' => $productCount,
            'categories_count' => ProductCategory::query()->where('tenant_id', $tenant->id)->count(),
            'barcodes_count' => ProductBarcode::query()->where('tenant_id', $tenant->id)->count(),
            'latest_import' => $latestImport ? $this->importSummary($latestImport) : null,
            'latest_declaration' => $latestDeclaration ? $this->declarationPayload($latestDeclaration) : null,
            'invoice' => $invoice ? $this->invoicePayload($invoice) : null,
            'readiness' => [
                'has_catalogue' => $catalogue !== null && $currentVersion !== null,
                'has_products' => $productCount > 0,
                'confirmed' => $confirmed,
                'ready' => $catalogue !== null && $currentVersion !== null && $productCount > 0,
                'reasons' => $reasons,
            ],
        ]);
    }

    public function export(
        Request $request,
        Tenant $tenant,
        CatalogueSpreadsheet $spreadsheet,
    ): StreamedResponse {
        $this->assertCan($request, $tenant, 'catalogue.export');

        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', Rule::in(['active', 'inactive', 'discontinued'])],
            'category' => ['nullable', 'string', 'max:120'],
        ]);

        $fields = array_keys(CatalogueImportProcessor::CANONICAL_FIELDS);
        $user = $request->user();
        $withCost = $user->hasPermission('catalogue.update', $tenant->id);
        if (! $withCost) {
            $fields = array_values(array_diff($fields, ['cost_price']));
        }
        $withStock = $user->hasPermission('inventory.view', $tenant->id)
            || $user->hasPermission('pos.sales.create', $tenant->id);
        if (! $withStock) {
            $fields = array_values(array_diff($fields, ['quantity']));
        }

        $headers = array_map(
            fn (string $field): string => CatalogueImportProcessor::CANONICAL_FIELDS[$field],
            $fields,
        );
        $path = $spreadsheet->createWorkbook(
            'Catalogue Export',
            $headers,
            $this->exportRows($tenant, $fields, $filters),
        );

        return $spreadsheet->download($path, 'catalogue-export.xlsx');
    }

    public function versions(Request $request, Tenant $tenant, Catalogue $catalogue): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $catalogue);

        $versions = CatalogueVersion::query()
            ->where('tenant_id', $tenant->id)
            ->where('catalogue_id', $catalogue->id)
            ->orderByDesc('version_number')
            ->limit(50)
            ->get();

        return ApiResponse::success($versions->map(fn (CatalogueVersion $version) => $this->versionPayload($version))->values());
    }

    public function declarations(Request $request, Tenant $tenant, Catalogue $catalogue): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        $this->assertBelongsToTenant($tenant, $catalogue);

        $declarations = CatalogueDeclaration::query()
            ->where('tenant_id', $tenant->id)
            ->where('catalogue_id', $catalogue->id)
            ->with('declaredBy')
            ->orderByDesc('accepted_at')
            ->get();

        return ApiResponse::success($declarations->map(fn (CatalogueDeclaration $declaration) => $this->declarationPayload($declaration))->values());
    }

    /**
     * @param  array<int, string>  $fields
     * @param  array{search?: string, status?: string, category?: string}  $filters
     * @return \Generator<int, array<int, scalar|null>>
     */
    private function exportRows(Tenant $tenant, array $fields, array $filters = []): \Generator
    {
        $lastId = 0;
        do {
            $products = Product::query()
                ->where('tenant_id', $tenant->id)
                ->where('id', '>', $lastId)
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
                ->when($filters['category'] ?? null, function ($query, $category): void {
                    $query->whereHas('category', fn ($inner) => $inner->where('uuid', $category)->orWhere('name', $category));
                })
                ->with([
                    'category.parent',
                    'variants.baseUnit',
                    'variants.packagingUnit',
                    'variants.barcodes',
                ])
                ->orderBy('id')
                ->limit(200)
                ->get();

            $stockByVariant = DB::table('inventory_balances')
                ->whereIn('variant_id', $products->flatMap->variants->pluck('id'))
                ->groupBy('variant_id')
                ->selectRaw('variant_id, COALESCE(SUM(quantity), 0) as on_hand')
                ->pluck('on_hand', 'variant_id');

            foreach ($products as $product) {
                $variants = $product->variants->sortBy('id');
                if ($variants->isEmpty()) {
                    yield $this->exportProductRow($product, null, $fields, $stockByVariant);

                    continue;
                }

                foreach ($variants as $variant) {
                    yield $this->exportProductRow($product, $variant, $fields, $stockByVariant);
                }
            }

            $lastId = (int) $products->last()?->id;
        } while ($products->isNotEmpty());
    }

    /**
     * @param  array<int, string>  $fields
     * @return array<int, scalar|null>
     */
    private function exportProductRow(Product $product, ?ProductVariant $variant, array $fields, ?Collection $stockByVariant = null): array
    {
        $category = $product->category;
        $barcode = $variant?->barcodes
            ->sort(fn (ProductBarcode $first, ProductBarcode $second): int => (
                ((int) $second->is_primary <=> (int) $first->is_primary)
                ?: ($first->id <=> $second->id)
            ))
            ->first();
        $values = [
            'name' => $product->name,
            'variant_name' => $variant?->name,
            'sku' => $variant?->sku,
            'barcode' => $barcode?->barcode,
            'barcode_type' => $barcode?->type,
            'brand' => $product->brand,
            'category' => $category?->parent?->name ?? $category?->name,
            'subcategory' => $category?->parent ? $category->name : null,
            'description' => $product->description,
            'unit' => $variant?->baseUnit?->code,
            'packaging_unit' => $variant?->packagingUnit?->code,
            'packaging_factor' => $variant?->packaging_factor,
            'tracking_mode' => $product->tracking_mode,
            'status' => $product->status,
            'supplier_ref' => $product->supplier_ref,
            'cost_price' => $product->cost_price,
            'selling_price' => $this->variantSellingPrice($variant),
            'quantity' => $variant !== null ? (float) ($stockByVariant?->get($variant->id) ?? 0) : null,
        ];

        return array_values(array_intersect_key($values, array_flip($fields)));
    }

    private function variantSellingPrice(?ProductVariant $variant): ?float
    {
        foreach (['retail_price', 'selling_price', 'unit_price', 'price'] as $key) {
            $price = $variant?->attributes[$key] ?? null;
            if (is_numeric($price) && (float) $price > 0) {
                return round((float) $price, 2);
            }
        }

        return null;
    }

    private function versionPayload(CatalogueVersion $version): array
    {
        return [
            'id' => $version->uuid,
            'version_number' => $version->version_number,
            'status' => $version->status,
            'product_count' => $version->product_count,
            'source' => $version->source,
            'notes' => $version->notes,
            'created_at' => $version->created_at?->toIso8601String(),
        ];
    }

    private function importSummary(CatalogueImport $import): array
    {
        return [
            'id' => $import->uuid,
            'original_name' => $import->original_name,
            'status' => $import->status,
            'total_rows' => (int) ($import->total_rows ?? 0),
            'valid_rows' => (int) ($import->valid_rows ?? 0),
            'error_rows' => (int) ($import->error_rows ?? 0),
            'duplicate_rows' => (int) ($import->duplicate_rows ?? 0),
            'created_at' => $import->created_at?->toIso8601String(),
        ];
    }

    private function declarationPayload(CatalogueDeclaration $declaration): array
    {
        return [
            'id' => $declaration->uuid,
            'declaration_version' => $declaration->declaration_version,
            'declaration_text' => $declaration->declaration_text,
            'exceptions' => $declaration->exceptions,
            'accepted_at' => $declaration->accepted_at?->toIso8601String(),
            'declared_by' => $declaration->declaredBy?->name,
            'version_number' => $declaration->version?->version_number,
            'ip_address' => $declaration->ip_address,
        ];
    }

    private function invoicePayload(CatalogueInvoice $invoice): array
    {
        return [
            'id' => $invoice->uuid,
            'number' => $invoice->number,
            'product_count' => $invoice->product_count,
            'subtotal' => (float) $invoice->subtotal,
            'tax' => (float) $invoice->tax,
            'total' => (float) $invoice->total,
            'currency' => $invoice->currency,
            'status' => $invoice->status,
            'issued_at' => $invoice->issued_at?->toIso8601String(),
        ];
    }
}
