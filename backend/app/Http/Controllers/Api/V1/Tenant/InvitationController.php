<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Http\Resources\TenantResource;
use App\Mail\UserInvitationMail;
use App\Models\Branch;
use App\Models\Department;
use App\Models\Invitation;
use App\Models\PosTerminal;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use App\Models\UserPermissionOverride;
use App\Services\Audit\AuditLogger;
use App\Services\Email\TransactionalEmailService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

final class InvitationController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');

        $invitations = $tenant->invitations()
            ->with(['role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes'])
            ->latest()
            ->get()
            ->map(fn (Invitation $invitation) => $this->payload($invitation, $tenant));

        return ApiResponse::success($invitations);
    }

    public function store(Request $request, Tenant $tenant, AuditLogger $audit, TransactionalEmailService $emails): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');

        $data = $request->validate([
            'email' => ['required', 'email', 'max:255'],
            'role' => [
                'required',
                'string',
                Rule::exists('roles', 'slug')->where('scope', 'tenant'),
                Rule::notIn(['business-owner']),
            ],
            'branch_id' => ['nullable', 'string'],
            'branch_ids' => ['sometimes', 'array', 'max:100'],
            'branch_ids.*' => ['required', 'string', 'distinct'],
            'activity_ids' => ['sometimes', 'array', 'max:100'],
            'activity_ids.*' => ['required', 'string', 'distinct'],
            'department_ids' => ['sometimes', 'array', 'max:100'],
            'department_ids.*' => ['required', 'string', 'distinct'],
            'terminal_ids' => ['sometimes', 'array', 'max:100'],
            'terminal_ids.*' => ['required', 'string', 'distinct'],
            'permissions' => ['sometimes', 'array', 'max:20'],
            'permissions.*' => ['string', Rule::in(UserPermissionOverride::GRANTABLE_PERMISSIONS)],
            'discount_limit_percent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
        ]);

        $email = Str::lower($data['email']);
        abort_if(
            $tenant->memberships()->whereHas('user', fn ($q) => $q->whereRaw('LOWER(email) = ?', [$email]))->where('status', 'active')->exists(),
            422,
            'This person is already a member of the organisation.'
        );
        abort_if(
            $tenant->memberships()->whereHas('user', fn ($q) => $q->whereRaw('LOWER(email) = ?', [$email]))->where('status', 'archived')->exists(),
            422,
            'This person has an archived membership. Restore their membership instead of inviting them again.'
        );
        abort_if(
            $tenant->invitations()->where('email', $email)->where('status', 'pending')->where('expires_at', '>', now())->exists(),
            422,
            'A pending invitation already exists for this email.'
        );

        $branchIds = array_key_exists('branch_ids', $data)
            ? $this->resolveBranchIds($tenant, $data['branch_ids'] ?? [])
            : array_filter([$this->resolveBranch($tenant, $data['branch_id'] ?? null)?->id]);
        $activityIds = $this->resolveActivityIds($tenant, $data['activity_ids'] ?? []);
        $departmentIds = $this->resolveDepartmentIds($tenant, $data['department_ids'] ?? []);
        $terminalIds = array_key_exists('terminal_ids', $data)
            ? $this->resolveTerminalIds($tenant, $data['terminal_ids'] ?? [])
            : null;
        $role = Role::where('slug', $data['role'])->where('scope', 'tenant')->firstOrFail();
        $token = Str::random(48);
        $temporaryPassword = User::whereRaw('LOWER(email) = ?', [$email])->exists()
            ? null
            : Str::password(24);

        $invitation = DB::transaction(function () use ($tenant, $email, $role, $branchIds, $activityIds, $departmentIds, $terminalIds, $token, $temporaryPassword, $request, $data): Invitation {
            $invitation = $tenant->invitations()->create([
                'email' => $email,
                'role_id' => $role->id,
                'permissions' => array_values($data['permissions'] ?? []),
                'discount_limit_percent' => $data['discount_limit_percent'] ?? null,
                'branch_id' => count($branchIds) === 1 ? $branchIds[0] : null,
                'token_hash' => hash('sha256', $token),
                'initial_password_hash' => $temporaryPassword === null ? null : Hash::make($temporaryPassword),
                'invited_by' => $request->user()->id,
                'status' => 'pending',
                'expires_at' => now()->addDays(7),
            ]);

            $this->syncScopes($invitation, $branchIds, $activityIds, $departmentIds, $terminalIds);

            return $invitation;
        });

        $acceptUrl = rtrim((string) config('marketing.app_url'), '/').'/invitations/accept?token='.$token;
        $delivery = $emails->queue(
            new UserInvitationMail(
                $invitation->email,
                $tenant->name,
                $role->name,
                $acceptUrl,
                $invitation->expires_at->toIso8601String(),
                $temporaryPassword,
            ),
            $invitation->email,
            'tenant.invitation',
            [
                'recipient_email' => $invitation->email,
                'organisation_name' => $tenant->name,
                'role_name' => $role->name,
                'accept_url' => $acceptUrl,
                'expires_at' => $invitation->expires_at->toIso8601String(),
                'initial_password' => $temporaryPassword,
            ],
            $invitation->expires_at,
        );

        $audit->log('invitation.created', $invitation, null, null, [
            'email' => $invitation->email,
            'role' => $role->slug,
            'branch_ids' => $invitation->branchScopes()->pluck('uuid')->all(),
            'activity_ids' => $invitation->activityScopes()->pluck('uuid')->all(),
            'department_ids' => $invitation->departmentScopes()->pluck('uuid')->all(),
            'terminal_ids' => $invitation->terminalScopes()->pluck('uuid')->all(),
        ], $tenant->id);

        return ApiResponse::success([
            ...$this->payload($invitation->load(['role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes']), $tenant),
            'email_status' => $delivery->status,
        ], 201);
    }

    public function update(
        Request $request,
        Tenant $tenant,
        Invitation $invitation,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertBelongsToTenant($tenant, $invitation);

        $data = $request->validate([
            'role' => [
                'required',
                'string',
                Rule::exists('roles', 'slug')->where('scope', 'tenant'),
                Rule::notIn(['business-owner']),
            ],
            'branch_id' => ['sometimes', 'nullable', 'string'],
            'branch_ids' => ['sometimes', 'array', 'max:100'],
            'branch_ids.*' => ['required', 'string', 'distinct'],
            'activity_ids' => ['sometimes', 'array', 'max:100'],
            'activity_ids.*' => ['required', 'string', 'distinct'],
            'department_ids' => ['sometimes', 'array', 'max:100'],
            'department_ids.*' => ['required', 'string', 'distinct'],
            'terminal_ids' => ['sometimes', 'array', 'max:100'],
            'terminal_ids.*' => ['required', 'string', 'distinct'],
            'permissions' => ['sometimes', 'array', 'max:20'],
            'permissions.*' => ['string', Rule::in(UserPermissionOverride::GRANTABLE_PERMISSIONS)],
            'discount_limit_percent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
        ]);

        abort_unless($invitation->isPending(), 422, 'Only active pending invitations can be edited.');

        $role = Role::where('slug', $data['role'])->where('scope', 'tenant')->firstOrFail();
        $branchIds = null;
        if (array_key_exists('branch_ids', $data)) {
            $branchIds = $this->resolveBranchIds($tenant, $data['branch_ids'] ?? []);
        } elseif (array_key_exists('branch_id', $data)) {
            $branchIds = array_filter([$this->resolveBranch($tenant, $data['branch_id'] ?? null)?->id]);
        }
        $activityIds = array_key_exists('activity_ids', $data)
            ? $this->resolveActivityIds($tenant, $data['activity_ids'] ?? [])
            : null;
        $departmentIds = array_key_exists('department_ids', $data)
            ? $this->resolveDepartmentIds($tenant, $data['department_ids'] ?? [])
            : null;
        $terminalIds = array_key_exists('terminal_ids', $data)
            ? $this->resolveTerminalIds($tenant, $data['terminal_ids'] ?? [])
            : null;

        $invitation->load(['branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes']);
        $previous = [
            'role' => $invitation->role?->slug,
            'branch_ids' => $invitation->branchScopes->pluck('uuid')->values()->all(),
            'activity_ids' => $invitation->activityScopes->pluck('uuid')->values()->all(),
            'department_ids' => $invitation->departmentScopes->pluck('uuid')->values()->all(),
            'terminal_ids' => $invitation->terminalScopes->pluck('uuid')->values()->all(),
        ];

        DB::transaction(function () use ($invitation, $role, $branchIds, $activityIds, $departmentIds, $terminalIds, $data): void {
            $invitation->forceFill([
                'role_id' => $role->id,
                ...($branchIds !== null ? ['branch_id' => count($branchIds) === 1 ? $branchIds[0] : null] : []),
                ...(array_key_exists('permissions', $data) ? ['permissions' => array_values($data['permissions'] ?? [])] : []),
                ...(array_key_exists('discount_limit_percent', $data)
                    ? ['discount_limit_percent' => $data['discount_limit_percent']]
                    : []),
            ])->save();

            $this->syncScopes($invitation, $branchIds, $activityIds, $departmentIds, $terminalIds);
        });
        $invitation->load(['role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes']);

        $audit->log('invitation.updated', $invitation, null, $previous, [
            'role' => $role->slug,
            'branch_ids' => $invitation->branchScopes->pluck('uuid')->values()->all(),
            'activity_ids' => $invitation->activityScopes->pluck('uuid')->values()->all(),
            'department_ids' => $invitation->departmentScopes->pluck('uuid')->values()->all(),
            'terminal_ids' => $invitation->terminalScopes->pluck('uuid')->values()->all(),
        ], $tenant->id);

        return ApiResponse::success($this->payload($invitation, $tenant));
    }

    public function preview(Request $request, string $token): JsonResponse
    {
        $invitation = Invitation::with(['tenant', 'role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes'])
            ->where('token_hash', hash('sha256', $token))
            ->first();
        abort_if($invitation === null, 404, 'Invitation not found.');

        return ApiResponse::success([
            'invitation_id' => $invitation->uuid,
            'organisation' => $invitation->tenant?->name,
            'email' => $invitation->email,
            'role' => $invitation->role?->name,
            'branch' => $invitation->branch?->name,
            'branches' => $this->invitationBranchRecords($invitation)->pluck('name')->values(),
            'activities' => $invitation->activityScopes->pluck('name')->values(),
            'departments' => $invitation->departmentScopes->pluck('name')->values(),
            'terminals' => $invitation->terminalScopes->pluck('name')->values(),
            'account_setup_required' => $invitation->initial_password_hash !== null,
            'status' => $invitation->status === 'pending' && $invitation->expires_at->isPast()
                ? 'expired'
                : $invitation->status,
            'expires_at' => $invitation->expires_at?->toIso8601String(),
        ]);
    }

    public function accept(Request $request, string $token, AuditLogger $audit): JsonResponse
    {
        $invitation = Invitation::with(['tenant', 'role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes'])
            ->where('token_hash', hash('sha256', $token))
            ->first();
        abort_if($invitation === null, 404, 'Invitation not found.');

        if ($invitation->status !== 'pending') {
            abort(422, 'This invitation has already been used or revoked.');
        }

        if ($invitation->expires_at->isPast()) {
            $invitation->update(['status' => 'expired']);

            abort(422, 'This invitation has expired. Ask an administrator to send a new one.');
        }

        /** @var User $user */
        $user = $request->user();
        abort_unless(Str::lower($user->email) === Str::lower($invitation->email), 403, 'This invitation was sent to a different email address.');

        $tenant = $invitation->tenant;

        abort_if(
            $tenant->memberships()->where('user_id', $user->id)->where('status', 'archived')->exists(),
            422,
            'Your membership in this organisation is archived. Ask an administrator to restore it.'
        );

        DB::transaction(function () use ($invitation, $tenant, $user): void {
            $tenant->memberships()->updateOrCreate(
                ['user_id' => $user->id],
                [
                    'status' => 'active',
                    'joined_at' => now(),
                    ...($invitation->discount_limit_percent !== null
                        ? ['discount_limit_percent' => $invitation->discount_limit_percent]
                        : []),
                ],
            );

            if ($invitation->role_id !== null) {
                $user->roles()->syncWithoutDetaching([$invitation->role_id => ['tenant_id' => $tenant->id]]);
            }

            $this->applyScopesToUser($invitation, $tenant, $user);
            UserPermissionOverride::syncGrantableOverrides($user, $tenant, $invitation->permissions ?? []);

            $invitation->update([
                'status' => 'accepted',
                'accepted_at' => now(),
                'accepted_by' => $user->id,
            ]);
        });

        $audit->log('invitation.accepted', $invitation, null, null, [
            'email' => $invitation->email,
            'tenant' => $tenant->name,
        ], $tenant->id);

        return ApiResponse::success(new TenantResource($tenant->loadCount(['members', 'branches'])));
    }

    public function activate(Request $request, string $token, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'],
        ]);

        $result = DB::transaction(function () use ($token, $data): array {
            $invitation = Invitation::with(['tenant', 'role', 'branch', 'branchScopes', 'activityScopes', 'departmentScopes', 'terminalScopes'])
                ->where('token_hash', hash('sha256', $token))
                ->lockForUpdate()
                ->first();
            abort_if($invitation === null, 404, 'Invitation not found.');

            if ($invitation->status !== 'pending') {
                abort(422, 'This invitation has already been used or revoked.');
            }
            if ($invitation->expires_at->isPast()) {
                $invitation->update(['status' => 'expired']);

                return ['expired' => true];
            }

            if (User::whereRaw('LOWER(email) = ?', [strtolower($invitation->email)])->exists()) {
                $invitation->forceFill(['initial_password_hash' => null])->save();

                return ['existing_user' => true];
            }
            if ($invitation->initial_password_hash === null) {
                return ['temporary_password_unavailable' => true];
            }

            $tenant = $invitation->tenant;
            $user = new User;
            $user->forceFill([
                'name' => $data['name'],
                'email' => strtolower($invitation->email),
                'password' => $invitation->initial_password_hash,
                'email_verified_at' => now(),
                'must_change_password' => true,
            ]);
            $user->save();

            $tenant->memberships()->updateOrCreate(
                ['user_id' => $user->id],
                [
                    'status' => 'active',
                    'joined_at' => now(),
                    ...($invitation->discount_limit_percent !== null
                        ? ['discount_limit_percent' => $invitation->discount_limit_percent]
                        : []),
                ],
            );

            if ($invitation->role_id !== null) {
                $user->roles()->syncWithoutDetaching([$invitation->role_id => ['tenant_id' => $tenant->id]]);
            }
            $this->applyScopesToUser($invitation, $tenant, $user);
            UserPermissionOverride::syncGrantableOverrides($user, $tenant, $invitation->permissions ?? []);

            $invitation->forceFill([
                'status' => 'accepted',
                'accepted_at' => now(),
                'accepted_by' => $user->id,
                'initial_password_hash' => null,
            ])->save();

            return ['expired' => false, 'existing_user' => false, 'invitation' => $invitation, 'tenant' => $tenant];
        });

        if ($result['expired'] ?? false) {
            abort(422, 'This invitation has expired.');
        }
        if ($result['existing_user'] ?? false) {
            abort(409, 'An account already exists for this email. Sign in and reopen the invitation to accept it.');
        }
        if ($result['temporary_password_unavailable'] ?? false) {
            abort(409, 'This invitation has no temporary password. Ask the organisation administrator to resend it.');
        }

        /** @var Invitation $invitation */
        $invitation = $result['invitation'];
        /** @var Tenant $tenant */
        $tenant = $result['tenant'];
        $audit->log('invitation.accepted', $invitation, null, null, [
            'email' => $invitation->email,
            'tenant' => $tenant->name,
        ], $tenant->id);

        return ApiResponse::success(['activated' => true, 'email' => $invitation->email]);
    }

    public function resend(
        Request $request,
        Tenant $tenant,
        Invitation $invitation,
        AuditLogger $audit,
        TransactionalEmailService $emails,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertBelongsToTenant($tenant, $invitation);

        abort_unless($invitation->status === 'pending', 422, 'Only pending invitations can be resent.');
        if ($invitation->last_sent_at !== null && $invitation->last_sent_at->diffInSeconds(now()) < 60) {
            abort(422, 'Please wait before resending this invitation.');
        }
        if ($invitation->resend_count >= 5) {
            abort(422, 'The maximum resend limit has been reached.');
        }

        $invitation->forceFill([
            'last_sent_at' => now(),
            'resend_count' => $invitation->resend_count + 1,
        ])->save();

        $token = Str::random(48);
        $invitation->forceFill([
            'token_hash' => hash('sha256', $token),
            'expires_at' => now()->addDays(7),
        ])->save();

        $temporaryPassword = User::whereRaw('LOWER(email) = ?', [strtolower($invitation->email)])->exists()
            ? null
            : Str::password(24);
        $invitation->forceFill([
            'initial_password_hash' => $temporaryPassword === null ? null : Hash::make($temporaryPassword),
        ])->save();

        $acceptUrl = rtrim((string) config('marketing.app_url'), '/').'/invitations/accept?token='.$token;
        $roleName = $invitation->role?->name ?: 'Team member';
        $delivery = $emails->queue(
            new UserInvitationMail(
                $invitation->email,
                $tenant->name,
                $roleName,
                $acceptUrl,
                $invitation->expires_at->toIso8601String(),
                $temporaryPassword,
            ),
            $invitation->email,
            'tenant.invitation',
            [
                'recipient_email' => $invitation->email,
                'organisation_name' => $tenant->name,
                'role_name' => $roleName,
                'accept_url' => $acceptUrl,
                'expires_at' => $invitation->expires_at->toIso8601String(),
                'initial_password' => $temporaryPassword,
            ],
            $invitation->expires_at,
        );

        $audit->log('invitation.resent', $invitation, null, null, ['email' => $invitation->email], $tenant->id);

        return ApiResponse::success(['email_status' => $delivery->status, 'status' => 'pending']);
    }

    public function revoke(Request $request, Tenant $tenant, Invitation $invitation, AuditLogger $audit): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.users.manage');
        $this->assertBelongsToTenant($tenant, $invitation);

        abort_unless($invitation->status === 'pending', 422, 'Only pending invitations can be revoked.');

        $invitation->forceFill([
            'status' => 'revoked',
            'revoked_at' => now(),
            'initial_password_hash' => null,
        ])->save();
        $audit->log('invitation.revoked', $invitation, null, null, ['email' => $invitation->email], $tenant->id);

        return ApiResponse::success(['status' => 'revoked']);
    }

    private function payload(Invitation $invitation, Tenant $tenant): array
    {
        $branches = $this->invitationBranchRecords($invitation);

        return [
            'id' => $invitation->uuid,
            'email' => $invitation->email,
            'role' => $invitation->role?->slug,
            'role_name' => $invitation->role?->name,
            'branch_id' => $invitation->branch?->uuid,
            'branch_name' => $invitation->branch?->name,
            'branch_ids' => $branches->pluck('id')->values(),
            'branches' => $branches,
            'activity_ids' => $invitation->activityScopes->pluck('uuid')->values(),
            'activities' => $invitation->activityScopes->map(fn (TenantActivity $activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
            ])->values(),
            'department_ids' => $invitation->departmentScopes->pluck('uuid')->values(),
            'departments' => $invitation->departmentScopes->map(fn (Department $department): array => [
                'id' => $department->uuid,
                'name' => $department->name,
            ])->values(),
            'terminal_ids' => $invitation->terminalScopes->pluck('uuid')->values(),
            'terminals' => $invitation->terminalScopes->map(fn (PosTerminal $terminal): array => [
                'id' => $terminal->uuid,
                'name' => $terminal->name,
            ])->values(),
            'permissions' => $invitation->permissions ?? [],
            'discount_limit_percent' => $invitation->discount_limit_percent !== null
                ? (float) $invitation->discount_limit_percent
                : null,
            'status' => $invitation->isPending() ? 'pending' : ($invitation->expires_at?->isPast() && $invitation->status === 'pending' ? 'expired' : $invitation->status),
            'expires_at' => $invitation->expires_at?->toIso8601String(),
            'accepted_at' => $invitation->accepted_at?->toIso8601String(),
            'created_at' => $invitation->created_at?->toIso8601String(),
        ];
    }

    private function invitationBranchRecords(Invitation $invitation): Collection
    {
        $branches = $invitation->relationLoaded('branchScopes')
            ? $invitation->branchScopes
            : $invitation->branchScopes()->get();

        $records = $branches->map(fn (Branch $branch): array => [
            'id' => $branch->uuid,
            'name' => $branch->name,
        ])->values();

        if ($invitation->branch !== null && ! $records->contains('id', $invitation->branch->uuid)) {
            $records->push(['id' => $invitation->branch->uuid, 'name' => $invitation->branch->name]);
        }

        return $records;
    }

    private function syncScopes(
        Invitation $invitation,
        ?array $branchIds,
        ?array $activityIds,
        ?array $departmentIds,
        ?array $terminalIds = null,
    ): void {
        $now = now();

        if ($branchIds !== null) {
            DB::table('invitation_branch_scopes')->where('invitation_id', $invitation->id)->delete();
            foreach (array_unique($branchIds) as $branchId) {
                DB::table('invitation_branch_scopes')->insertOrIgnore([
                    'tenant_id' => $invitation->tenant_id,
                    'invitation_id' => $invitation->id,
                    'branch_id' => $branchId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        if ($activityIds !== null) {
            DB::table('invitation_activity_scopes')->where('invitation_id', $invitation->id)->delete();
            foreach (array_unique($activityIds) as $activityId) {
                DB::table('invitation_activity_scopes')->insertOrIgnore([
                    'tenant_id' => $invitation->tenant_id,
                    'invitation_id' => $invitation->id,
                    'tenant_activity_id' => $activityId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        if ($departmentIds !== null) {
            DB::table('invitation_department_scopes')->where('invitation_id', $invitation->id)->delete();
            foreach (array_unique($departmentIds) as $departmentId) {
                DB::table('invitation_department_scopes')->insertOrIgnore([
                    'tenant_id' => $invitation->tenant_id,
                    'invitation_id' => $invitation->id,
                    'department_id' => $departmentId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }

        if ($terminalIds !== null) {
            DB::table('invitation_terminal_scopes')->where('invitation_id', $invitation->id)->delete();
            foreach (array_unique($terminalIds) as $terminalId) {
                DB::table('invitation_terminal_scopes')->insertOrIgnore([
                    'tenant_id' => $invitation->tenant_id,
                    'invitation_id' => $invitation->id,
                    'pos_terminal_id' => $terminalId,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
    }

    private function applyScopesToUser(Invitation $invitation, Tenant $tenant, User $user): void
    {
        $branchIds = $invitation->branchScopes->pluck('id')->all();
        if ($invitation->branch_id !== null) {
            $branchIds[] = $invitation->branch_id;
        }

        $now = now();
        foreach (array_unique($branchIds) as $branchId) {
            DB::table('user_branch_scopes')->insertOrIgnore([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'branch_id' => $branchId,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        foreach ($invitation->activityScopes as $activity) {
            DB::table('user_activity_scopes')->insertOrIgnore([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'tenant_activity_id' => $activity->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        foreach ($invitation->departmentScopes as $department) {
            DB::table('user_department_scopes')->insertOrIgnore([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'department_id' => $department->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        foreach ($invitation->terminalScopes as $terminal) {
            DB::table('user_terminal_scopes')->insertOrIgnore([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'pos_terminal_id' => $terminal->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    private function resolveBranchIds(Tenant $tenant, array $uuids): array
    {
        $uuids = array_values(array_unique($uuids));
        $ids = Branch::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
        abort_if(count($ids) !== count($uuids), 422, 'One or more branches do not belong to this organisation.');

        return $ids;
    }

    private function resolveActivityIds(Tenant $tenant, array $uuids): array
    {
        $uuids = array_values(array_unique($uuids));
        $ids = TenantActivity::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
        abort_if(count($ids) !== count($uuids), 422, 'One or more activities do not belong to this organisation.');

        return $ids;
    }

    private function resolveDepartmentIds(Tenant $tenant, array $uuids): array
    {
        $uuids = array_values(array_unique($uuids));
        $ids = Department::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
        abort_if(count($ids) !== count($uuids), 422, 'One or more departments do not belong to this organisation.');

        return $ids;
    }

    private function resolveTerminalIds(Tenant $tenant, array $uuids): array
    {
        $uuids = array_values(array_unique($uuids));
        $ids = PosTerminal::where('tenant_id', $tenant->id)->whereIn('uuid', $uuids)->pluck('id')->all();
        abort_if(count($ids) !== count($uuids), 422, 'One or more terminals do not belong to this organisation.');

        return $ids;
    }

    private function resolveBranch(Tenant $tenant, ?string $uuid): ?Branch
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        $branch = Branch::where('tenant_id', $tenant->id)->where('uuid', $uuid)->first();
        abort_if($branch === null, 422, 'The selected branch does not belong to this organisation.');

        return $branch;
    }
}
