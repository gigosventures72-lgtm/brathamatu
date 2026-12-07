<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class TenantActivity extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['is_primary' => 'boolean'];
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(IndustryCategory::class, 'industry_category_id');
    }

    public function branches(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'branch_activities')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function departments(): BelongsToMany
    {
        return $this->belongsToMany(Department::class, 'department_activities')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function products(): BelongsToMany
    {
        return $this->belongsToMany(Product::class, 'product_activities')
            ->withPivot(['tenant_id', 'is_available', 'price_override', 'pos_settings', 'sort_order'])
            ->withTimestamps();
    }

    public function terminals(): BelongsToMany
    {
        return $this->belongsToMany(PosTerminal::class, 'tenant_activity_terminal_assignments', 'tenant_activity_id', 'pos_terminal_id')
            ->withPivot(['tenant_id', 'status', 'assigned_by'])
            ->withTimestamps();
    }

    public function variantPrices(): HasMany
    {
        return $this->hasMany(ProductVariantActivityPrice::class);
    }
}
