<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StocktakeCountProfileVersion extends Model
{
    use HasPublicId;

    protected $fillable = [
        'profile_id',
        'version',
        'status',
        'configuration',
        'changelog',
        'published_at',
    ];

    protected function casts(): array
    {
        return [
            'configuration' => 'array',
            'published_at' => 'datetime',
        ];
    }

    public function profile(): BelongsTo
    {
        return $this->belongsTo(StocktakeCountProfile::class, 'profile_id');
    }
}
