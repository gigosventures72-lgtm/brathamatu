<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Permission;
use App\Models\PosTerminal;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use App\Models\UserActivityScope;
use App\Models\UserBranchScope;
use App\Models\UserDepartmentScope;
use App\Models\UserPermissionOverride;
use App\Models\UserTerminalScope;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

final class TenantMemberController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');

        $branches = Branch::where('tenant_id', $tenant->id)->get(['id', 'uuid', 'name'])->keyBy('id');
        $activities = TenantActivity::where('tenant_id', $tenant->id)->get(['id', 'uuid', 'name'])->keyBy('id');
        $departments = Department::where('tenant_id', $tenant->id)->get(['id', 'uuid', 'name'])->keyBy('id');
        $terminals = PosTerminal::where('tenant_id', $tenant->id)->get(['id', 'uuid', 'name'])->keyBy('id');
        $manageable = $request->user()->hasPermission('tenant.users.manage', $tenant->id);
        $view = $request->query('view', 'active') === 'archived' ? 'archived' : 'active';

        $memberships = $tenant->memberships()
            ->with('user')
            ->where('status', $view === 'archived' ? 'archived' : 'active')
            ->get();

        $archivedByUsers = $view === 'archived'
            ? User::whereIn('id', $memberships->pluck('archived_by')->filter()->all())->get()->keyBy('id')
            : collect();

        $archivedRoleNames = $view === 'archived'
            ? Role::whereIn('slug', $memberships->flatMap(
                fn ($membership) => $membership->archive_snapshot['roles'] ?? []
            )->unique()->all())->pluck('name', 'slug')
            : collect();

        $grantedPermissions = $view === 'active'
            ? $this->grantedPermissionsFor($tenant, $memberships->pluck('user_id')->all())
            : collect();

        // Batch-load per-member relations once instead of querying per member.
        $memberUserIds = $memberships->pluck('user_id')->all();
        $memberRoles = $view === 'active' ? $this->rolesForUsers($tenant, $memberUserIds) : collect();
        $branchScopes = UserBranchScope::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('user_id', $memberUserIds)
            ->get()
            ->groupBy('user_id');
        $activityScopes = UserActivityScope::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('user_id', $memberUserIds)
            ->get()
            ->groupBy('user_id');
        $departmentScopes = UserDepartmentScope::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('user_id', $memberUserIds)
            ->get()
            ->groupBy('user_id');
        $terminalScopes = UserTerminalScope::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('user_id', $memberUserIds)
            ->get()
            ->groupBy('user_id');

        $members = $memberships
            ->map(function ($membership) use ($branches, $activities, $departments, $terminals, $view, $archivedByUsers, $archivedRoleNames, $grantedPermissions, $memberRoles, $branchScopes, $activityScopes, $departmentScopes, $terminalScopes): array {
                $user = $membership->user;

                return [
                    'id' => $user->uuid,
                    'name' => $user->name,
                    'email' => $user->email,
                    'status' => $membership->status,
                    'joined_at' => $membership->joined_at?->toIso8601String(),
                    'roles' => $view === 'archived'
                        ? collect($membership->archive_snapshot['roles'] ?? [])->map(fn (string $slug) => ['slug' => $slug, 'name' => $archivedRoleNames->get($slug, $slug)])->values()
                        : ($memberRoles->get($user->id) ?? collect())->values(),
                    'archived_at' => $membership->archived_at?->toIso8601String(),
                    'archive_reason' => $membership->archive_reason,
                    'archived_by' => $view === 'archived' && $membership->archived_by
                        ? ($archivedByUsers->get($membership->archived_by)?->name)
                        : null,
                    'previous_scopes' => $view === 'archived' ? ($membership->archive_snapshot['scopes'] ?? null) : null,
                    'permissions' => $view === 'active'
                        ? ($grantedPermissions->get($user->id, collect())->values()->all())
                        : [],
                    'discount_limit_percent' => $view === 'active' && $membership->discount_limit_percent !== null
                        ? (float) $membership->discount_limit_percent
                        : null,
                    'branch_scopes' => ($branchScopes->get($user->id) ?? collect())
                        ->map(function ($scope) use ($branches): ?array {
                            $branch = $branches->get($scope->branch_id);

                            return $branch ? ['id' => $branch->uuid, 'name' => $branch->name] : null;
                        })
                        ->filter()
                        ->values(),
                    'activity_scopes' => ($activityScopes->get($user->id) ?? collect())
                        ->map(function ($scope) use ($activities): ?array {
                            $activity = $activities->get($scope->tenant_activity_id);

                            return $activity ? ['id' => $activity->uuid, 'name' => $activity->name] : null;
                        })
                        ->filter()
                        ->values(),
                    'department_scopes' => ($departmentScopes->get($user->id) ?? collect())
                        ->map(function ($scope) use ($departments): ?array {
                            $department = $departments->get($scope->department_id);

                            return $department ? ['id' => $department->uuid, 'name' => $department->name] : null;
                        })
                        ->filter()
                        ->values(),
                    'terminal_scopes' => ($terminalScopes->get($user->id) ?? collect())
                        ->map(function ($scope) use ($terminals): ?array {
                            $terminal = $terminals->get($scope->pos_terminal_id);

                            return $terminal ? ['id' => $terminal->uuid, 'name' => $terminal->name] : null;
                        })
                        ->filter()
                        ->values(),
                ];
            })
            ->values();

        return ApiResponse::success($members, 200, ['can_manage' => $manageable, 'view' => $view]);
    }

    public function update(Request $request, Tenant $tenant, User $user, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertActiveMember($tenant, $user);

        $data = $request->validate([
            'roles' => ['sometimes', 'array', 'min:1'],
            'roles.*' => ['string'],
            'branch_ids' => ['sometimes', 'nullable', 'array'],
            'branch_ids.*' => ['string'],
            'activity_ids' => ['sometimes', 'nullable', 'array'],
            'activity_ids.*' => ['string'],
            'department_ids' => ['sometimes', 'nullable', 'array'],
            'department_ids.*' => ['string'],
            'terminal_ids' => ['sometimes', 'nullable', 'array'],
            'terminal_ids.*' => ['string'],
            'permissions' => ['sometimes', 'array', 'max:20'],
            'permissions.*' => ['string', Rule::in(UserPermissionOverride::GRANTABLE_PERMISSIONS)],
            'discount_limit_percent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
        ]);

        abort_if(
            $user->id === $request->user()->id && array_key_exists('roles', $data),
            403,
            'You cannot change your own role assignments.'
        );

        $roles = null;
        if (array_key_exists('roles', $data)) {
            $roles = Role::whereIn('slug', $data['roles'])->where('scope', 'tenant')->get();
            abort_if($roles->count() !== count(array_unique($data['roles'])), 422, 'One or more roles are not assignable to tenant users.');

            $actorIsOwner = $request->user()->roles()
                ->wherePivot('tenant_id', $tenant->id)
                ->where('slug', 'business-owner')
                ->exists();
            abort_if(
                $roles->contains('slug', 'business-owner') && ! $actorIsOwner,
                403,
                'Only a Business Owner can grant the Business Owner role.',
            );

            $currentlyOwner = $user->roles()->wherePivot('tenant_id', $tenant->id)->where('slug', 'business-owner')->exists();
            $stillOwner = $roles->contains('slug', 'business-owner');

            if ($currentlyOwner && ! $stillOwner) {
                abort_if($user->id === $request->user()->id, 422, 'You cannot remove your own Business Owner role.');
                $otherOwners = DB::table('user_roles')
                    ->join('roles', 'roles.id', '=', 'user_roles.role_id')
                    ->join('tenant_memberships', 'tenant_memberships.user_id', '=', 'user_roles.user_id')
                    ->where('roles.slug', 'business-owner')
                    ->where('user_roles.tenant_id', $tenant->id)
                    ->where('tenant_memberships.tenant_id', $tenant->id)
                    ->where('tenant_memberships.status', 'active')
                    ->where('user_roles.user_id', '!=', $user->id)
                    ->exists();
                abort_unless($otherOwners, 422, 'The organisation must keep at least one Business Owner.');
            }
        }

        $branchIds = null;
        if (array_key_exists('branch_ids', $data)) {
            $uuids = array_values(array_unique($data['branch_ids'] ?? []));
            $branchIds = Branch::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
            abort_if(count($branchIds) !== count($uuids), 422, 'One or more branches do not belong to this organisation.');
        }

        $activityScopeIds = null;
        if (array_key_exists('activity_ids', $data)) {
            $uuids = array_values(array_unique($data['activity_ids'] ?? []));
            $activityScopeIds = TenantActivity::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
            abort_if(count($activityScopeIds) !== count($uuids), 422, 'One or more activities do not belong to this organisation.');
        }

        $departmentScopeIds = null;
        if (array_key_exists('department_ids', $data)) {
            $uuids = array_values(array_unique($data['department_ids'] ?? []));
            $departmentScopeIds = Department::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
            abort_if(count($departmentScopeIds) !== count($uuids), 422, 'One or more departments do not belong to this organisation.');
        }

        $terminalScopeIds = null;
        if (array_key_exists('terminal_ids', $data)) {
            $uuids = array_values(array_unique($data['terminal_ids'] ?? []));
            $terminalScopeIds = PosTerminal::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
            abort_if(count($terminalScopeIds) !== count($uuids), 422, 'One or more terminals do not belong to this organisation.');
        }

        DB::transaction(function () use ($tenant, $user, $roles, $branchIds, $activityScopeIds, $departmentScopeIds, $terminalScopeIds, $data): void {
            if ($roles !== null) {
                DB::table('user_roles')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
                foreach ($roles as $role) {
                    DB::table('user_roles')->insertOrIgnore([
                        'user_id' => $user->id,
                        'role_id' => $role->id,
                        'tenant_id' => $tenant->id,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            if ($branchIds !== null) {
                DB::table('user_branch_scopes')->where('tenant_id', $tenant->id)->where('user_id', $user->id)->delete();
                foreach ($branchIds as $branchId) {
                    DB::table('user_branch_scopes')->insertOrIgnore([
                        'tenant_id' => $tenant->id,
                        'user_id' => $user->id,
                        'branch_id' => $branchId,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            if ($activityScopeIds !== null) {
                DB::table('user_activity_scopes')->where('tenant_id', $tenant->id)->where('user_id', $user->id)->delete();
                foreach ($activityScopeIds as $activityId) {
                    DB::table('user_activity_scopes')->insertOrIgnore([
                        'tenant_id' => $tenant->id,
                        'user_id' => $user->id,
                        'tenant_activity_id' => $activityId,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            if ($departmentScopeIds !== null) {
                DB::table('user_department_scopes')->where('tenant_id', $tenant->id)->where('user_id', $user->id)->delete();
                foreach ($departmentScopeIds as $departmentId) {
                    DB::table('user_department_scopes')->insertOrIgnore([
                        'tenant_id' => $tenant->id,
                        'user_id' => $user->id,
                        'department_id' => $departmentId,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            if ($terminalScopeIds !== null) {
                DB::table('user_terminal_scopes')->where('tenant_id', $tenant->id)->where('user_id', $user->id)->delete();
                foreach ($terminalScopeIds as $terminalId) {
                    DB::table('user_terminal_scopes')->insertOrIgnore([
                        'tenant_id' => $tenant->id,
                        'user_id' => $user->id,
                        'pos_terminal_id' => $terminalId,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            if (array_key_exists('permissions', $data)) {
                UserPermissionOverride::syncGrantableOverrides(
                    $user,
                    $tenant,
                    array_values($data['permissions'] ?? []),
                );
            }

            if (array_key_exists('discount_limit_percent', $data)) {
                $tenant->memberships()
                    ->where('user_id', $user->id)
                    ->update(['discount_limit_percent' => $data['discount_limit_percent']]);
            }
        });

        if (array_key_exists('discount_limit_percent', $data)) {
            $audit->log('member.discount_limit_updated', $user, null, null, [
                'discount_limit_percent' => $data['discount_limit_percent'],
            ], $tenant->id);
        }

        if (array_key_exists('permissions', $data)) {
            $audit->log('member.permissions_updated', $user, null, null, [
                'permissions' => array_values($data['permissions'] ?? []),
            ], $tenant->id);
        }

        if ($roles !== null) {
            $audit->log('member.roles_updated', $user, null, null, ['roles' => $roles->pluck('slug')->all()], $tenant->id);
        }

        if ($branchIds !== null) {
            $audit->log('member.scopes_updated', $user, null, null, ['branch_count' => count($branchIds)], $tenant->id);
        }

        if ($activityScopeIds !== null) {
            $audit->log('member.activity_scopes_updated', $user, null, null, ['activity_count' => count($activityScopeIds)], $tenant->id);
        }

        if ($departmentScopeIds !== null) {
            $audit->log('member.department_scopes_updated', $user, null, null, ['department_count' => count($departmentScopeIds)], $tenant->id);
        }

        if ($terminalScopeIds !== null) {
            $audit->log('member.terminal_scopes_updated', $user, null, null, ['terminal_count' => count($terminalScopeIds)], $tenant->id);
        }

        return ApiResponse::success($this->memberPayload($tenant, $user));
    }

    public function destroy(Request $request, Tenant $tenant, User $user, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertActiveMember($tenant, $user);
        abort_if($user->id === $request->user()->id, 422, 'You cannot remove your own membership.');
        abort_if(
            $this->hasFinancialHistory($tenant, $user),
            422,
            'This member has financial transaction history and cannot be removed. Archive the member instead to preserve their records.'
        );

        $tenant->memberships()->where('user_id', $user->id)->update(['status' => 'removed']);
        DB::table('user_roles')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
        DB::table('user_branch_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
        DB::table('user_activity_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
        DB::table('user_department_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
        DB::table('user_terminal_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();

        $audit->log('member.removed', $user, null, null, ['email' => $user->email], $tenant->id);

        return ApiResponse::success(['status' => 'removed']);
    }

    public function archive(Request $request, Tenant $tenant, User $user, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertActiveMember($tenant, $user);
        abort_if($user->id === $request->user()->id, 422, 'You cannot archive your own membership.');

        $data = $request->validate([
            'reason' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);

        $membership = $tenant->memberships()->where('user_id', $user->id)->where('status', 'active')->firstOrFail();

        $snapshot = [
            'roles' => $user->roles()->wherePivot('tenant_id', $tenant->id)->pluck('slug')->all(),
            'scopes' => [
                'branch_ids' => $user->branchScopes()->where('tenant_id', $tenant->id)->pluck('branch_id')->all(),
                'activity_ids' => $user->activityScopes()->where('tenant_id', $tenant->id)->pluck('tenant_activity_id')->all(),
                'department_ids' => $user->departmentScopes()->where('tenant_id', $tenant->id)->pluck('department_id')->all(),
                'terminal_ids' => $user->terminalScopes()->where('tenant_id', $tenant->id)->pluck('pos_terminal_id')->all(),
            ],
        ];

        DB::transaction(function () use ($tenant, $user, $membership, $data, $snapshot): void {
            $membership->update([
                'status' => 'archived',
                'archived_at' => now(),
                'archived_by' => auth()->id(),
                'archive_reason' => $data['reason'] ?? null,
                'archive_snapshot' => $snapshot,
            ]);

            DB::table('user_roles')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
            DB::table('user_branch_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
            DB::table('user_activity_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
            DB::table('user_department_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
            DB::table('user_terminal_scopes')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
            DB::table('user_permission_overrides')->where('user_id', $user->id)->where('tenant_id', $tenant->id)->delete();
        });

        $audit->log('member.archived', $user, null, null, [
            'email' => $user->email,
            'reason' => $data['reason'] ?? null,
            'roles' => $snapshot['roles'],
        ], $tenant->id);

        return ApiResponse::success(['status' => 'archived']);
    }

    public function restore(Request $request, Tenant $tenant, User $user, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');

        $membership = $tenant->memberships()->where('user_id', $user->id)->where('status', 'archived')->first();
        abort_if($membership === null, 404, 'This member is not archived.');

        $membership->update([
            'status' => 'active',
            'archived_at' => null,
            'archived_by' => null,
            'archive_reason' => null,
            'archive_snapshot' => null,
        ]);

        $audit->log('member.restored', $user, null, null, ['email' => $user->email], $tenant->id);

        return ApiResponse::success($this->memberPayload($tenant, $user));
    }

    private function hasFinancialHistory(Tenant $tenant, User $user): bool
    {
        $checks = [
            ['pos_sales', ['user_id']],
            ['pos_shifts', ['opened_by', 'closed_by']],
            ['pos_purchases', ['user_id']],
            ['pos_returns', ['user_id']],
            ['pos_transfers', ['user_id']],
            ['payments', ['initiated_by']],
            ['refunds', ['requested_by', 'approved_by']],
            ['financial_journals', ['actor_id']],
            ['financial_reconciliations', ['created_by']],
            ['pos_discount_requests', ['requested_by', 'approved_by', 'rejected_by']],
            ['pos_stocktake_requests', ['authorised_by']],
            ['stocktake_deposit_payments', ['recorded_by', 'confirmed_by']],
            ['stocktake_job_amendments', ['requested_by', 'decided_by']],
        ];

        foreach ($checks as [$table, $columns]) {
            if (! Schema::hasTable($table)) {
                continue;
            }

            foreach ($columns as $column) {
                if (! Schema::hasColumn($table, $column)) {
                    continue;
                }

                $query = DB::table($table)->where($column, $user->id);
                if (Schema::hasColumn($table, 'tenant_id')) {
                    $query->where('tenant_id', $tenant->id);
                }

                if ($query->exists()) {
                    return true;
                }
            }
        }

        return false;
    }

    private function assertActiveMember(Tenant $tenant, User $user): void
    {
        abort_unless(
            $tenant->memberships()->where('user_id', $user->id)->where('status', 'active')->exists(),
            404,
            'This user is not an active member of the organisation.'
        );
    }

    /**
     * Grantable permission slugs per user, keyed by user id.
     *
     * @param  array<int, int>  $userIds
     * @return Collection<int, Collection<int, string>>
     */
    private function grantedPermissionsFor(Tenant $tenant, array $userIds): Collection
    {
        return UserPermissionOverride::whereIn('user_id', $userIds)
            ->where('tenant_id', $tenant->id)
            ->where('effect', 'grant')
            ->whereIn('permission_id', Permission::whereIn('slug', UserPermissionOverride::GRANTABLE_PERMISSIONS)->select('id'))
            ->with('permission')
            ->get()
            ->groupBy('user_id')
            ->map(fn ($overrides) => $overrides->map(fn ($override): string => $override->permission->slug)->unique()->values());
    }

    /**
     * Tenant roles per user, keyed by user id — two queries total.
     *
     * @param  array<int, int>  $userIds
     * @return Collection<int, Collection<int, array{slug: string, name: string}>>
     */
    private function rolesForUsers(Tenant $tenant, array $userIds): Collection
    {
        $pivots = DB::table('user_roles')
            ->where('tenant_id', $tenant->id)
            ->whereIn('user_id', $userIds)
            ->get(['user_id', 'role_id']);

        $roles = Role::query()
            ->whereIn('id', $pivots->pluck('role_id')->unique()->all())
            ->get(['id', 'slug', 'name'])
            ->keyBy('id');

        return $pivots->groupBy('user_id')
            ->map(fn ($rows) => $rows
                ->map(fn ($row) => $roles->get($row->role_id))
                ->filter()
                ->map(fn (Role $role): array => ['slug' => $role->slug, 'name' => $role->name])
                ->unique('slug')
                ->values());
    }

    private function memberPayload(Tenant $tenant, User $user): array
    {
        return [
            'id' => $user->uuid,
            'name' => $user->name,
            'email' => $user->email,
            'status' => 'active',
            'roles' => $user->roles()->wherePivot('tenant_id', $tenant->id)->get()->map(fn ($role) => ['slug' => $role->slug, 'name' => $role->name])->values(),
            'permissions' => UserPermissionOverride::grantedSlugs($user, $tenant),
            'discount_limit_percent' => ($limit = $tenant->memberships()
                ->where('user_id', $user->id)
                ->value('discount_limit_percent')) !== null ? (float) $limit : null,
            'branch_scopes' => $user->branchScopes()->where('tenant_id', $tenant->id)->get()->map(function ($scope): ?array {
                $branch = Branch::find($scope->branch_id);

                return $branch ? ['id' => $branch->uuid, 'name' => $branch->name] : null;
            })->filter()->values(),
            'activity_scopes' => $user->activityScopes()->where('tenant_id', $tenant->id)->get()->map(function ($scope): ?array {
                $activity = TenantActivity::find($scope->tenant_activity_id);

                return $activity ? ['id' => $activity->uuid, 'name' => $activity->name] : null;
            })->filter()->values(),
            'department_scopes' => $user->departmentScopes()->where('tenant_id', $tenant->id)->get()->map(function ($scope): ?array {
                $department = Department::find($scope->department_id);

                return $department ? ['id' => $department->uuid, 'name' => $department->name] : null;
            })->filter()->values(),
            'terminal_scopes' => $user->terminalScopes()->where('tenant_id', $tenant->id)->get()->map(function ($scope): ?array {
                $terminal = PosTerminal::find($scope->pos_terminal_id);

                return $terminal ? ['id' => $terminal->uuid, 'name' => $terminal->name] : null;
            })->filter()->values(),
        ];
    }
}
