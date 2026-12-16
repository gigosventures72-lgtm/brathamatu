<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Services\Audit\AuditLogger;
use App\Services\Tenancy\MemberAccessScope;
use App\Services\Tenancy\TenantBusinessProfileService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class TenantActivityController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant, MemberAccessScope $scope): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.view');

        $activities = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->with(['category.taxonomyVersion', 'branches:id,uuid', 'departments:id,uuid'])
            ->orderByDesc('is_primary')
            ->orderBy('id')
            ->get();

        return ApiResponse::success(
            $scope->filterActivities($request->user(), $tenant, $activities)
                ->map(fn (TenantActivity $activity): array => $this->payload($activity))
                ->values(),
        );
    }

    public function store(
        Request $request,
        Tenant $tenant,
        TenantBusinessProfileService $profiles,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'category_slug' => ['nullable', 'string', Rule::exists('industry_categories', 'slug')
                ->where('industry_taxonomy_version_id', $profiles->activeTaxonomyVersion()?->id)
                ->where('status', 'active')],
            'is_primary' => ['sometimes', 'boolean'],
        ]);

        $activity = DB::transaction(function () use ($data, $tenant, $profiles, $request): TenantActivity {
            $categoryId = isset($data['category_slug'])
                ? $profiles->activeCategories([$data['category_slug']])->first()?->id
                : null;

            if (isset($data['category_slug']) && $categoryId === null) {
                throw ValidationException::withMessages([
                    'category_slug' => ['Select an active category from the current industry taxonomy.'],
                ]);
            }

            $isPrimary = (bool) ($data['is_primary'] ?? ! $tenant->activities()->where('status', 'active')->exists());
            if ($isPrimary) {
                $tenant->activities()->where('status', 'active')->update(['is_primary' => false]);
            }

            return TenantActivity::create([
                'tenant_id' => $tenant->id,
                'industry_category_id' => $categoryId,
                'name' => $data['name'],
                'status' => 'active',
                'is_primary' => $isPrimary,
                'source' => 'tenant',
                'created_by' => $request->user()->id,
            ]);
        });

        $audit->log('tenant.activity.created', $activity, null, null, $activity->only(['name', 'industry_category_id', 'is_primary']), $tenant->id);

        return ApiResponse::success($this->payload($activity->load('category')), 201);
    }

    public function update(
        Request $request,
        Tenant $tenant,
        TenantActivity $activity,
        TenantBusinessProfileService $profiles,
        AuditLogger $audit,
        MemberAccessScope $scope,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        $this->assertBelongsToTenant($tenant, $activity);
        $scope->assertActivityAllowed($request->user(), $tenant, $activity);

        $data = $request->validate([
            'name' => ['sometimes', 'string', 'min:2', 'max:120'],
            'category_slug' => ['sometimes', 'nullable', 'string', Rule::exists('industry_categories', 'slug')
                ->where('industry_taxonomy_version_id', $profiles->activeTaxonomyVersion()?->id)
                ->where('status', 'active')],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'is_primary' => ['sometimes', 'boolean'],
        ]);

        if (($data['status'] ?? null) === 'inactive' && $activity->is_primary) {
            throw ValidationException::withMessages([
                'status' => ['Choose another primary activity before deactivating this activity.'],
            ]);
        }
        if (($data['is_primary'] ?? false) && ($data['status'] ?? $activity->status) !== 'active') {
            throw ValidationException::withMessages([
                'is_primary' => ['Only an active activity can be primary.'],
            ]);
        }

        $before = $activity->only(['name', 'industry_category_id', 'status', 'is_primary']);
        DB::transaction(function () use ($activity, $data, $tenant, $profiles): void {
            if (array_key_exists('category_slug', $data)) {
                $data['industry_category_id'] = $data['category_slug'] === null
                    ? null
                    : $profiles->activeCategories([$data['category_slug']])->first()?->id;
                unset($data['category_slug']);
            }

            if (($data['is_primary'] ?? false) === true) {
                $tenant->activities()
                    ->where('status', 'active')
                    ->where('id', '!=', $activity->id)
                    ->update(['is_primary' => false]);
            } elseif (($data['status'] ?? null) === 'active' && ! $activity->is_primary
                && ! $tenant->activities()->where('status', 'active')->where('is_primary', true)->exists()) {
                $data['is_primary'] = true;
            }

            $activity->update($data);
        });

        $activity->refresh();
        if ($activity->wasChanged()) {
            $audit->log(
                'tenant.activity.updated',
                $activity,
                null,
                $before,
                $activity->only(['name', 'industry_category_id', 'status', 'is_primary']),
                $tenant->id,
            );
        }

        return ApiResponse::success($this->payload($activity->load('category.taxonomyVersion', 'branches:id,uuid', 'departments:id,uuid')));
    }

    private function payload(TenantActivity $activity): array
    {
        return [
            'id' => $activity->uuid,
            'name' => $activity->name,
            'status' => $activity->status,
            'is_primary' => (bool) $activity->is_primary,
            'source' => $activity->source,
            'category' => $activity->category ? [
                'stable_key' => $activity->category->stable_key,
                'slug' => $activity->category->slug,
                'name' => $activity->category->name,
                'taxonomy_version' => $activity->category->taxonomyVersion?->version,
                'risk_classification' => $activity->category->risk_classification,
            ] : null,
            'branch_ids' => $activity->branches->pluck('uuid')->values(),
            'department_ids' => $activity->departments->pluck('uuid')->values(),
        ];
    }
}
