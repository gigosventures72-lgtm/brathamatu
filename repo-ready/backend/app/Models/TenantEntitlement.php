<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantEntitlement extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'capability_entitlement_id',
        'status',
        'value',
        'limits',
        'starts_at',
        'ends_at',
        'reason',
        'granted_by',
    ];

    protected function casts(): array
    {
        return [
            'value' => 'array',
            'limits' => 'array',
            'starts_at' => 'datetime',
            'ends_at' => 'datetime',
        ];
    }

    public function entitlement(): BelongsTo
    {
        return $this->belongsTo(CapabilityEntitlement::class, 'capability_entitlement_id');
    }
}
