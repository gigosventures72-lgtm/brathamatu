<?php

namespace App\Services\Tenancy;

use App\Models\Branch;
use App\Models\Department;
use App\Models\IndustryCategory;
use App\Models\IndustryTaxonomyVersion;
use App\Models\Tenant;
use App\Models\TenantActivity;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class TenantBusinessProfileService
{
    public function normalizeModuleSelection(?string $selection): array
    {
        return match ($selection ?? 'stocktaking') {
            'pos' => ['pos'],
            'both' => ['stocktaking', 'pos'],
            'stocktaking' => ['stocktaking'],
            default => throw ValidationException::withMessages([
                'module_selection' => ['Choose POS, stocktaking, or both.'],
            ]),
        };
    }

    /**
     * Keeps registration operating mode consistent with the requested modules:
     * POS access only works under the BrathaMatu POS operating mode, and a
     * stocktaking-only workspace cannot claim that mode.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function normalizeRegistrationOperatingMode(array $data): array
    {
        $modules = $data['requested_modules'] ?? [];

        if (in_array('pos', $modules, true)) {
            $data['operating_mode'] = 'brathamatu_pos';
        } elseif (($data['operating_mode'] ?? null) === 'brathamatu_pos') {
            throw ValidationException::withMessages([
                'operating_mode' => ['BrathaMatu POS operating mode requires the POS module to be selected.'],
            ]);
        }

        return $data;
    }

    /**
     * @param  array<int, string>  $categorySlugs
     * @return Collection<int, TenantActivity>
     */
    public function createInitialActivities(
        Tenant $tenant,
        array $categorySlugs = [],
        ?string $legacyIndustry = null,
        ?int $createdBy = null,
    ): Collection {
        $categorySlugs = array_values(array_unique(array_filter($categorySlugs)));
        $categoryMap = $this->activeCategories($categorySlugs)->keyBy('slug');
        $categories = collect($categorySlugs)->map(fn (string $slug) => $categoryMap->get($slug))->filter()->values();

        if ($categories->count() !== count($categorySlugs)) {
            throw ValidationException::withMessages([
                'activity_category_slugs' => ['Select active activities from the current industry taxonomy.'],
            ]);
        }

        if ($categories->isEmpty()) {
            return collect([TenantActivity::create([
                'tenant_id' => $tenant->id,
                'industry_category_id' => null,
                'name' => filled($legacyIndustry) ? trim($legacyIndustry) : 'Primary activity',
                'status' => 'active',
                'is_primary' => true,
                'source' => 'legacy',
                'created_by' => $createdBy,
            ])]);
        }

        return DB::transaction(function () use ($tenant, $categories, $createdBy): Collection {
            return $categories->values()->map(fn (IndustryCategory $category, int $index): TenantActivity => TenantActivity::create([
                'tenant_id' => $tenant->id,
                'industry_category_id' => $category->id,
                'name' => $category->name,
                'status' => 'active',
                'is_primary' => $index === 0,
                'source' => 'registration',
                'created_by' => $createdBy,
            ]));
        });
    }

    public function activeTaxonomyVersion(): ?IndustryTaxonomyVersion
    {
        return IndustryTaxonomyVersion::query()
            ->where('status', 'active')
            ->latest('id')
            ->first();
    }

    /**
     * @param  array<int, string>  $slugs
     * @return Collection<int, IndustryCategory>
     */
    public function activeCategories(array $slugs = []): Collection
    {
        $version = $this->activeTaxonomyVersion();
        if ($version === null) {
            return collect();
        }

        $query = IndustryCategory::query()
            ->where('industry_taxonomy_version_id', $version->id)
            ->where('status', 'active')
            ->orderBy('sort_order')
            ->orderBy('name');

        if ($slugs !== []) {
            $query->whereIn('slug', $slugs);
        }

        return $query->get();
    }

    /**
     * @param  array<int, string>  $uuids
     * @return array<int, int>
     */
    public function resolveActivityIds(Tenant $tenant, array $uuids): array
    {
        $uuids = array_values(array_unique($uuids));
        $activities = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->whereIn('uuid', $uuids)
            ->get(['id', 'uuid']);

        if ($activities->count() !== count($uuids)) {
            throw ValidationException::withMessages([
                'activity_ids' => ['One or more selected activities are not active in this organisation.'],
            ]);
        }

        return $activities->pluck('id')->all();
    }

    public function syncBranchActivities(Branch $branch, Tenant $tenant, ?array $activityUuids): void
    {
        $ids = $activityUuids === null
            ? $this->defaultActivityIds($tenant)
            : $this->resolveActivityIds($tenant, $activityUuids);

        $departmentActivityIds = DB::table('department_activities')
            ->join('departments', 'departments.id', '=', 'department_activities.department_id')
            ->where('departments.tenant_id', $tenant->id)
            ->where('departments.branch_id', $branch->id)
            ->pluck('department_activities.tenant_activity_id')
            ->unique()
            ->all();
        if (array_diff($departmentActivityIds, $ids) !== []) {
            throw ValidationException::withMessages([
                'activity_ids' => ['A branch cannot drop activities still assigned to one of its departments.'],
            ]);
        }

        $branch->activities()->sync($this->pivotValues($ids, $tenant));
    }

    public function syncDepartmentActivities(Department $department, Tenant $tenant, ?array $activityUuids): void
    {
        $branchActivityIds = $department->branch_id === null
            ? []
            : DB::table('branch_activities')
                ->where('tenant_id', $tenant->id)
                ->where('branch_id', $department->branch_id)
                ->pluck('tenant_activity_id')
                ->all();
        $ids = $activityUuids === null
            ? ($branchActivityIds !== [] ? $branchActivityIds : $this->defaultActivityIds($tenant))
            : $this->resolveActivityIds($tenant, $activityUuids);

        if ($department->branch_id !== null && array_diff($ids, $branchActivityIds) !== []) {
            throw ValidationException::withMessages([
                'activity_ids' => ['A department can only use activities assigned to its branch.'],
            ]);
        }

        $department->activities()->sync($this->pivotValues($ids, $tenant));
    }

    /**
     * @return array<int, int>
     */
    public function defaultActivityIds(Tenant $tenant): array
    {
        $primary = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->where('is_primary', true)
            ->value('id');

        if ($primary !== null) {
            return [(int) $primary];
        }

        return TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->orderBy('id')
            ->limit(1)
            ->pluck('id')
            ->all();
    }

    /**
     * @param  array<int, int>  $ids
     * @return array<int, array{tenant_id: int}>
     */
    private function pivotValues(array $ids, Tenant $tenant): array
    {
        return collect($ids)
            ->mapWithKeys(fn (int $id): array => [$id => ['tenant_id' => $tenant->id]])
            ->all();
    }
}
