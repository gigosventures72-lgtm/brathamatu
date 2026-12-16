<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class FeatureFlag extends Model
{
    use HasPublicId;

    protected $fillable = [
        'key',
        'name',
        'description',
        'enabled',
        'rollout_percent',
        'risk_level',
        'is_active',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'enabled' => 'boolean',
            'rollout_percent' => 'integer',
            'is_active' => 'boolean',
        ];
    }

    public function tenantOverrides(): HasMany
    {
        return $this->hasMany(TenantFeatureFlag::class);
    }
}
