<?php

namespace App\Http\Middleware;

use App\Models\DesktopDevice;
use App\Services\Tenancy\TenantContext;
use App\Support\ApiResponse;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

final class EnsureActiveDesktopDevice
{
    private const TOKEN_PREFIX = 'brathamatu-desktop:';

    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        $token = $user?->currentAccessToken();

        if (! $user || ! ($token instanceof PersonalAccessToken)) {
            return $next($request);
        }

        $tokenName = $token->name;
        if (! str_starts_with($tokenName, self::TOKEN_PREFIX)) return $next($request);

        $installationId = substr($tokenName, strlen(self::TOKEN_PREFIX));
        $device = DesktopDevice::query()
            ->where('installation_id', $installationId)
            ->where('user_id', $user->id)
            ->first();

        if (! $device || $device->revoked_at !== null || $device->reauth_required) {
            $token->delete();

            return ApiResponse::error(
                'DESKTOP_DEVICE_REAUTH_REQUIRED',
                'This desktop installation has been revoked. Sign in again with your password to reauthorize it.',
                401,
            );
        }

        $changed = false;
        if ($device->last_seen_at === null || $device->last_seen_at->lt(now()->subMinutes(5))) {
            $device->last_seen_at = now();
            $changed = true;
        }
        $tenant = app(TenantContext::class)->tenant();
        if ($tenant && $device->tenant_id !== $tenant->id) {
            $device->tenant_id = $tenant->id;
            $changed = true;
        }
        if ($changed) $device->save();

        return $next($request);
    }
}
