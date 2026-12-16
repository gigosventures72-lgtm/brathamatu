<?php

namespace App\Models;

use App\Mail\PasswordResetMail;
use App\Services\Email\TransactionalEmailService;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'email', 'password'])]
#[Hidden(['password', 'remember_token', 'mfa_secret', 'mfa_recovery_codes'])]
class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    protected static function booted(): void
    {
        static::creating(function (User $user): void {
            $user->uuid ??= (string) Str::ulid();
        });
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'mfa_enabled_at' => 'datetime',
            'mfa_recovery_codes' => 'array',
            'password' => 'hashed',
        ];
    }

    /**
     * Send the password reset notification through the tracked transactional
     * email pipeline so delivery is logged and retryable like other mail.
     */
    public function sendPasswordResetNotification($token): void
    {
        $expiresInMinutes = (int) config('auth.passwords.users.expire', 60);
        $frontendUrl = rtrim((string) env('FRONTEND_URL', config('app.url')), '/');
        $resetUrl = $frontendUrl.'/reset-password?token='.urlencode((string) $token)
            .'&email='.urlencode((string) $this->email);

        app(TransactionalEmailService::class)->queue(
            new PasswordResetMail((string) $this->name, $resetUrl, $expiresInMinutes),
            (string) $this->email,
            'auth.password_reset',
            [
                'recipient_name' => (string) $this->name,
                'reset_url' => $resetUrl,
                'expires_in_minutes' => $expiresInMinutes,
            ],
            now()->addMinutes($expiresInMinutes),
        );
    }

    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class, 'user_roles')
            ->withPivot('tenant_id')
            ->withTimestamps();
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class);
    }

    public function stockTakerProfile(): HasOne
    {
        return $this->hasOne(StockTakerProfile::class);
    }

    public function agentProfile(): HasOne
    {
        return $this->hasOne(AgentProfile::class);
    }

    public function branchScopes(): HasMany
    {
        return $this->hasMany(UserBranchScope::class);
    }

    public function activityScopes(): HasMany
    {
        return $this->hasMany(UserActivityScope::class);
    }

    public function departmentScopes(): HasMany
    {
        return $this->hasMany(UserDepartmentScope::class);
    }

    public function terminalScopes(): HasMany
    {
        return $this->hasMany(UserTerminalScope::class);
    }

    /**
     * Null means unscoped (all tenant branches); otherwise the allowed branch IDs.
     *
     * @return list<int>|null
     */
    public function branchScopeIds(int $tenantId): ?array
    {
        $ids = $this->branchScopes()
            ->where('tenant_id', $tenantId)
            ->pluck('branch_id')
            ->all();

        return $ids === [] ? null : $ids;
    }

    /**
     * Null means unscoped (all tenant terminals); otherwise the allowed
     * pos_terminal IDs for this tenant.
     *
     * @return list<int>|null
     */
    public function terminalScopeIds(int $tenantId): ?array
    {
        $ids = $this->terminalScopes()
            ->where('tenant_id', $tenantId)
            ->pluck('pos_terminal_id')
            ->all();

        return $ids === [] ? null : $ids;
    }

    /**
     * The branch the user pinned through the workspace switcher, or null for
     * "all branches". A deactivated branch falls back to the unscoped view.
     */
    public function activeBranchId(int $tenantId): ?int
    {
        return $this->memberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereHas('activeBranch', fn ($query) => $query->where('status', 'active'))
            ->value('active_branch_id');
    }

    public function activeTenants(): Collection
    {
        return Tenant::whereIn('id', $this->memberships()->where('status', 'active')->pluck('tenant_id'))->get();
    }

    public function isMemberOf(Tenant $tenant): bool
    {
        return $this->memberships()->where('tenant_id', $tenant->id)->where('status', 'active')->exists();
    }

    public function isPlatformAdmin(): bool
    {
        return $this->roles()->where('slug', 'super-admin')->whereNull('user_roles.tenant_id')->exists();
    }

    public function hasPlatformRole(string $slug): bool
    {
        return $this->roles()->where('slug', $slug)->whereNull('user_roles.tenant_id')->exists();
    }

    /**
     * Effective permission slugs, optionally scoped to a tenant.
     * Platform roles apply globally; tenant roles only within their tenant.
     */
    public function permissionSlugs(?int $tenantId = null): Collection
    {
        $roleIds = $this->roles()
            ->where(function ($q) use ($tenantId): void {
                $q->whereNull('user_roles.tenant_id');
                if ($tenantId !== null) {
                    $q->orWhere('user_roles.tenant_id', $tenantId);
                }
            })
            ->pluck('roles.id');

        $granted = Permission::whereIn('id', function ($q) use ($roleIds): void {
            $q->select('permission_id')->from('role_permissions')->whereIn('role_id', $roleIds);
        })->pluck('slug');

        $overrides = UserPermissionOverride::where('user_id', $this->id)
            ->where(function ($q) use ($tenantId): void {
                $q->whereNull('tenant_id');
                if ($tenantId !== null) {
                    $q->orWhere('tenant_id', $tenantId);
                }
            })
            ->with('permission')
            ->get();

        $granted = $granted->merge(
            $overrides->where('effect', 'grant')->map(fn ($o) => $o->permission->slug)
        )->unique()->values();

        $denied = $overrides->where('effect', 'deny')->map(fn ($o) => $o->permission->slug);

        return $granted->reject(fn ($slug) => $denied->contains($slug))->values();
    }

    public function hasPermission(string $slug, ?int $tenantId = null): bool
    {
        if ($this->isPlatformAdmin()) {
            return true;
        }

        return $this->permissionSlugs($tenantId)->contains($slug);
    }

    public function assignRole(string $slug, ?int $tenantId = null): void
    {
        $role = Role::where('slug', $slug)->firstOrFail();
        $this->roles()->syncWithoutDetaching([$role->id => ['tenant_id' => $tenantId]]);
    }
}
