<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ConfigurationVersion extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'scope_type',
        'scope_id',
        'scope_key',
        'version',
        'snapshot',
        'source_pack_version_id',
        'rollback_of_version_id',
        'created_by',
        'reason',
    ];

    protected function casts(): array
    {
        return ['snapshot' => 'array'];
    }

    public function rollbackOf(): BelongsTo
    {
        return $this->belongsTo(self::class, 'rollback_of_version_id');
    }
}
