<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class PlatformUserController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = User::query()
            ->whereHas('roles', fn ($roles) => $roles
                ->where('roles.scope', 'platform')
                ->whereNull('user_roles.tenant_id'))
            ->with(['roles' => fn ($roles) => $roles
                ->where('roles.scope', 'platform')
                ->whereNull('user_roles.tenant_id')])
            ->withCount('memberships');

        if ($search = $request->string('search')->trim()->toString()) {
            $query->where(fn ($q) => $q
                ->where('name', 'like', "%{$search}%")
                ->orWhere('email', 'like', "%{$search}%"));
        }

        $paginator = $query->latest()->paginate(min((int) $request->integer('per_page', 50), 100))->withQueryString();

        return ApiResponse::success(
            collect($paginator->items())->map(fn (User $user) => $this->payload($user))->values(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        );
    }

    public function roles(): JsonResponse
    {
        $roles = Role::query()
            ->where('scope', 'platform')
            ->withCount('permissions')
            ->orderBy('name')
            ->get()
            ->map(fn (Role $role) => [
                'slug' => $role->slug,
                'name' => $role->name,
                'permissions_count' => $role->permissions_count,
            ]);

        return ApiResponse::success($roles);
    }

    public function store(Request $request, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'email', 'max:255'],
            'role_slug' => ['required', 'string', Rule::exists('roles', 'slug')->where('scope', 'platform')],
        ]);

        $email = strtolower(trim($data['email']));

        if (User::query()->whereRaw('LOWER(email) = ?', [$email])->exists()) {
            throw ValidationException::withMessages([
                'email' => ['A user with this email already exists — open their profile to assign a platform role instead.'],
            ]);
        }

        $this->assertCanGrantSuperAdmin($request, $data['role_slug']);

        $role = Role::where('slug', $data['role_slug'])->where('scope', 'platform')->firstOrFail();

        $user = DB::transaction(function () use ($data, $email, $role): User {
            $user = new User;
            $user->forceFill([
                'name' => trim($data['name']),
                'email' => $email,
                'password' => Str::random(48),
                'email_verified_at' => now(),
                'must_change_password' => true,
            ]);
            $user->save();
            $this->attachPlatformRole($user, $role);

            return $user;
        });

        Password::sendResetLink(['email' => $email]);

        $audit->log('platform.user.invited', $user, null, null, [
            'email' => $email,
            'role' => $role->slug,
        ]);

        return ApiResponse::success($this->payload($user->fresh('roles')), 201);
    }

    public function assignRole(Request $request, User $user, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'role_slug' => ['required', 'string', Rule::exists('roles', 'slug')->where('scope', 'platform')],
        ]);

        $this->assertCanGrantSuperAdmin($request, $data['role_slug']);
        $role = Role::where('slug', $data['role_slug'])->where('scope', 'platform')->firstOrFail();
        $this->attachPlatformRole($user, $role);

        $audit->log('platform.user.role.assigned', $user, null, null, [
            'role' => $role->slug,
            'email' => $user->email,
        ]);

        return ApiResponse::success($this->payload($user->fresh('roles')));
    }

    public function revokeRole(Request $request, User $user, string $roleSlug, AuditLogger $audit): JsonResponse
    {
        $role = Role::where('slug', $roleSlug)->where('scope', 'platform')->firstOrFail();

        if ($role->slug === 'super-admin') {
            abort_unless($request->user()->isPlatformAdmin(), 403, 'Only a super-admin can revoke the super-admin role.');
            abort_if($user->id === $request->user()->id, 422, 'You cannot revoke your own super-admin role.');
            abort_if($this->superAdminCount() <= 1, 422, 'At least one super-admin must remain.');
        }

        DB::table('user_roles')
            ->where('user_id', $user->id)
            ->where('role_id', $role->id)
            ->whereNull('tenant_id')
            ->delete();

        $audit->log('platform.user.role.revoked', $user, null, null, [
            'role' => $role->slug,
            'email' => $user->email,
        ]);

        return ApiResponse::success($this->payload($user->fresh('roles')));
    }

    private function attachPlatformRole(User $user, Role $role): void
    {
        $exists = DB::table('user_roles')
            ->where('user_id', $user->id)
            ->where('role_id', $role->id)
            ->whereNull('tenant_id')
            ->exists();

        if (! $exists) {
            $user->roles()->attach($role->id, ['tenant_id' => null]);
        }
    }

    private function assertCanGrantSuperAdmin(Request $request, string $roleSlug): void
    {
        if ($roleSlug === 'super-admin') {
            abort_unless($request->user()->isPlatformAdmin(), 403, 'Only a super-admin can grant the super-admin role.');
        }
    }

    private function superAdminCount(): int
    {
        return User::query()
            ->whereHas('roles', fn ($roles) => $roles
                ->where('roles.slug', 'super-admin')
                ->whereNull('user_roles.tenant_id'))
            ->count();
    }

    private function payload(User $user): array
    {
        return [
            'id' => $user->uuid,
            'name' => $user->name,
            'email' => $user->email,
            'email_verified' => $user->email_verified_at !== null,
            'must_change_password' => (bool) $user->must_change_password,
            'tenant_memberships' => (int) ($user->memberships_count ?? 0),
            'roles' => $user->roles
                ->map(fn (Role $role) => ['slug' => $role->slug, 'name' => $role->name])
                ->values()
                ->all(),
            'created_at' => $user->created_at?->toIso8601String(),
        ];
    }
}
