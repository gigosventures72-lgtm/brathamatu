<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Http\Resources\TenantResource;
use App\Mail\UserInvitationMail;
use App\Models\Branch;
use App\Models\Invitation;
use App\Models\Role;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Email\TransactionalEmailService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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
            ->with(['role', 'branch'])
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
        ]);

        $email = Str::lower($data['email']);
        abort_if(
            $tenant->memberships()->whereHas('user', fn ($q) => $q->whereRaw('LOWER(email) = ?', [$email]))->where('status', 'active')->exists(),
            422,
            'This person is already a member of the organisation.'
        );
        abort_if(
            $tenant->invitations()->where('email', $email)->where('status', 'pending')->where('expires_at', '>', now())->exists(),
            422,
            'A pending invitation already exists for this email.'
        );

        $branch = $this->resolveBranch($tenant, $data['branch_id'] ?? null);
        $role = Role::where('slug', $data['role'])->where('scope', 'tenant')->firstOrFail();
        $token = Str::random(48);
        $temporaryPassword = User::whereRaw('LOWER(email) = ?', [$email])->exists()
            ? null
            : Str::password(24);

        $invitation = $tenant->invitations()->create([
            'email' => $email,
            'role_id' => $role->id,
            'branch_id' => $branch?->id,
            'token_hash' => hash('sha256', $token),
            'initial_password_hash' => $temporaryPassword === null ? null : Hash::make($temporaryPassword),
            'invited_by' => $request->user()->id,
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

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
            'branch_id' => $branch?->uuid,
        ], $tenant->id);

        return ApiResponse::success([
            ...$this->payload($invitation->load(['role', 'branch']), $tenant),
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
            'branch_id' => ['present', 'nullable', 'string'],
        ]);

        abort_unless($invitation->isPending(), 422, 'Only active pending invitations can be edited.');

        $role = Role::where('slug', $data['role'])->where('scope', 'tenant')->firstOrFail();
        $branch = $this->resolveBranch($tenant, $data['branch_id'] ?? null);
        $previous = [
            'role' => $invitation->role?->slug,
            'branch_id' => $invitation->branch?->uuid,
        ];

        $invitation->forceFill([
            'role_id' => $role->id,
            'branch_id' => $branch?->id,
        ])->save();
        $invitation->load(['role', 'branch']);

        $audit->log('invitation.updated', $invitation, null, $previous, [
            'role' => $role->slug,
            'branch_id' => $branch?->uuid,
        ], $tenant->id);

        return ApiResponse::success($this->payload($invitation, $tenant));
    }

    public function preview(Request $request, string $token): JsonResponse
    {
        $invitation = Invitation::with(['tenant', 'role', 'branch'])->where('token_hash', hash('sha256', $token))->first();
        abort_if($invitation === null, 404, 'Invitation not found.');

        return ApiResponse::success([
            'invitation_id' => $invitation->uuid,
            'organisation' => $invitation->tenant?->name,
            'email' => $invitation->email,
            'role' => $invitation->role?->name,
            'branch' => $invitation->branch?->name,
            'account_setup_required' => $invitation->initial_password_hash !== null,
            'status' => $invitation->status === 'pending' && $invitation->expires_at->isPast()
                ? 'expired'
                : $invitation->status,
            'expires_at' => $invitation->expires_at?->toIso8601String(),
        ]);
    }

    public function accept(Request $request, string $token, AuditLogger $audit): JsonResponse
    {
        $invitation = Invitation::with(['tenant', 'role', 'branch'])->where('token_hash', hash('sha256', $token))->first();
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

        DB::transaction(function () use ($invitation, $tenant, $user): void {
            $tenant->memberships()->updateOrCreate(
                ['user_id' => $user->id],
                ['status' => 'active', 'joined_at' => now()],
            );

            if ($invitation->role_id !== null) {
                $user->roles()->syncWithoutDetaching([$invitation->role_id => ['tenant_id' => $tenant->id]]);
            }

            if ($invitation->branch_id !== null) {
                DB::table('user_branch_scopes')->insertOrIgnore([
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                    'branch_id' => $invitation->branch_id,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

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
            $invitation = Invitation::with(['tenant', 'role', 'branch'])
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
                ['status' => 'active', 'joined_at' => now()],
            );

            if ($invitation->role_id !== null) {
                $user->roles()->syncWithoutDetaching([$invitation->role_id => ['tenant_id' => $tenant->id]]);
            }
            if ($invitation->branch_id !== null) {
                DB::table('user_branch_scopes')->insertOrIgnore([
                    'tenant_id' => $tenant->id,
                    'user_id' => $user->id,
                    'branch_id' => $invitation->branch_id,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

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
        return [
            'id' => $invitation->uuid,
            'email' => $invitation->email,
            'role' => $invitation->role?->slug,
            'role_name' => $invitation->role?->name,
            'branch_id' => $invitation->branch?->uuid,
            'branch_name' => $invitation->branch?->name,
            'status' => $invitation->isPending() ? 'pending' : ($invitation->expires_at?->isPast() && $invitation->status === 'pending' ? 'expired' : $invitation->status),
            'expires_at' => $invitation->expires_at?->toIso8601String(),
            'accepted_at' => $invitation->accepted_at?->toIso8601String(),
            'created_at' => $invitation->created_at?->toIso8601String(),
        ];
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
