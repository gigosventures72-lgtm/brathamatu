<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasOne;

class BusinessCapability extends Model
{
    use HasPublicId;

    protected $fillable = [
        'slug',
        'name',
        'description',
        'status',
        'risk_level',
        'metadata',
    ];

    protected function casts(): array
    {
        return ['metadata' => 'array'];
    }

    public function entitlement(): HasOne
    {
        return $this->hasOne(CapabilityEntitlement::class);
    }
}
