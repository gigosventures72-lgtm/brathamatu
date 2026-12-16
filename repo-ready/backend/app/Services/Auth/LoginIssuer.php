<?php

namespace App\Services\Auth;

use App\Http\Resources\UserResource;
use App\Models\DesktopDevice;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

/**
 * Completes a verified login: establishes either a first-party session
 * (stateful SPA requests) or a Sanctum bearer token (desktop/API clients),
 * including desktop installation binding when applicable.
 */
final class LoginIssuer
{
    /**
     * @return array{user: UserResource, token: ?string, session: bool}
     */
    public function issue(User $user, Request $request, AuditLogger $audit): array
    {
        if ($request->hasSession()) {
            // First-party SPA request: authenticate via the session guard and
            // do not mint a bearer token the browser cannot protect anyway.
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
            $audit->log('auth.login', $user, actorId: $user->id);

            return [
                'user' => new UserResource($user),
                'token' => null,
                'session' => true,
            ];
        }

        $desktop = $request->input('desktop_device');
        $tokenName = 'web';

        if (is_array($desktop)) {
            $tokenName = 'brathamatu-desktop:'.$desktop['installation_id'];
            $tenant = $this->tenantForLogin($user, $request);

            $token = DB::transaction(function () use ($user, $desktop, $tenant, $tokenName, $audit) {
                $device = DesktopDevice::query()
                    ->where('installation_id', $desktop['installation_id'])
                    ->where('user_id', $user->id)
                    ->lockForUpdate()
                    ->first();

                $wasRevoked = $device?->revoked_at !== null || (bool) $device?->reauth_required;
                if (! $device) {
                    $device = DesktopDevice::create([
                        'installation_id' => $desktop['installation_id'],
                        'user_id' => $user->id,
                        'tenant_id' => $tenant?->id,
                        'platform' => $desktop['platform'],
                        'architecture' => $desktop['architecture'],
                        'app_version' => $desktop['app_version'],
                        'last_seen_at' => now(),
                    ]);
                    $audit->log(
                        'desktop_device.registered',
                        $device,
                        after: [
                            'platform' => $device->platform,
                            'architecture' => $device->architecture,
                            'app_version' => $device->app_version,
                        ],
                        tenantId: $device->tenant_id,
                        actorId: $user->id,
                        useContextTenant: false,
                    );
                } else {
                    if ($wasRevoked) {
                        $user->tokens()->where('name', $tokenName)->delete();
                    }

                    $device->forceFill([
                        'tenant_id' => $tenant?->id,
                        'platform' => $desktop['platform'],
                        'architecture' => $desktop['architecture'],
                        'app_version' => $desktop['app_version'],
                        'last_seen_at' => now(),
                        'revoked_at' => null,
                        'revoked_by' => null,
                        'reauth_required' => false,
                    ])->save();

                    if ($wasRevoked) {
                        $audit->log(
                            'desktop_device.reauthenticated',
                            $device,
                            'Successful password login reauthorized the desktop installation.',
                            ['reauth_required' => true],
                            ['reauth_required' => false],
                            tenantId: $device->tenant_id,
                            actorId: $user->id,
                            useContextTenant: false,
                        );
                    }
                }

                return $user->createToken($tokenName);
            });
        } else {
            $requestedName = $request->string('device_name')->toString() ?: 'web';
            $tokenName = str_starts_with($requestedName, 'brathamatu-desktop:') ? 'web' : $requestedName;
            $token = $user->createToken($tokenName);
        }

        $audit->log('auth.login', $user, actorId: $user->id);

        return [
            'user' => new UserResource($user),
            'token' => $token->plainTextToken,
            'session' => false,
        ];
    }

    private function tenantForLogin(User $user, Request $request): ?Tenant
    {
        $requestedTenant = $request->header('X-Tenant-Id');
        if (is_string($requestedTenant) && $requestedTenant !== '') {
            $tenant = Tenant::query()->where('uuid', $requestedTenant)->first();

            return $tenant && $user->isMemberOf($tenant) ? $tenant : null;
        }

        $requestedSlug = $request->header('X-Tenant-Slug');
        if (is_string($requestedSlug) && $requestedSlug !== '') {
            $tenant = TenantDomain::query()
                ->where('slug', strtolower(trim($requestedSlug)))
                ->where('status', 'allocated')
                ->whereHas('tenant', fn ($query) => $query->where('status', 'active'))
                ->first()?->tenant;

            return $tenant && $user->isMemberOf($tenant) ? $tenant : null;
        }

        $tenants = $user->activeTenants();

        return $tenants->count() === 1 ? $tenants->first() : null;
    }
}
