<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ConfigurationChangeLog extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'entity_type',
        'scope_type',
        'scope_id',
        'scope_key',
        'status',
        'risk_level',
        'before',
        'after',
        'reason',
        'requested_by',
        'approved_by',
        'reviewed_at',
        'decision_reason',
        'applied_version_id',
        'rollback_of_version_id',
        'configuration_pack_version_id',
        'feature_flag_id',
    ];

    protected function casts(): array
    {
        return [
            'before' => 'array',
            'after' => 'array',
            'reviewed_at' => 'datetime',
        ];
    }

    public function appliedVersion(): BelongsTo
    {
        return $this->belongsTo(ConfigurationVersion::class, 'applied_version_id');
    }
}
