<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Models\BusinessCapability;
use App\Services\Pos\PosProfileRegistry;
use App\Services\Tenancy\TenantBusinessProfileService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;

final class IndustryTaxonomyController extends Controller
{
    public function __invoke(
        TenantBusinessProfileService $profiles,
        PosProfileRegistry $posProfiles,
    ): JsonResponse {
        $version = $profiles->activeTaxonomyVersion();
        $categories = $profiles->activeCategories()->load('parent');
        $capabilityNames = BusinessCapability::query()
            ->whereIn('slug', $categories->flatMap(fn ($category) => $category->suggested_capabilities ?? [])->unique())
            ->get(['slug', 'name', 'description', 'risk_level'])
            ->keyBy('slug');
        $categories = $categories->map(function ($category) use ($capabilityNames, $posProfiles): array {
            $posProfile = $posProfiles->forIndustryCategory($category);

            return [
                'stable_key' => $category->stable_key,
                'slug' => $category->slug,
                'parent_slug' => $category->parent?->slug,
                'name' => $category->name,
                'description' => $category->description,
                'icon' => $category->icon,
                'suggested_capabilities' => $category->suggested_capabilities ?? [],
                'recommended_features' => collect($category->suggested_capabilities ?? [])
                    ->map(fn (string $slug) => $capabilityNames->get($slug))
                    ->filter()
                    ->map(fn (BusinessCapability $capability): array => [
                        'slug' => $capability->slug,
                        'name' => $capability->name,
                        'description' => $capability->description,
                        'risk_level' => $capability->risk_level,
                    ])
                    ->values(),
                'required_onboarding_questions' => $category->required_onboarding_questions ?? [],
                'configuration_pack_refs' => $category->configuration_pack_refs ?? [],
                'suggested_catalogue_attributes' => $category->suggested_catalogue_attributes ?? [],
                'risk_classification' => $category->risk_classification,
                ...$posProfile,
            ];
        })->values();

        return ApiResponse::success([
            'version' => $version?->version,
            'categories' => $categories,
        ]);
    }
}
