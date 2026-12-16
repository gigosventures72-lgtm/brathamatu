<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Services\Tenancy\TenantBusinessProfileService;
use App\Services\Tenancy\TenantRegistrationService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class WorkspaceRegistrationController extends Controller
{
    /**
     * Completes tenant registration for an authenticated user (for example a
     * Google-registered account) using the same domain reservation and
     * provisioning engine as the public email registration flow.
     */
    public function store(
        Request $request,
        TenantRegistrationService $registrations,
        TenantBusinessProfileService $profiles,
    ): JsonResponse {
        $data = $request->validate([
            'business_name' => ['required', 'string', 'min:2', 'max:120'],
            'display_name' => ['nullable', 'string', 'min:2', 'max:120'],
            'industry' => ['nullable', 'string', 'max:100'],
            'activity_category_slugs' => ['sometimes', 'array', 'min:1', 'max:25'],
            'activity_category_slugs.*' => ['required', 'string', 'distinct', Rule::in($profiles->activeCategories()->pluck('slug')->all())],
            'module_selection' => ['sometimes', Rule::in(['pos', 'stocktaking', 'both'])],
            'operating_mode' => ['sometimes', 'required', Rule::in(['manual', 'external', 'brathamatu_pos'])],
            'country' => ['nullable', 'string', 'size:2'],
            'county' => ['nullable', 'string', 'max:100'],
            'owner_phone' => ['nullable', 'string', 'max:30'],
            'slug' => ['required', 'string', 'min:2', 'max:63'],
            'referral_code' => ['nullable', 'string', 'max:32'],
            'domain_accepted' => ['required', 'accepted'],
        ]);
        $data['operating_mode'] ??= 'manual';
        $data['requested_modules'] = $profiles->normalizeModuleSelection($data['module_selection'] ?? null);
        unset($data['module_selection']);
        $data = $profiles->normalizeRegistrationOperatingMode($data);

        $result = $registrations->registerWorkspace(
            $request->user(),
            $data,
            $request->ip(),
        );

        if (! empty($result['conflict'])) {
            return ApiResponse::error(
                'DOMAIN_CONFLICT',
                'The selected domain is no longer available.',
                409,
                ['suggestions' => $result['suggestions']],
            );
        }

        return ApiResponse::success([
            'completed' => true,
            'tenant_uuid' => $result['tenant_uuid'],
            'slug' => $result['slug'],
            'url' => $result['url'],
        ], 201);
    }
}
