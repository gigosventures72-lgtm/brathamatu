<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Department extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    public function activities(): BelongsToMany
    {
        return $this->belongsToMany(TenantActivity::class, 'department_activities')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }
}
