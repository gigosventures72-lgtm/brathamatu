<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class ConfigurationPackVersion extends Model
{
    use HasPublicId;

    protected $fillable = [
        'configuration_pack_id',
        'version',
        'status',
        'configuration',
        'changelog',
        'published_by',
        'published_at',
    ];

    protected function casts(): array
    {
        return [
            'configuration' => 'array',
            'published_at' => 'datetime',
        ];
    }

    public function pack(): BelongsTo
    {
        return $this->belongsTo(ConfigurationPack::class, 'configuration_pack_id');
    }

    public function capabilities(): BelongsToMany
    {
        return $this->belongsToMany(
            BusinessCapability::class,
            'configuration_pack_capabilities',
            'configuration_pack_version_id',
            'business_capability_id'
        )->withPivot('is_required')->withTimestamps();
    }

}
