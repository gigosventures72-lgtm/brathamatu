<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class CatalogueAttributeDefinition extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'key',
        'label',
        'value_type',
        'allowed_values',
        'required',
        'status',
    ];

    protected function casts(): array
    {
        return [
            'allowed_values' => 'array',
            'required' => 'boolean',
        ];
    }
}
