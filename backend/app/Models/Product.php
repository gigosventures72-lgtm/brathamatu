<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasManyThrough;
use Illuminate\Support\Facades\Storage;

class Product extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    /**
     * Maximum number of products a single tenant may hold.
     */
    public static function maxPerTenant(): int
    {
        return (int) config('catalogue.max_products_per_tenant', 30000);
    }

    protected function casts(): array
    {
        return [
            'cost_price' => 'decimal:2',
            'discount_percent' => 'decimal:2',
            'discount_amount' => 'decimal:2',
            'max_discount_percent' => 'decimal:2',
            'max_discount_amount' => 'decimal:2',
            'pos_options' => 'array',
        ];
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(ProductCategory::class, 'category_id');
    }

    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class);
    }

    public function barcodes(): HasManyThrough
    {
        return $this->hasManyThrough(ProductBarcode::class, ProductVariant::class, 'product_id', 'variant_id');
    }

    public function activities(): BelongsToMany
    {
        return $this->belongsToMany(TenantActivity::class, 'product_activities')
            ->withPivot(['tenant_id', 'is_available', 'price_override', 'pos_settings', 'sort_order'])
            ->withTimestamps();
    }

    public function variantActivityPrices(): HasManyThrough
    {
        return $this->hasManyThrough(
            ProductVariantActivityPrice::class,
            ProductVariant::class,
            'product_id',
            'product_variant_id',
        );
    }

    public function publicImageUrl(): ?string
    {
        return $this->image_path !== null
            ? Storage::disk('public')->url($this->image_path)
            : null;
    }
}
