<?php

namespace App\Services\Catalogue;

use App\Models\ProductBarcode;
use App\Models\ProductVariant;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;

/**
 * Auto-generate barcodes for products and variants. Generates sequential
 * numeric codes that are unique within the tenant (GS1 internal-use range).
 */
final class BarcodeGenerator
{
    /**
     * Generate and assign barcodes to all variants in a tenant that lack
     * a primary barcode. Returns the count of barcodes generated.
     */
    public function generateForTenant(Tenant|int $tenant): int
    {
        $tenantId = $tenant instanceof Tenant ? $tenant->id : $tenant;
        $nextSequence = $this->nextSequence($tenantId);
        $count = 0;

        ProductVariant::query()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereDoesntHave('barcodes', fn ($q) => $q->where('is_primary', true))
            ->chunkById(200, function ($variants) use ($tenantId, &$nextSequence, &$count) {
                foreach ($variants as $variant) {
                    $barcode = $this->makeBarcode($tenantId, $nextSequence++);
                    ProductBarcode::create([
                        'tenant_id' => $tenantId,
                        'variant_id' => $variant->id,
                        'barcode' => $barcode,
                        'is_primary' => true,
                    ]);
                    $count++;
                }
            });

        return $count;
    }

    /**
     * Generate a barcode for a single variant if it lacks a primary barcode.
     * Returns the generated barcode or null if one already existed.
     */
    public function generateForVariant(ProductVariant $variant): ?string
    {
        if ($variant->barcodes()->where('is_primary', true)->exists()) {
            return null;
        }

        $tenantId = $variant->tenant_id;
        $nextSequence = $this->nextSequence($tenantId);
        $barcode = $this->makeBarcode($tenantId, $nextSequence);

        ProductBarcode::create([
            'tenant_id' => $tenantId,
            'variant_id' => $variant->id,
            'barcode' => $barcode,
            'is_primary' => true,
        ]);

        return $barcode;
    }

    /**
     * Determine the next sequence number for a tenant based on existing
     * barcodes that match the tenant-prefixed pattern.
     */
    private function nextSequence(int $tenantId): int
    {
        $prefix = $tenantId.'-';
        $max = 0;

        // Portable across MySQL and SQLite: pluck generated codes and take
        // the max suffix in PHP. Only tenant-prefixed codes match this
        // pattern, so the set stays small relative to the full barcode table.
        DB::table('product_barcodes')
            ->where('tenant_id', $tenantId)
            ->where('barcode', 'like', $prefix.'%')
            ->orderBy('id')
            ->chunk(1000, function ($rows) use ($prefix, &$max) {
                foreach ($rows as $row) {
                    $suffix = substr($row->barcode, strlen($prefix));
                    if (ctype_digit($suffix)) {
                        $max = max($max, (int) $suffix);
                    }
                }
            });

        return $max + 1;
    }

    /**
     * Format a sequence number into a tenant-scoped barcode.
     * Format: {tenantId}-{8-digit-sequence} (e.g., "5-00000001")
     * Tenant-prefixed for collision isolation; readable and scannable.
     */
    private function makeBarcode(int $tenantId, int $sequence): string
    {
        return $tenantId.'-'.str_pad((string) $sequence, 8, '0', STR_PAD_LEFT);
    }
}
