<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StocktakeJobCountProfile extends Model
{
    protected $fillable = [
        'job_id',
        'profile_id',
        'profile_version_id',
        'snapshot',
        'cutoff_at',
        'created_by',
    ];

    protected function casts(): array
    {
        return [
            'snapshot' => 'array',
            'cutoff_at' => 'datetime',
        ];
    }

    public function profile(): BelongsTo
    {
        return $this->belongsTo(StocktakeCountProfile::class, 'profile_id');
    }

    public function version(): BelongsTo
    {
        return $this->belongsTo(StocktakeCountProfileVersion::class, 'profile_version_id');
    }
}
