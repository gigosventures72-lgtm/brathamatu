<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Models\PwaInstallation;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PwaInstallationController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'installation_id' => ['required', 'string', 'max:100'],
            'user_agent' => ['nullable', 'string', 'max:500'],
            'platform' => ['nullable', 'string', 'max:50'],
            'tenant_slug' => ['nullable', 'string', 'max:100'],
            'tenant_uuid' => ['nullable', 'string', 'max:26'],
        ]);

        $installation = PwaInstallation::updateOrCreate(
            ['installation_id' => $data['installation_id']],
            [
                'user_agent' => $data['user_agent'] ?? $request->userAgent(),
                'platform' => $data['platform'] ?? $this->detectPlatform($request->userAgent()),
                'tenant_slug' => $data['tenant_slug'] ?? null,
                'tenant_uuid' => $data['tenant_uuid'] ?? null,
                'ip_address' => $request->ip(),
                'last_seen_at' => now(),
            ]
        );

        return ApiResponse::success([
            'installation_id' => $installation->installation_id,
            'uuid' => $installation->uuid,
        ]);
    }

    public function heartbeat(Request $request, string $installationId): JsonResponse
    {
        $installation = PwaInstallation::where('installation_id', $installationId)->first();

        if (! $installation) {
            return ApiResponse::error('NOT_FOUND', 'Installation not found', 404);
        }

        $installation->update(['last_seen_at' => now()]);

        return ApiResponse::success(['status' => 'ok']);
    }

    private function detectPlatform(?string $userAgent): string
    {
        if (! $userAgent) {
            return 'unknown';
        }

        $userAgent = strtolower($userAgent);

        if (str_contains($userAgent, 'android')) {
            return 'android';
        }
        if (str_contains($userAgent, 'iphone') || str_contains($userAgent, 'ipad')) {
            return 'ios';
        }
        if (str_contains($userAgent, 'windows')) {
            return 'windows';
        }
        if (str_contains($userAgent, 'mac')) {
            return 'macos';
        }
        if (str_contains($userAgent, 'linux')) {
            return 'linux';
        }

        return 'web';
    }
}
