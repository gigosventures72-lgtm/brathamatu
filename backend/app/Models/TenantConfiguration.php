<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantConfiguration extends Model
{
    protected $fillable = [
        'tenant_id',
        'scope_type',
        'scope_id',
        'scope_key',
        'configuration_key',
        'value',
        'configuration_version_id',
        'updated_by',
    ];

    protected function casts(): array
    {
        return ['value' => 'array'];
    }

    public function version(): BelongsTo
    {
        return $this->belongsTo(ConfigurationVersion::class, 'configuration_version_id');
    }
}
