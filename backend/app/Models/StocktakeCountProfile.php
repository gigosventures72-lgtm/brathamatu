<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StocktakeCountProfile extends Model
{
    use HasPublicId;

    protected $fillable = [
        'key',
        'name',
        'description',
        'industry_category_key',
        'status',
    ];

    public function versions(): HasMany
    {
        return $this->hasMany(StocktakeCountProfileVersion::class, 'profile_id');
    }
}
