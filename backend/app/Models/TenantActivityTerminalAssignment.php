<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantActivityTerminalAssignment extends Model
{
    protected $fillable = [
        'tenant_id',
        'tenant_activity_id',
        'pos_terminal_id',
        'status',
        'assigned_by',
    ];

    public function activity(): BelongsTo
    {
        return $this->belongsTo(TenantActivity::class, 'tenant_activity_id');
    }

    public function terminal(): BelongsTo
    {
        return $this->belongsTo(PosTerminal::class, 'pos_terminal_id');
    }
}
