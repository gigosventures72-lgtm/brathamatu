<?php

namespace App\Models;

use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

class AgentReferral extends Model
{
    use HasPublicId;

    public const STATUS_SIGNED_UP = 'signed_up';

    public const STATUS_REWARDED = 'rewarded';

    public const STATUS_VOIDED = 'voided';

    protected $guarded = [];

    public function agent(): BelongsTo
    {
        return $this->belongsTo(AgentProfile::class, 'agent_profile_id');
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function earning(): HasOne
    {
        return $this->hasOne(AgentEarning::class, 'agent_referral_id');
    }
}
