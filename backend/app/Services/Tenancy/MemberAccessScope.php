<?php

namespace App\Services\Tenancy;

use App\Models\Department;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use Illuminate\Support\Collection;

/**
 * Applies member activity/department scopes.
 *
 * No rows means unscoped access (all tenant activities/departments). Rows restrict the
 * member to exactly those targets; branch scopes remain enforced separately.
 */
final class MemberAccessScope
{
    /**
     * @return list<int>|null
     */
    public function activityIds(User $user, Tenant $tenant): ?array
    {
        if ($user->isPlatformAdmin()) {
            return null;
        }

        $ids = $user->activityScopes()
            ->where('tenant_id', $tenant->id)
            ->pluck('tenant_activity_id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        return $ids === [] ? null : $ids;
    }

    /**
     * @return list<int>|null
     */
    public function departmentIds(User $user, Tenant $tenant): ?array
    {
        if ($user->isPlatformAdmin()) {
            return null;
        }

        $ids = $user->departmentScopes()
            ->where('tenant_id', $tenant->id)
            ->pluck('department_id')
            ->map(fn ($id): int => (int) $id)
            ->all();

        return $ids === [] ? null : $ids;
    }

    /**
     * @param  Collection<int, TenantActivity>  $activities
     * @return Collection<int, TenantActivity>
     */
    public function filterActivities(User $user, Tenant $tenant, Collection $activities): Collection
    {
        $ids = $this->activityIds($user, $tenant);

        return $ids === null
            ? $activities
            : $activities->whereIn('id', $ids)->values();
    }

    public function assertActivityAllowed(User $user, Tenant $tenant, TenantActivity $activity): void
    {
        $ids = $this->activityIds($user, $tenant);

        abort_if(
            $ids !== null && ! in_array($activity->id, $ids, true),
            403,
            'You are not assigned to this activity.',
        );
    }

    public function assertDepartmentAllowed(User $user, Tenant $tenant, Department $department): void
    {
        $ids = $this->departmentIds($user, $tenant);

        abort_if(
            $ids !== null && ! in_array($department->id, $ids, true),
            403,
            'You are not assigned to this department.',
        );
    }
}
