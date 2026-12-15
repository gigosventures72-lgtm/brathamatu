<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Tenancy\DefaultHeadOfficeProvisioner;
use App\Services\Tenancy\TenantBusinessProfileService;
use App\Services\Tenancy\TenantStructureDeactivationGuard;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class BranchController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'branch.view');

        $query = Branch::query()
            ->where('tenant_id', $tenant->id)
            ->with('activities:id,uuid')
            ->withCount(['departments', 'warehouses', 'stockLocations'])
            ->orderBy('name');

        if (($scopeIds = $request->user()->branchScopeIds($tenant->id)) !== null) {
            $query->whereIn('id', $scopeIds);
        }

        return ApiResponse::success($query->get()->map(fn (Branch $branch) => $this->payload($branch))->values());
    }

    /**
     * Set the caller's active branch for this tenant. Any active member may
     * switch, but branch-scoped users can only pick branches inside their
     * scope. A null branch_id means "all branches" (unscoped workspace view).
     */
    public function updateActiveBranch(Request $request, Tenant $tenant): JsonResponse
    {
        abort_unless($request->user()?->isMemberOf($tenant), 403, 'You are not a member of this organisation.');

        $data = $request->validate([
            'branch_id' => ['nullable', 'string', 'max:64'],
        ]);

        $membership = $request->user()->memberships()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->firstOrFail();

        $branchId = $data['branch_id'] ?? null;
        $branch = null;

        if ($branchId !== null) {
            $branch = Branch::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $branchId)
                ->where('status', 'active')
                ->first();

            abort_if($branch === null, 422, 'That branch is not available for this workspace.');

            $scopeIds = $request->user()->branchScopeIds($tenant->id);
            abort_if($scopeIds !== null && ! in_array($branch->id, $scopeIds, true), 403, 'You are not assigned to that branch.');
        }

        $membership->update(['active_branch_id' => $branch?->id]);

        return ApiResponse::success([
            'active_branch' => $branch === null ? null : [
                'id' => $branch->uuid,
                'name' => $branch->name,
                'code' => $branch->code,
                'is_default' => (bool) $branch->is_default,
            ],
        ]);
    }

    public function store(
        Request $request,
        Tenant $tenant,
        AuditLogger $audit,
        DefaultHeadOfficeProvisioner $headOffice,
        TenantBusinessProfileService $profiles,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'branch.create');

        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'code' => ['nullable', 'string', 'max:40', Rule::unique('branches')->where('tenant_id', $tenant->id)],
            'address' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'timezone' => ['nullable', 'timezone'],
            'status' => ['nullable', Rule::in(['active', 'inactive'])],
            'is_default' => ['sometimes', 'boolean'],
            'activity_ids' => ['sometimes', 'array', 'min:1', 'max:100'],
            'activity_ids.*' => ['required', 'string', 'distinct'],
        ]);

        $branch = DB::transaction(function () use ($data, $request, $tenant, $headOffice, $profiles): Branch {
            $activityUuids = $data['activity_ids'] ?? null;
            unset($data['activity_ids']);
            $branch = Branch::create([
                ...$data,
                'tenant_id' => $tenant->id,
                'created_by' => $request->user()->id,
                'timezone' => $data['timezone'] ?? $tenant->timezone,
                'status' => $data['status'] ?? 'active',
                'is_default' => false,
            ]);

            if ($data['is_default'] ?? false) {
                $headOffice->setDefaultBranch($tenant, $branch);
            }

            $branch = $branch->fresh();
            $profiles->syncBranchActivities($branch, $tenant, $activityUuids);

            return $branch->load('activities:id,uuid');
        });

        $audit->log('branch.created', $branch, null, null, $branch->only(['name', 'code', 'status', 'is_default']), $tenant->id);

        return ApiResponse::success($this->payload($branch->loadCount(['departments', 'warehouses', 'stockLocations'])), 201);
    }

    public function update(
        Request $request,
        Tenant $tenant,
        Branch $branch,
        AuditLogger $audit,
        DefaultHeadOfficeProvisioner $headOffice,
        TenantBusinessProfileService $profiles,
        TenantStructureDeactivationGuard $guard,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'branch.update');
        $this->assertBelongsToTenant($tenant, $branch);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:160'],
            'code' => ['nullable', 'string', 'max:40', Rule::unique('branches')->where('tenant_id', $tenant->id)->ignore($branch->id)],
            'address' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:255'],
            'timezone' => ['nullable', 'timezone'],
            'status' => ['nullable', Rule::in(['active', 'inactive'])],
            'is_default' => ['sometimes', 'boolean'],
            'activity_ids' => ['sometimes', 'array', 'min:1', 'max:100'],
            'activity_ids.*' => ['required', 'string', 'distinct'],
        ]);

        if (($data['is_default'] ?? null) === false && $branch->is_default) {
            throw ValidationException::withMessages([
                'is_default' => ['Choose another default branch before clearing this one.'],
            ]);
        }

        if (($data['status'] ?? null) === 'inactive' && $branch->is_default && ! ($data['is_default'] ?? false)) {
            throw ValidationException::withMessages([
                'status' => ['Choose another default branch before deactivating this one.'],
            ]);
        }

        if (($data['status'] ?? null) === 'inactive' && $branch->status !== 'inactive') {
            $guard->assertBranchCanDeactivate($tenant, $branch);
        }

        $wasDefault = (bool) $branch->is_default;
        $beforeActivities = $branch->activities()->pluck('tenant_activities.uuid')->all();
        $activityUuids = $data['activity_ids'] ?? null;
        $hasActivityIds = array_key_exists('activity_ids', $data);
        unset($data['activity_ids']);
        $before = $branch->only(array_keys($data));
        DB::transaction(function () use ($branch, $data, $tenant, $headOffice, $profiles, $activityUuids, $hasActivityIds): void {
            $makeDefault = (bool) ($data['is_default'] ?? false);
            unset($data['is_default']);
            $branch->update($data);

            if ($makeDefault) {
                $headOffice->setDefaultBranch($tenant, $branch->fresh());
            }

            if ($hasActivityIds) {
                $profiles->syncBranchActivities($branch, $tenant, $activityUuids);
            }
        });
        $branch->refresh()->load('activities:id,uuid');

        $afterActivities = $branch->activities->pluck('uuid')->all();
        if ($branch->wasChanged() || $wasDefault !== (bool) $branch->is_default || $beforeActivities !== $afterActivities) {
            $audit->log('branch.updated', $branch, null, $before, [
                ...$branch->only(array_keys($data)),
                'activity_ids' => $afterActivities,
            ], $tenant->id);
        }

        return ApiResponse::success($this->payload($branch->loadCount(['departments', 'warehouses', 'stockLocations'])));
    }

    public function destroy(
        Request $request,
        Tenant $tenant,
        Branch $branch,
        AuditLogger $audit,
        TenantStructureDeactivationGuard $guard,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'branch.update');
        $this->assertBelongsToTenant($tenant, $branch);

        if ($branch->is_default) {
            throw ValidationException::withMessages([
                'branch' => ['Choose another default branch before deactivating this one.'],
            ]);
        }

        $guard->assertBranchCanDeactivate($tenant, $branch);

        $branch->update(['status' => 'inactive']);
        $audit->log('branch.deactivated', $branch, 'Branch marked inactive; history preserved.', null, ['status' => 'inactive'], $tenant->id);

        return ApiResponse::success(['status' => 'inactive']);
    }

    private function payload(Branch $branch): array
    {
        return [
            'id' => $branch->uuid,
            'name' => $branch->name,
            'code' => $branch->code,
            'address' => $branch->address,
            'city' => $branch->city,
            'phone' => $branch->phone,
            'email' => $branch->email,
            'timezone' => $branch->timezone,
            'status' => $branch->status,
            'is_default' => (bool) $branch->is_default,
            'activity_ids' => $branch->activities->pluck('uuid')->values(),
            'departments_count' => $branch->departments_count ?? 0,
            'warehouses_count' => $branch->warehouses_count ?? 0,
            'locations_count' => $branch->stock_locations_count ?? 0,
            'created_at' => $branch->created_at?->toIso8601String(),
        ];
    }
}
