<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasPublicId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

class Invitation extends Model
{
    use BelongsToTenant, HasPublicId;

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'accepted_at' => 'datetime',
            'permissions' => 'array',
            'discount_limit_percent' => 'decimal:2',
        ];
    }

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function branchScopes(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'invitation_branch_scopes')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function activityScopes(): BelongsToMany
    {
        return $this->belongsToMany(TenantActivity::class, 'invitation_activity_scopes')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function departmentScopes(): BelongsToMany
    {
        return $this->belongsToMany(Department::class, 'invitation_department_scopes')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function terminalScopes(): BelongsToMany
    {
        return $this->belongsToMany(PosTerminal::class, 'invitation_terminal_scopes', 'invitation_id', 'pos_terminal_id')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function inviter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by');
    }

    public function isPending(): bool
    {
        return $this->status === 'pending' && $this->expires_at->isFuture();
    }

    public static function findByToken(string $token): ?self
    {
        return self::where('token_hash', hash('sha256', $token))->first();
    }
}
