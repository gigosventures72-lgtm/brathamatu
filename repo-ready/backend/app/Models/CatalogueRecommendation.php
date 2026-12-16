<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CatalogueRecommendation extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'product_id',
        'type',
        'status',
        'risk_level',
        'title',
        'explanation',
        'proposed_changes',
        'evidence',
        'source',
        'requested_by',
        'reviewed_by',
        'reviewed_at',
        'decision_reason',
    ];

    protected function casts(): array
    {
        return [
            'proposed_changes' => 'array',
            'evidence' => 'array',
            'reviewed_at' => 'datetime',
        ];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
