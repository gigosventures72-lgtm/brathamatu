<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\IndustryCategory;
use App\Models\IndustryTaxonomyVersion;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class IndustryTaxonomyManagementController extends Controller
{
    public function index(): JsonResponse
    {
        $versions = IndustryTaxonomyVersion::query()
            ->withCount('categories')
            ->with(['categories' => fn ($query) => $query->with('parent')->orderBy('sort_order')->orderBy('name')])
            ->orderByDesc('id')
            ->get()
            ->map(fn (IndustryTaxonomyVersion $version): array => [
                'id' => $version->id,
                'version' => $version->version,
                'status' => $version->status,
                'published_at' => $version->published_at?->toIso8601String(),
                'categories_count' => $version->categories_count,
                'categories' => $version->categories->map(fn (IndustryCategory $category): array => $this->categoryPayload($category))->values(),
            ]);

        return ApiResponse::success($versions);
    }

    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'version' => ['required', 'string', 'max:40', 'regex:/^[0-9A-Za-z][0-9A-Za-z._-]*$/', Rule::unique('industry_taxonomy_versions', 'version')],
        ]);

        $version = DB::transaction(function () use ($data): IndustryTaxonomyVersion {
            $active = IndustryTaxonomyVersion::query()->where('status', 'active')->latest('id')->first();
            $version = IndustryTaxonomyVersion::create(['version' => $data['version'], 'status' => 'draft']);

            if ($active === null) {
                return $version;
            }

            $source = $active->categories()->orderBy('id')->get();
            $ids = [];
            foreach ($source as $category) {
                $copy = $category->replicate(['industry_taxonomy_version_id', 'parent_id']);
                $copy->industry_taxonomy_version_id = $version->id;
                $copy->parent_id = null;
                $copy->save();
                $ids[$category->id] = $copy->id;
            }

            foreach ($source as $category) {
                if ($category->parent_id !== null) {
                    IndustryCategory::whereKey($ids[$category->id])
                        ->update(['parent_id' => $ids[$category->parent_id]]);
                }
            }

            return $version;
        });

        $audit->log('industry.taxonomy.version.created', $version, null, null, ['version' => $version->version]);

        return ApiResponse::success($version->load('categories'), 201);
    }

    public function storeCategory(
        Request $request,
        IndustryTaxonomyVersion $taxonomy,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertDraft($taxonomy);
        $data = $this->validatedCategory($request, $taxonomy);
        $parent = $this->resolveParent($taxonomy, $data['parent_slug'] ?? null);
        $this->assertUniqueStableKey($taxonomy, $data['stable_key']);

        $category = $taxonomy->categories()->create([
            ...$this->categoryAttributes($data),
            'parent_id' => $parent?->id,
        ]);
        $audit->log('industry.taxonomy.category.created', $category, null, null, $this->categoryPayload($category));

        return ApiResponse::success($this->categoryPayload($category), 201);
    }

    public function updateCategory(
        Request $request,
        IndustryTaxonomyVersion $taxonomy,
        IndustryCategory $category,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertDraft($taxonomy);
        abort_unless($category->industry_taxonomy_version_id === $taxonomy->id, 404);
        $data = $this->validatedCategory($request, $taxonomy, $category);
        $parent = array_key_exists('parent_slug', $data)
            ? $this->resolveParent($taxonomy, $data['parent_slug'], $category)
            : $category->parent;
        $this->assertUniqueStableKey($taxonomy, $data['stable_key'] ?? $category->stable_key, $category->id);
        $before = $this->categoryPayload($category);

        $category->update([
            ...$this->categoryAttributes($data, $category),
            ... (array_key_exists('parent_slug', $data) ? ['parent_id' => $parent?->id] : []),
        ]);
        $audit->log('industry.taxonomy.category.updated', $category, null, $before, $this->categoryPayload($category));

        return ApiResponse::success($this->categoryPayload($category->refresh()));
    }

    public function publish(IndustryTaxonomyVersion $taxonomy, AuditLogger $audit): JsonResponse
    {
        $this->assertDraft($taxonomy);
        abort_if(! $taxonomy->categories()->where('status', 'active')->exists(), 422, 'A taxonomy version must contain at least one active category.');

        DB::transaction(function () use ($taxonomy): void {
            IndustryTaxonomyVersion::query()
                ->where('status', 'active')
                ->update(['status' => 'archived', 'updated_at' => now()]);
            $taxonomy->update(['status' => 'active', 'published_at' => now()]);
        });

        $audit->log('industry.taxonomy.version.published', $taxonomy, null, null, ['version' => $taxonomy->version]);

        return ApiResponse::success($taxonomy->fresh()->loadCount('categories'));
    }

    private function validatedCategory(
        Request $request,
        IndustryTaxonomyVersion $taxonomy,
        ?IndustryCategory $category = null,
    ): array {
        $required = $category === null ? 'required' : 'sometimes';
        $slugRule = Rule::unique('industry_categories', 'slug')
            ->where('industry_taxonomy_version_id', $taxonomy->id);
        if ($category !== null) {
            $slugRule->ignore($category->id);
        }

        return $request->validate([
            'stable_key' => [$required, 'string', 'max:120', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/'],
            'slug' => [
                $required,
                'string',
                'max:120',
                'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/',
                $slugRule,
            ],
            'parent_slug' => ['sometimes', 'nullable', 'string', 'max:120'],
            'name' => [$required, 'string', 'min:2', 'max:120'],
            'description' => ['nullable', 'string', 'max:2000'],
            'status' => ['sometimes', Rule::in(['active', 'inactive', 'deprecated'])],
            'icon' => ['nullable', 'string', 'max:120'],
            'suggested_capabilities' => ['sometimes', 'array', 'max:100'],
            'suggested_capabilities.*' => ['string', 'max:120'],
            'required_onboarding_questions' => ['sometimes', 'array', 'max:100'],
            'configuration_pack_refs' => ['sometimes', 'array', 'max:100'],
            'configuration_pack_refs.*' => ['string', 'max:120'],
            'suggested_catalogue_attributes' => ['sometimes', 'array', 'max:100'],
            'risk_classification' => ['sometimes', Rule::in(['low', 'medium', 'high', 'regulated'])],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
        ]);
    }

    private function categoryAttributes(array $data, ?IndustryCategory $existing = null): array
    {
        $attributes = [];
        foreach ([
            'stable_key', 'slug', 'name', 'description', 'status', 'icon',
            'suggested_capabilities', 'required_onboarding_questions', 'configuration_pack_refs',
            'suggested_catalogue_attributes', 'risk_classification', 'sort_order',
        ] as $key) {
            if (array_key_exists($key, $data)) {
                $attributes[$key] = $data[$key];
            } elseif ($existing === null) {
                $attributes[$key] = match ($key) {
                    'status' => 'active',
                    'suggested_capabilities', 'required_onboarding_questions', 'configuration_pack_refs',
                    'suggested_catalogue_attributes' => [],
                    'risk_classification' => 'low',
                    'sort_order' => 0,
                    default => null,
                };
            }
        }

        return $attributes;
    }

    private function resolveParent(
        IndustryTaxonomyVersion $taxonomy,
        ?string $slug,
        ?IndustryCategory $category = null,
    ): ?IndustryCategory {
        if ($slug === null) {
            return null;
        }

        $parent = $taxonomy->categories()->where('slug', $slug)->first();
        if ($parent === null) {
            throw ValidationException::withMessages([
                'parent_slug' => ['Choose a parent category from this draft taxonomy version.'],
            ]);
        }

        $cursor = $parent;
        while ($cursor !== null) {
            if ($category !== null && $cursor->id === $category->id) {
                throw ValidationException::withMessages([
                    'parent_slug' => ['A category cannot be its own ancestor.'],
                ]);
            }
            $cursor = $cursor->parent;
        }

        return $parent;
    }

    private function assertUniqueStableKey(IndustryTaxonomyVersion $taxonomy, string $stableKey, ?int $ignoreId = null): void
    {
        $query = $taxonomy->categories()->where('stable_key', $stableKey);
        if ($ignoreId !== null) {
            $query->where('id', '!=', $ignoreId);
        }
        if ($query->exists()) {
            throw ValidationException::withMessages([
                'stable_key' => ['The stable key has already been used in this taxonomy version.'],
            ]);
        }
    }

    private function assertDraft(IndustryTaxonomyVersion $taxonomy): void
    {
        abort_unless($taxonomy->status === 'draft', 422, 'Only draft taxonomy versions can be changed.');
    }

    private function categoryPayload(IndustryCategory $category): array
    {
        return [
            'id' => $category->id,
            'stable_key' => $category->stable_key,
            'slug' => $category->slug,
            'parent_slug' => $category->parent?->slug,
            'name' => $category->name,
            'description' => $category->description,
            'status' => $category->status,
            'icon' => $category->icon,
            'suggested_capabilities' => $category->suggested_capabilities ?? [],
            'required_onboarding_questions' => $category->required_onboarding_questions ?? [],
            'configuration_pack_refs' => $category->configuration_pack_refs ?? [],
            'suggested_catalogue_attributes' => $category->suggested_catalogue_attributes ?? [],
            'risk_classification' => $category->risk_classification,
            'sort_order' => $category->sort_order,
        ];
    }
}
