<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CatalogueSetupRequest extends Model
{
    use BelongsToTenant, HasPublicId;

    public const STATUSES = [
        'submitted',
        'quoted',
        'awaiting_payment',
        'payment_submitted',
        'paid',
        'in_progress',
        'completed',
        'rejected',
        'cancelled',
    ];

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'estimated_items' => 'integer',
            'quoted_price' => 'decimal:2',
            'quoted_setup_hours' => 'integer',
            'quote_issued_at' => 'datetime',
            'accepted_at' => 'datetime',
            'payment_submitted_at' => 'datetime',
            'paid_at' => 'datetime',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'rejected_at' => 'datetime',
            'cancelled_at' => 'datetime',
        ];
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function requestedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function quoteIssuedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'quote_issued_by');
    }

    public function paidBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'paid_by');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(CatalogueSetupDocument::class)->orderBy('id');
    }
}
