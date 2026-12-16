<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class InventoryBalance extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'quantity' => 'decimal:3',
            'reserved_quantity' => 'decimal:3',
            'last_movement_at' => 'datetime',
        ];
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class, 'variant_id');
    }

    public function location(): BelongsTo
    {
        return $this->belongsTo(StockLocation::class, 'stock_location_id');
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(InventoryBatch::class, 'batch_id');
    }

    /**
     * Apply a signed quantity delta to a balance row, safe under concurrent
     * writers. Must be called inside a database transaction: the row is
     * locked FOR UPDATE so simultaneous movements on the same
     * location/variant/batch serialise instead of losing updates, and
     * insertOrIgnore avoids duplicate-key failures when two transactions
     * create the balance row at the same time.
     */
    public static function adjust(
        int $tenantId,
        int $stockLocationId,
        int $variantId,
        string $batchKey,
        ?int $branchId,
        ?int $batchId,
        float $delta,
        \DateTimeInterface $occurredAt,
    ): self {
        $key = [
            'tenant_id' => $tenantId,
            'stock_location_id' => $stockLocationId,
            'variant_id' => $variantId,
            'batch_key' => $batchKey,
        ];

        $now = now();
        static::query()->insertOrIgnore($key + [
            'uuid' => (string) Str::ulid(),
            'branch_id' => $branchId,
            'batch_id' => $batchId,
            'quantity' => 0,
            'reserved_quantity' => 0,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        /** @var self $balance */
        $balance = static::query()->where($key)->lockForUpdate()->firstOrFail();
        $balance->quantity = (float) $balance->quantity + $delta;
        $balance->last_movement_at = $occurredAt;
        if ($balance->batch_id === null && $batchId !== null) {
            $balance->batch_id = $batchId;
        }
        $balance->save();

        return $balance;
    }
}
