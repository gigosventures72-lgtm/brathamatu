<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Resources\UserResource;
use App\Models\DesktopDevice;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

final class LoginController extends Controller
{
    public function __invoke(LoginRequest $request, AuditLogger $audit): JsonResponse
    {
        $email = strtolower(trim($request->string('email')->toString()));
        $user = User::whereRaw('LOWER(email) = ?', [$email])->first();

        if (! $user || ! Hash::check($request->string('password')->toString(), $user->password)) {
            $audit->log('auth.login_failed', null, null, null, [
                'email' => $email,
            ]);

            throw ValidationException::withMessages([
                'email' => ['These credentials do not match our records.'],
            ]);
        }

        $desktop = $request->validated('desktop_device');
        $tokenName = 'web';

        if (is_array($desktop)) {
            $tokenName = 'brathamatu-desktop:'.$desktop['installation_id'];
            $tenant = $this->tenantForLogin($user, $request);

            $result = DB::transaction(function () use ($user, $desktop, $tenant, $tokenName, $audit): array {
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

                return ['token' => $user->createToken($tokenName)];
            });

            $token = $result['token'];
        } else {
            $requestedName = $request->string('device_name')->toString() ?: 'web';
            $token = $user->createToken(
                str_starts_with($requestedName, 'brathamatu-desktop:') ? 'web' : $requestedName,
            );
        }

        $audit->log('auth.login', $user, actorId: $user->id);

        return ApiResponse::success([
            'user' => new UserResource($user),
            'token' => $token->plainTextToken,
        ]);
    }

    private function tenantForLogin(User $user, LoginRequest $request): ?Tenant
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
