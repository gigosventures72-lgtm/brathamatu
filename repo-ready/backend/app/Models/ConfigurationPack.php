<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ConfigurationPack extends Model
{
    use HasPublicId;

    protected $fillable = [
        'slug',
        'name',
        'description',
        'industry_category_key',
        'status',
        'created_by',
    ];

    public function versions(): HasMany
    {
        return $this->hasMany(ConfigurationPackVersion::class);
    }
}
