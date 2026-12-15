<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Tenant extends Model
{
    use HasPublicId;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['requested_modules' => 'array'];
    }

    /**
     * @return array<int, string>
     */
    public function requestedModules(): array
    {
        return $this->requested_modules ?: ['stocktaking'];
    }

    public function hasRequestedModule(string $module): bool
    {
        return in_array($module, $this->requestedModules(), true);
    }

    public function members(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'tenant_memberships')
            ->withPivot(['status', 'joined_at'])
            ->withTimestamps();
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class);
    }

    public function tickets(): HasMany
    {
        return $this->hasMany(SupportTicket::class);
    }

    public function users(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'tenant_memberships')
            ->withPivot(['status', 'joined_at'])
            ->withTimestamps();
    }

    public function stockZones(): HasMany
    {
        return $this->hasMany(StockZone::class);
    }

    public function settings(): HasMany
    {
        return $this->hasMany(TenantSetting::class);
    }

    public function paymentSettings(): HasOne
    {
        return $this->hasOne(TenantPaymentSetting::class);
    }

    public function invitations(): HasMany
    {
        return $this->hasMany(Invitation::class);
    }

    public function branchScopes(): HasMany
    {
        return $this->hasMany(UserBranchScope::class);
    }

    public function branches(): HasMany
    {
        return $this->hasMany(Branch::class);
    }

    public function activities(): HasMany
    {
        return $this->hasMany(TenantActivity::class);
    }

    public function departments(): HasMany
    {
        return $this->hasMany(Department::class);
    }

    public function warehouses(): HasMany
    {
        return $this->hasMany(Warehouse::class);
    }

    public function stockLocations(): HasMany
    {
        return $this->hasMany(StockLocation::class);
    }

    public function scanSessions(): HasMany
    {
        return $this->hasMany(PhoneScanSession::class);
    }

    public function products(): HasMany
    {
        return $this->hasMany(Product::class);
    }

    public function catalogues(): HasMany
    {
        return $this->hasMany(Catalogue::class);
    }

    public function catalogueImports(): HasMany
    {
        return $this->hasMany(CatalogueImport::class);
    }

    public function dataImports(): HasMany
    {
        return $this->hasMany(DataImport::class);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(InventoryMovement::class);
    }

    public function cutoffs(): HasMany
    {
        return $this->hasMany(InventoryCutoff::class);
    }

    public function snapshots(): HasMany
    {
        return $this->hasMany(InventorySnapshot::class);
    }

    public function stocktakeJobs(): HasMany
    {
        return $this->hasMany(StocktakeJob::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/stocktake-jobs/{job}).
     */
    public function jobs(): HasMany
    {
        return $this->stocktakeJobs();
    }

    public function setting(string $key, mixed $default = null): mixed
    {
        $setting = $this->settings->firstWhere('key', $key);

        return $setting ? $setting->value : $default;
    }

    public function terminals(): HasMany
    {
        return $this->hasMany(PosTerminal::class);
    }

    public function shifts(): HasMany
    {
        return $this->hasMany(PosShift::class);
    }

    public function sales(): HasMany
    {
        return $this->hasMany(PosSale::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/customers/{customer}).
     */
    public function customers(): HasMany
    {
        return $this->hasMany(PosCustomer::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/suppliers/{supplier}).
     */
    public function suppliers(): HasMany
    {
        return $this->hasMany(PosSupplier::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/purchases/{purchase}).
     */
    public function purchases(): HasMany
    {
        return $this->hasMany(PosPurchase::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/cash-differences/{cashDifference}).
     */
    public function cashDifferences(): HasMany
    {
        return $this->hasMany(PosCashDifference::class);
    }

    public function marketplaceListings(): HasMany
    {
        return $this->hasMany(MarketplaceListing::class);
    }

    public function marketplaceOrders(): HasMany
    {
        return $this->hasMany(MarketplaceOrder::class);
    }

    public function deliveryZones(): HasMany
    {
        return $this->hasMany(DeliveryZone::class);
    }

    public function deliverers(): HasMany
    {
        return $this->hasMany(Deliverer::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/discount-requests/{discountRequest}).
     */
    public function discountRequests(): HasMany
    {
        return $this->hasMany(PosDiscountRequest::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/discount-policies/{discountPolicy}).
     */
    public function discountPolicies(): HasMany
    {
        return $this->hasMany(DiscountPolicy::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/pos/fraud-incidents/{fraudIncident}).
     */
    public function fraudIncidents(): HasMany
    {
        return $this->hasMany(PosFraudIncident::class);
    }

    /**
     * Named for nested route model binding (/tenants/{tenant}/catalogue-setup-requests/{setupRequest}).
     */
    public function setupRequests(): HasMany
    {
        return $this->hasMany(CatalogueSetupRequest::class);
    }

    /**
     * Referrals this tenant created for other businesses.
     */
    public function referralsMade(): HasMany
    {
        return $this->hasMany(TenantReferral::class, 'referrer_tenant_id');
    }

    /**
     * The referral that attributed this tenant to another business.
     */
    public function referralReceived(): HasOne
    {
        return $this->hasOne(TenantReferral::class, 'referred_tenant_id');
    }

    public function schedules(): HasMany
    {
        return $this->hasMany(StocktakeSchedule::class, 'tenant_id');
    }

    public function occurrences(): HasMany
    {
        return $this->hasMany(ScheduleOccurrence::class, 'tenant_id');
    }

    public function connections(): HasMany
    {
        return $this->hasMany(IntegrationConnection::class);
    }

    public function domains(): HasMany
    {
        return $this->hasMany(TenantDomain::class);
    }

    /**
     * Tenant-scoped routes bind {tenant:uuid}; workspace URLs also carry the
     * tenant slug as the first path segment, so slug values resolve here too.
     */
    public function resolveRouteBinding($value, $field = null): ?self
    {
        $tenant = parent::resolveRouteBinding($value, $field);
        if ($tenant !== null || $field !== 'uuid') {
            return $tenant;
        }

        $domain = TenantDomain::query()
            ->where('slug', strtolower((string) $value))
            ->where('status', 'allocated')
            ->first();

        return $domain?->tenant;
    }
}
