<?php

namespace App\Services\Agents;

use App\Models\AgentEarning;
use App\Models\AgentPayout;
use App\Models\AgentProfile;
use App\Models\AgentReferral;
use App\Models\Payment;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Notifications\NotificationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class AgentService
{
    public function __construct(
        private readonly NotificationService $notifications,
        private readonly AuditLogger $audit,
    ) {}

    /**
     * Self-service agent registration. The account stays `pending` until a
     * platform admin activates it — admin approval is the verification gate.
     *
     * @param  array{name: string, email: string, password: string, phone?: string|null}  $data
     * @return array{user: User, profile: AgentProfile}
     */
    public function register(array $data): array
    {
        return DB::transaction(function () use ($data): array {
            $user = new User;
            $user->forceFill([
                'name' => $data['name'],
                'email' => strtolower(trim($data['email'])),
                'password' => $data['password'],
                'email_verified_at' => now(),
                'must_change_password' => false,
            ]);
            $user->save();
            $user->assignRole('referral-agent');

            $profile = AgentProfile::create([
                'user_id' => $user->id,
                'referral_code' => $this->generateCode(),
                'status' => AgentProfile::STATUS_PENDING,
                'phone' => $data['phone'] ?? null,
            ]);

            $this->audit->log('agent.registered', $profile, null, null, [
                'referral_code' => $profile->referral_code,
            ], null, $user->id, false);

            return ['user' => $user, 'profile' => $profile];
        });
    }

    /**
     * Platform-admin creation path: account is active immediately with the
     * supplied commission configuration.
     *
     * @param  array{name: string, email: string, password: string, phone?: string|null, commission_type?: string, commission_value?: float, notes?: string|null}  $data
     */
    public function createForPlatform(array $data): array
    {
        return DB::transaction(function () use ($data): array {
            $user = new User;
            $user->forceFill([
                'name' => $data['name'],
                'email' => strtolower(trim($data['email'])),
                'password' => $data['password'],
                'email_verified_at' => now(),
                'must_change_password' => false,
            ]);
            $user->save();
            $user->assignRole('referral-agent');

            $profile = AgentProfile::create([
                'user_id' => $user->id,
                'referral_code' => $this->generateCode(),
                'status' => AgentProfile::STATUS_ACTIVE,
                'commission_type' => $data['commission_type'] ?? AgentProfile::COMMISSION_FLAT,
                'commission_value' => $data['commission_value'] ?? 0,
                'phone' => $data['phone'] ?? null,
                'notes' => $data['notes'] ?? null,
            ]);

            $this->audit->log('agent.created_by_platform', $profile, null, null, [
                'referral_code' => $profile->referral_code,
            ], null, auth()->id(), false);

            return ['user' => $user, 'profile' => $profile];
        });
    }

    public function generateCode(): string
    {
        do {
            $code = 'AGT-'.Str::upper(Str::random(6));
        } while (AgentProfile::where('referral_code', $code)->exists());

        return $code;
    }

    public function shareUrl(AgentProfile $profile): string
    {
        $base = rtrim((string) config('marketing.app_url', config('app.url')), '/');

        return $base.'/register?ref='.urlencode($profile->referral_code);
    }

    /**
     * Resolve an agent profile from a referral code entered at registration.
     * Agent codes carry the AGT- prefix so they can never collide with the
     * 8-character tenant codes.
     */
    public function findByCode(string $code): ?AgentProfile
    {
        $code = strtoupper(trim($code));
        if ($code === '' || ! str_starts_with($code, 'AGT-')) {
            return null;
        }

        return AgentProfile::where('referral_code', $code)->first();
    }

    /**
     * Attribute a freshly provisioned tenant to an agent. Idempotent via the
     * unique tenant_id index; suspended agents still accrue referrals but the
     * platform admin decides whether to reward them.
     */
    public function attribute(Tenant $referred, ?string $code): ?AgentReferral
    {
        $profile = $this->findByCode((string) $code);
        // Only active agents earn attribution; pending/suspended codes are
        // treated as unknown so registration is never blocked by them.
        if ($profile === null || ! $profile->isActive()) {
            return null;
        }

        $referral = DB::transaction(function () use ($profile, $referred, $code): AgentReferral {
            return AgentReferral::firstOrCreate(
                ['tenant_id' => $referred->id],
                [
                    'agent_profile_id' => $profile->id,
                    'referral_code' => strtoupper(trim((string) $code)),
                    'status' => AgentReferral::STATUS_SIGNED_UP,
                ],
            );
        });

        if ($referral->wasRecentlyCreated) {
            $this->notifications->notify(
                $profile->user,
                'agent_referral',
                'New referral signup',
                ($referred->name ?? 'A new business').' registered using your agent link.',
                [
                    'event' => 'agent_referral',
                    'referral_uuid' => $referral->uuid,
                    'referred_tenant' => $referred->name,
                ],
                null,
            );
        }

        return $referral;
    }

    /**
     * Mark a referral as rewarded and create the agent's earning. The amount
     * is computed from the agent's commission configuration: flat amount, or
     * a percentage of the referred tenant's succeeded payments to date.
     */
    public function reward(AgentReferral $referral, ?float $overrideAmount = null): AgentEarning
    {
        if ($referral->status === AgentReferral::STATUS_REWARDED) {
            $existing = $referral->earning;
            if ($existing !== null) {
                return $existing;
            }
        }

        if ($referral->status === AgentReferral::STATUS_VOIDED) {
            throw ValidationException::withMessages(['status' => ['Voided referrals cannot be rewarded.']]);
        }

        return DB::transaction(function () use ($referral, $overrideAmount): AgentEarning {
            $profile = $referral->agent()->lockForUpdate()->firstOrFail();
            $referral = AgentReferral::whereKey($referral->id)->lockForUpdate()->firstOrFail();

            $amount = $overrideAmount ?? $this->commissionAmount($profile, $referral->tenant);

            $earning = AgentEarning::create([
                'agent_profile_id' => $profile->id,
                'agent_referral_id' => $referral->id,
                'referred_tenant_id' => $referral->tenant_id,
                'amount' => round(max(0, $amount), 2),
                'status' => AgentEarning::STATUS_APPROVED,
            ]);

            $referral->forceFill(['status' => AgentReferral::STATUS_REWARDED])->save();

            return $earning;
        });
    }

    public function void(AgentReferral $referral): void
    {
        DB::transaction(function () use ($referral): void {
            $referral = AgentReferral::whereKey($referral->id)->lockForUpdate()->firstOrFail();
            $referral->forceFill(['status' => AgentReferral::STATUS_VOIDED])->save();

            AgentEarning::where('agent_referral_id', $referral->id)
                ->where('status', '!=', AgentEarning::STATUS_PAID)
                ->update(['status' => AgentEarning::STATUS_VOID]);
        });
    }

    /**
     * Agent payout request: withdraws the full approved, unpaid earnings
     * balance. Earnings are attached to the payout immediately so concurrent
     * requests cannot double-spend the same balance.
     */
    public function requestPayout(AgentProfile $profile): AgentPayout
    {
        return DB::transaction(function () use ($profile): AgentPayout {
            $earnings = AgentEarning::where('agent_profile_id', $profile->id)
                ->where('status', AgentEarning::STATUS_APPROVED)
                ->whereNull('payout_id')
                ->lockForUpdate()
                ->get();

            $total = round((float) $earnings->sum('amount'), 2);
            if ($total <= 0) {
                throw ValidationException::withMessages(['payout' => ['You have no approved earnings available for payout.']]);
            }

            $payout = AgentPayout::create([
                'agent_profile_id' => $profile->id,
                'amount' => $total,
                'status' => AgentPayout::STATUS_REQUESTED,
                'method' => $profile->payout_method,
                'account_details' => $profile->payout_account,
            ]);

            AgentEarning::whereIn('id', $earnings->pluck('id'))
                ->update(['payout_id' => $payout->id]);

            return $payout;
        });
    }

    /**
     * @param  array{status: string, admin_notes?: string|null, method?: string|null, account_details?: string|null}  $data
     */
    public function processPayout(AgentPayout $payout, array $data, User $actor): AgentPayout
    {
        $status = $data['status'];
        $allowed = [
            AgentPayout::STATUS_APPROVED,
            AgentPayout::STATUS_REJECTED,
            AgentPayout::STATUS_PAID,
        ];

        if (! in_array($status, $allowed, true)) {
            throw ValidationException::withMessages(['status' => ['Invalid payout transition.']]);
        }

        if ($payout->status !== AgentPayout::STATUS_REQUESTED && $payout->status !== AgentPayout::STATUS_APPROVED) {
            throw ValidationException::withMessages(['status' => ['This payout has already been finalized.']]);
        }

        if ($status === AgentPayout::STATUS_APPROVED && $payout->status !== AgentPayout::STATUS_REQUESTED) {
            throw ValidationException::withMessages(['status' => ['Only requested payouts can be approved.']]);
        }

        return DB::transaction(function () use ($payout, $data, $status, $actor): AgentPayout {
            $payout = AgentPayout::whereKey($payout->id)->lockForUpdate()->firstOrFail();

            $payout->forceFill([
                'status' => $status,
                'admin_notes' => $data['admin_notes'] ?? $payout->admin_notes,
                'method' => $data['method'] ?? $payout->method,
                'account_details' => $data['account_details'] ?? $payout->account_details,
                'processed_by' => $actor->id,
                'processed_at' => now(),
            ])->save();

            if ($status === AgentPayout::STATUS_REJECTED) {
                // Release the reserved earnings back to the payable balance.
                AgentEarning::where('payout_id', $payout->id)
                    ->where('status', AgentEarning::STATUS_APPROVED)
                    ->update(['payout_id' => null]);
            }

            if ($status === AgentPayout::STATUS_PAID) {
                AgentEarning::where('payout_id', $payout->id)
                    ->where('status', AgentEarning::STATUS_APPROVED)
                    ->update(['status' => AgentEarning::STATUS_PAID]);
            }

            $this->audit->log('agent.payout.'.$status, $payout, null, null, [
                'amount' => $payout->amount,
                'agent_profile_id' => $payout->agent_profile_id,
            ], null, $actor->id, false);

            return $payout;
        });
    }

    public function commissionAmount(AgentProfile $profile, ?Tenant $tenant): float
    {
        if ($profile->commission_type === AgentProfile::COMMISSION_PERCENT) {
            $base = $tenant === null ? 0.0 : (float) Payment::query()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'succeeded')
                ->sum('amount');

            return round($base * ((float) $profile->commission_value / 100), 2);
        }

        return round((float) $profile->commission_value, 2);
    }

    /**
     * @return array<string, mixed>
     */
    public function dashboard(AgentProfile $profile): array
    {
        $earnings = AgentEarning::query()
            ->where('agent_profile_id', $profile->id)
            ->selectRaw('status, COALESCE(SUM(amount),0) AS total')
            ->groupBy('status')
            ->pluck('total', 'status');

        $payouts = AgentPayout::query()
            ->where('agent_profile_id', $profile->id)
            ->latest('created_at')
            ->limit(10)
            ->get();

        $available = (float) AgentEarning::query()
            ->where('agent_profile_id', $profile->id)
            ->where('status', AgentEarning::STATUS_APPROVED)
            ->whereNull('payout_id')
            ->sum('amount');

        return [
            'profile' => [
                'uuid' => $profile->uuid,
                'referral_code' => $profile->referral_code,
                'share_url' => $this->shareUrl($profile),
                'status' => $profile->status,
                'commission_type' => $profile->commission_type,
                'commission_value' => (float) $profile->commission_value,
                'phone' => $profile->phone,
                'payout_method' => $profile->payout_method,
                'payout_account' => $profile->payout_account,
            ],
            'stats' => [
                'total_referrals' => AgentReferral::where('agent_profile_id', $profile->id)->count(),
                'rewarded_referrals' => AgentReferral::where('agent_profile_id', $profile->id)->where('status', AgentReferral::STATUS_REWARDED)->count(),
                'earnings_approved' => round((float) ($earnings[AgentEarning::STATUS_APPROVED] ?? 0), 2),
                'earnings_paid' => round((float) ($earnings[AgentEarning::STATUS_PAID] ?? 0), 2),
                'earnings_void' => round((float) ($earnings[AgentEarning::STATUS_VOID] ?? 0), 2),
                'available_balance' => round($available, 2),
                'payouts_requested' => AgentPayout::where('agent_profile_id', $profile->id)->where('status', AgentPayout::STATUS_REQUESTED)->count(),
            ],
            'recent_payouts' => $payouts->map(fn (AgentPayout $payout): array => $this->payoutPayload($payout))->all(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function payoutPayload(AgentPayout $payout): array
    {
        return [
            'uuid' => $payout->uuid,
            'amount' => (float) $payout->amount,
            'status' => $payout->status,
            'method' => $payout->method,
            'account_details' => $payout->account_details,
            'admin_notes' => $payout->admin_notes,
            'processed_at' => $payout->processed_at?->toIso8601String(),
            'created_at' => $payout->created_at?->toIso8601String(),
        ];
    }
}
