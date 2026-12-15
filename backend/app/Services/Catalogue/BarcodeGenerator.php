<?php

namespace App\Services\Catalogue;

use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductVariant;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;

/**
 * Auto-generate barcodes for products and variants. Generates sequential
 * EAN-13-compatible numeric codes that are unique within the tenant.
 */
final class BarcodeGenerator
{
    private const PREFIX = '2'; // Internal-use prefix (GS1 2xx range)
    private const MIN_LENGTH = 8;
    private const MAX_LENGTH = 13;

    /**
     * Generate and assign barcodes to all variants in a tenant that lack
     * a primary barcode. Returns the count of barcodes generated.
     */
    public function generateForTenant(Tenant $tenant): int
    {
        $nextSequence = $this->nextSequence($tenant);
        $count = 0;

        ProductVariant::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->whereDoesntHave('barcodes', fn ($q) => $q->where('is_primary', true))
            ->with('product')
            ->chunkById(200, function ($variants) use ($tenant, &$nextSequence, &$count) {
                foreach ($variants as $variant) {
                    $barcode = $this->makeBarcode($nextSequence++);
                    ProductBarcode::create([
                        'tenant_id' => $tenant->id,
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

        $nextSequence = $this->nextSequence($variant->tenant);
        $barcode = $this->makeBarcode($nextSequence);

        ProductBarcode::create([
            'tenant_id' => $variant->tenant_id,
            'variant_id' => $variant->id,
            'barcode' => $barcode,
            'is_primary' => true,
        ]);

        return $barcode;
    }

    /**
     * Determine the next sequence number for a tenant based on existing
     * barcodes. Formats as tenant-prefixed for isolation.
     */
    private function nextSequence(Tenant $tenant): int
    {
        $prefix = (string) $tenant->id;
        $max = (int) DB::table('product_barcodes')
            ->where('tenant_id', $tenant->id)
            ->where('barcode', 'like', "{$prefix}%")
            ->selectRaw('MAX(CAST(SUBSTRING(barcode, CHAR_LENGTH(?) + 1) AS UNSIGNED))', [$prefix])
            ->value('max') ?? 0;

        return $max + 1;
    }

    /**
     * Format a sequence number into a tenant-scoped EAN-13-compatible barcode.
     * Example: tenant_id=5, sequence=123 → "5000000000123" (8-digit numeric + prefix)
     */
    private function makeBarcode(int $sequence): string
    {
        $tenantId = (int) DB::selectOne('SELECT last_insert_id() as id')->id ?? 0;
        $prefix = (string) $tenantId;

        $body = str_pad((string) $sequence, self::MAX_LENGTH - 1, '0', STR_PAD_LEFT);
        $base = self::PREFIX . $prefix . $body;

        if (strlen($base) < self::MAX_LENGTH) {
            $base = str_pad($base, self::MAX_LENGTH, '0', STR_PAD_LEFT);
        }

        if (strlen($base) > self::MAX_LENGTH) {
            $base = substr($base, -self::MAX_LENGTH);
        }

        return $base;
    }
}
