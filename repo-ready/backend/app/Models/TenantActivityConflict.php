<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantActivityConflict extends Model
{
    use HasPublicId;

    protected $fillable = [
        'tenant_id',
        'tenant_activity_id',
        'type',
        'status',
        'severity',
        'description',
        'context',
        'resolved_by',
        'resolved_at',
        'resolution',
    ];

    protected function casts(): array
    {
        return [
            'context' => 'array',
            'resolved_at' => 'datetime',
        ];
    }

    public function tenantActivity(): BelongsTo
    {
        return $this->belongsTo(TenantActivity::class, 'tenant_activity_id');
    }
}
