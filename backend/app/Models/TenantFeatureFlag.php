<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantFeatureFlag extends Model
{
    protected $fillable = [
        'tenant_id',
        'feature_flag_id',
        'enabled',
        'reason',
        'updated_by',
    ];

    protected function casts(): array
    {
        return ['enabled' => 'boolean'];
    }

    public function flag(): BelongsTo
    {
        return $this->belongsTo(FeatureFlag::class, 'feature_flag_id');
    }
}
