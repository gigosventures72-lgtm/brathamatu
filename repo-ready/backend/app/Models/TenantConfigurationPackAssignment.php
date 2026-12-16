<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantConfigurationPackAssignment extends Model
{
    protected $fillable = [
        'tenant_id',
        'tenant_activity_id',
        'configuration_pack_id',
        'configuration_pack_version_id',
        'priority',
        'status',
        'assigned_by',
    ];

    public function activity(): BelongsTo
    {
        return $this->belongsTo(TenantActivity::class, 'tenant_activity_id');
    }

    public function packVersion(): BelongsTo
    {
        return $this->belongsTo(ConfigurationPackVersion::class, 'configuration_pack_version_id');
    }
}
