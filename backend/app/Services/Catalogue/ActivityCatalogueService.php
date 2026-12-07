<?php

namespace App\Services\Catalogue;

use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\ProductVariantActivityPrice;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use App\Services\Tenancy\MemberAccessScope;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ActivityCatalogueService
{
    public function __construct(private readonly MemberAccessScope $memberScope) {}

    public function resolveActivity(Tenant $tenant, string $uuid, ?User $user = null): TenantActivity
    {
        $activity = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $uuid)
            ->where('status', 'active')
            ->first();

        if ($activity === null) {
            throw ValidationException::withMessages([
                'activity_ids' => ['One of the selected activities is not active for this business.'],
            ]);
        }

        if ($user !== null) {
            $this->memberScope->assertActivityAllowed($user, $tenant, $activity);
        }

        return $activity;
    }

    public function isAvailable(ProductVariant $variant, TenantActivity $activity): bool
    {
        $product = $variant->product;
        if ($product === null) {
            return false;
        }

        return $product->activities()
            ->where('tenant_activities.id', $activity->id)
            ->where('product_activities.is_available', true)
            ->exists();
    }

    public function assertAvailable(ProductVariant $variant, TenantActivity $activity): void
    {
        if (! $this->isAvailable($variant, $activity)) {
            throw ValidationException::withMessages([
                'items' => ["{$variant->product?->name} is not available in {$activity->name}."],
            ]);
        }
    }

    public function sellingPriceOverride(ProductVariant $variant, TenantActivity $activity): ?float
    {
        $variantPrice = ProductVariantActivityPrice::query()
            ->where('tenant_id', $variant->tenant_id)
            ->where('product_variant_id', $variant->id)
            ->where('tenant_activity_id', $activity->id)
            ->value('price');

        if ($variantPrice !== null && (float) $variantPrice > 0) {
            return round((float) $variantPrice, 2);
        }

        $productPrice = DB::table('product_activities')
            ->where('tenant_id', $variant->tenant_id)
            ->where('product_id', $variant->product_id)
            ->where('tenant_activity_id', $activity->id)
            ->value('price_override');

        if ($productPrice !== null && (float) $productPrice > 0) {
            return round((float) $productPrice, 2);
        }

        return null;
    }

    public function syncProduct(Product $product, Tenant $tenant, array $activities): void
    {
        $map = [];

        foreach ($activities as $setting) {
            $uuid = $setting['id'] ?? $setting['activity_id'] ?? null;
            if (! is_string($uuid) || $uuid === '') {
                throw ValidationException::withMessages([
                    'activities' => ['Each activity entry needs an activity id.'],
                ]);
            }

            $activity = $this->resolveActivity($tenant, $uuid);
            $map[$activity->id] = [
                'tenant_id' => $tenant->id,
                'is_available' => array_key_exists('is_available', $setting)
                    ? (bool) $setting['is_available']
                    : true,
                'price_override' => isset($setting['price_override']) && $setting['price_override'] !== ''
                    ? round((float) $setting['price_override'], 2)
                    : null,
                'pos_settings' => array_key_exists('pos_settings', $setting) && $setting['pos_settings'] !== null
                    ? json_encode($setting['pos_settings'], JSON_THROW_ON_ERROR)
                    : null,
                'sort_order' => (int) ($setting['sort_order'] ?? 0),
            ];
        }

        $product->activities()->sync($map);
        $this->autoLinkSingleActivity($product->fresh(), $tenant);
    }

    public function syncVariantPrices(Product $product, Tenant $tenant, array $prices): void
    {
        $variantIds = $product->variants()->pluck('id')->map(fn ($id): int => (int) $id)->all();

        foreach ($prices as $entry) {
            $activity = $this->resolveActivity($tenant, (string) ($entry['activity_id'] ?? ''));
            $variant = ProductVariant::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $entry['variant_id'] ?? '')
                ->whereIn('id', $variantIds)
                ->first();

            if ($variant === null) {
                throw ValidationException::withMessages([
                    'variant_prices' => ['Each price entry must reference a variant of this product.'],
                ]);
            }

            $price = round((float) ($entry['price'] ?? 0), 2);
            if ($price <= 0) {
                throw ValidationException::withMessages([
                    'variant_prices' => ['Activity prices must be greater than zero.'],
                ]);
            }

            ProductVariantActivityPrice::query()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'product_variant_id' => $variant->id,
                    'tenant_activity_id' => $activity->id,
                ],
                ['price' => $price],
            );
        }
    }

    /**
     * A tenant with one activity has an unambiguous catalogue: new products join it
     * automatically. Multi-activity tenants must configure product activities explicitly.
     */
    public function autoLinkSingleActivity(Product $product, Tenant $tenant): void
    {
        if ($product->activities()->exists()) {
            return;
        }

        $activityIds = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->pluck('id');

        if ($activityIds->count() !== 1) {
            return;
        }

        $product->activities()->attach((int) $activityIds->first(), [
            'tenant_id' => $tenant->id,
            'is_available' => true,
            'sort_order' => 0,
        ]);
    }
}
