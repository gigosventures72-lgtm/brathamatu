<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;

class ConfigurationRule extends Model
{
    use HasPublicId;

    protected $fillable = [
        'key',
        'name',
        'value_type',
        'allowed_scopes',
        'risk_level',
        'auto_apply',
        'validation',
        'is_system',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'allowed_scopes' => 'array',
            'auto_apply' => 'boolean',
            'validation' => 'array',
            'is_system' => 'boolean',
            'is_active' => 'boolean',
        ];
    }
}
