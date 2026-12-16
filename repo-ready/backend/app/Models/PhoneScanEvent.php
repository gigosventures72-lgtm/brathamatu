<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PhoneScanEvent extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = [];

    public function session(): BelongsTo
    {
        return $this->belongsTo(PhoneScanSession::class, 'session_id');
    }
}
