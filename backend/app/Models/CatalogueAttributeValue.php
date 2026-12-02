<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CatalogueAttributeValue extends Model
{
    protected $fillable = [
        'tenant_id',
        'product_id',
        'variant_id',
        'attribute_definition_id',
        'value',
        'updated_by',
    ];

    protected function casts(): array
    {
        return ['value' => 'array'];
    }
}
