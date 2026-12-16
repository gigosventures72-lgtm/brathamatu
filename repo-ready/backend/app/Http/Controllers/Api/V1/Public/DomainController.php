<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Models\TenantDomain;
use App\Services\Tenancy\DomainEngine;
use App\Support\ApiResponse;
use App\Support\TenantUrl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

final class DomainController extends Controller
{
    public function suggestions(Request $request, DomainEngine $domains): JsonResponse
    {
        $data = $request->validate([
            'business_name' => ['required', 'string', 'min:2', 'max:120'],
            'location' => ['nullable', 'string', 'min:2', 'max:100'],
        ]);

        return ApiResponse::success([
            'suggestions' => $domains->suggestions($data['business_name'], $data['location'] ?? null),
            'base_domain' => config('tenancy.base_domain'),
        ]);
    }

    public function suggestion(Request $request, DomainEngine $domains): JsonResponse
    {
        $data = $request->validate([
            'business_name' => ['required', 'string', 'min:2', 'max:120'],
            'location' => ['nullable', 'string', 'min:2', 'max:100'],
        ]);

        return ApiResponse::success([
            'suggestion' => $domains->suggestion($data['business_name'], $data['location'] ?? null),
            'base_domain' => config('tenancy.base_domain'),
        ]);
    }

    public function check(Request $request, DomainEngine $domains): JsonResponse
    {
        $data = $request->validate([
            'business_name' => ['required', 'string', 'min:2', 'max:120'],
            'slug' => ['required', 'string', 'min:2', 'max:63'],
            'location' => ['nullable', 'string', 'min:2', 'max:100'],
            'owner_email' => ['nullable', 'email', 'max:255'],
            'registration_attempt_uuid' => ['nullable', 'string', 'max:26'],
        ]);

        try {
            $domains->normalize($data['slug']);
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['slug' => [$exception->getMessage()]]);
        }

        // Reservations must use the same eligibility policy as registration:
        // only addresses generated for the supplied business name.
        if (! $domains->isGeneratedSlug($data['slug'], $data['business_name'], $data['location'] ?? null)) {
            throw ValidationException::withMessages([
                'slug' => ['Choose one of the workspace addresses generated for your business.'],
            ]);
        }

        try {
            $result = $domains->reserve(
                $data['slug'],
                $data['business_name'],
                $data['owner_email'] ?? null,
                $data['registration_attempt_uuid'] ?? null,
                $request->ip(),
                (int) config('tenancy.domain_reservation_minutes', 30),
            );
        } catch (InvalidArgumentException $exception) {
            throw ValidationException::withMessages(['slug' => [$exception->getMessage()]]);
        }

        if ($result['conflict']) {
            return ApiResponse::error(
                'DOMAIN_CONFLICT',
                'The selected domain is no longer available.',
                409,
                ['suggestions' => $result['suggestions']],
            );
        }

        return ApiResponse::success($result);
    }

    /**
     * Resolves a path-based workspace slug (/{slug}) to its public identity so
     * the SPA can scope itself to the correct tenant workspace.
     */
    public function workspace(string $slug): JsonResponse
    {
        $domain = TenantDomain::query()
            ->where('slug', strtolower(trim($slug)))
            ->where('status', 'allocated')
            ->whereHas('tenant', fn ($query) => $query->where('status', 'active'))
            ->with('tenant')
            ->first();

        if ($domain?->tenant === null) {
            throw new NotFoundHttpException;
        }

        return ApiResponse::success([
            'slug' => $domain->slug,
            'name' => $domain->tenant->name,
            'tenant_uuid' => $domain->tenant->uuid,
            'url' => TenantUrl::for($domain->slug),
        ]);
    }

    public function availability(Request $request, DomainEngine $domains): JsonResponse
    {
        $data = $request->validate([
            'slug' => ['required', 'string', 'min:2', 'max:63'],
            'business_name' => ['nullable', 'string', 'min:2', 'max:120'],
            'location' => ['nullable', 'string', 'min:2', 'max:100'],
        ]);

        try {
            $domains->normalize($data['slug']);
        } catch (InvalidArgumentException $exception) {
            return ApiResponse::success(['available' => false, 'reason' => $exception->getMessage()]);
        }

        $generated = isset($data['business_name'])
            ? $domains->isGeneratedSlug($data['slug'], $data['business_name'], $data['location'] ?? null)
            : null;

        // When the business context is supplied, "available" means the slug can
        // actually be registered — not merely unclaimed.
        $available = $domains->isAvailable($data['slug']) && ($generated ?? true);

        return ApiResponse::success([
            'available' => $available,
            'slug' => strtolower(trim($data['slug'])),
            'generated' => $generated,
        ]);
    }
}
