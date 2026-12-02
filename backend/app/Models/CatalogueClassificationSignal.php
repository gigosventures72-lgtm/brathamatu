<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class CatalogueClassificationSignal extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'product_id',
        'source',
        'signal_key',
        'value',
        'confidence',
        'evidence',
    ];

    protected function casts(): array
    {
        return [
            'confidence' => 'decimal:4',
            'evidence' => 'array',
        ];
    }
}
