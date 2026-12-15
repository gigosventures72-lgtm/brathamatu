<?php

namespace App\Http\Resources;

use App\Models\Branch;
use App\Models\Permission;
use App\Models\User;
use App\Services\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin User
 */
final class UserResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $tenantContext = app(TenantContext::class);

        $roles = $this->roles()->get();
        $memberships = $this->memberships()
            ->with(['tenant', 'activeBranch'])
            ->where('status', 'active')
            ->get();

        $currentTenant = $tenantContext->tenant()
            ?? ($memberships->count() === 1 ? $memberships->first()->tenant : null);
        $currentTenantId = $currentTenant?->id;
        $portalType = $currentTenantId === null ? null : $roles
            ->first(fn ($role) => $role->pivot->tenant_id === $currentTenantId
                && in_array($role->slug, ['customer-portal', 'supplier-portal'], true))
            ?->slug;
        $portalType = $portalType === 'customer-portal' ? 'customer' : ($portalType === 'supplier-portal' ? 'supplier' : null);

        $currentMembership = $currentTenantId === null
            ? null
            : $memberships->firstWhere('tenant_id', $currentTenantId);

        $branches = collect();
        if ($currentTenantId !== null) {
            $scopeIds = $this->branchScopeIds($currentTenantId);
            $branches = Branch::query()
                ->where('tenant_id', $currentTenantId)
                ->where('status', 'active')
                ->when($scopeIds !== null, fn ($query) => $query->whereIn('id', $scopeIds))
                ->orderBy('name')
                ->get(['id', 'uuid', 'name', 'code', 'is_default']);
        }

        $tenants = $memberships
            ->map(fn ($membership) => [
                'id' => $membership->tenant->uuid,
                'name' => $membership->tenant->name,
                'status' => $membership->tenant->status,
                'operating_mode' => $membership->tenant->operating_mode,
                'roles' => $this->roles()
                    ->wherePivot('tenant_id', $membership->tenant_id)
                    ->pluck('slug')
                    ->values(),
            ])
            ->values();

        return [
            'id' => $this->uuid,
            'name' => $this->name,
            'email' => $this->email,
            'email_verified_at' => $this->email_verified_at?->toIso8601String(),
            'must_change_password' => (bool) $this->must_change_password,
            'mfa_enabled' => $this->mfa_enabled_at !== null,
            'portal_type' => $portalType,
            'created_at' => $this->created_at->toIso8601String(),
            'roles' => $roles
                ->map(fn ($role) => [
                    'slug' => $role->slug,
                    'name' => $role->name,
                    'scope' => $role->scope,
                    'tenant_id' => $role->pivot->tenant_id
                        ? $memberships->firstWhere('tenant_id', $role->pivot->tenant_id)?->tenant?->uuid
                        : null,
                ])
                ->values(),
            'permissions' => ($this->isPlatformAdmin()
                ? Permission::query()->pluck('slug')
                : $this->permissionSlugs($currentTenantId))->unique()->values(),
            'tenants' => $tenants,
            'current_tenant' => $currentTenant ? [
                'id' => $currentTenant->uuid,
                'name' => $currentTenant->name,
                'operating_mode' => $currentTenant->operating_mode,
                'requested_modules' => $currentTenant->requestedModules(),
                'active_branch' => $currentMembership?->activeBranch === null ? null : [
                    'id' => $currentMembership->activeBranch->uuid,
                    'name' => $currentMembership->activeBranch->name,
                    'code' => $currentMembership->activeBranch->code,
                    'is_default' => (bool) $currentMembership->activeBranch->is_default,
                ],
                'branches' => $branches
                    ->map(fn (Branch $branch) => [
                        'id' => $branch->uuid,
                        'name' => $branch->name,
                        'code' => $branch->code,
                        'is_default' => (bool) $branch->is_default,
                    ])
                    ->values(),
            ] : null,
        ];
    }
}
