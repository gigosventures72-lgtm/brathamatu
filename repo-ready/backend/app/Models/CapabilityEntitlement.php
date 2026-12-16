<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CapabilityEntitlement extends Model
{
    use HasPublicId;

    protected $fillable = [
        'business_capability_id',
        'key',
        'value_type',
        'unit',
        'description',
    ];

    public function capability(): BelongsTo
    {
        return $this->belongsTo(BusinessCapability::class, 'business_capability_id');
    }
}
