<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class StocktakeSettlementEvent extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'job_id',
        'entity_type',
        'entity_id',
        'event',
        'status',
        'currency',
        'amount',
        'actor_id',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'metadata' => 'array',
        ];
    }
}
