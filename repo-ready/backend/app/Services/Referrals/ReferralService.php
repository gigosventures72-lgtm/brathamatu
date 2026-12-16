<?php

namespace App\Services\Referrals;

use App\Models\Tenant;
use App\Models\TenantReferral;
use App\Models\User;
use App\Services\Agents\AgentService;
use App\Services\Notifications\NotificationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class ReferralService
{
    private const ADMIN_ROLE_SLUGS = ['business-owner', 'business-admin'];

    public function __construct(private readonly NotificationService $notifications) {}

    /**
     * Returns the tenant's referral code, generating and persisting one when
     * the tenant was created before codes existed.
     */
    public function ensureCode(Tenant $tenant): string
    {
        if ($tenant->referral_code !== null && $tenant->referral_code !== '') {
            return $tenant->referral_code;
        }

        do {
            $code = Str::upper(Str::random(8));
        } while (Tenant::where('referral_code', $code)->whereKeyNot($tenant->id)->exists());

        $tenant->forceFill(['referral_code' => $code])->save();

        return $code;
    }

    /**
     * Regenerates the tenant's referral code. Existing referral links stop
     * working for new signups; already-attributed referrals are unaffected.
     */
    public function regenerateCode(Tenant $tenant): string
    {
        do {
            $code = Str::upper(Str::random(8));
        } while (Tenant::where('referral_code', $code)->exists());

        $tenant->forceFill(['referral_code' => $code])->save();

        return $code;
    }

    /**
     * Attributes a freshly provisioned tenant to the tenant that owns the
     * referral code, then notifies the referrer's admins. Invalid, missing or
     * self-referral codes are ignored silently so registration never fails.
     */
    public function attribute(Tenant $referred, ?string $code): ?TenantReferral
    {
        $code = strtoupper(trim((string) $code));
        if ($code === '') {
            return null;
        }

        // AGT-* codes belong to referral agents, not tenants.
        if (app(AgentService::class)->attribute($referred, $code) !== null) {
            return null;
        }

        $referrer = Tenant::where('referral_code', $code)->first();
        if ($referrer === null || $referrer->id === $referred->id) {
            return null;
        }

        $referral = DB::transaction(function () use ($referrer, $referred, $code): ?TenantReferral {
            // The unique index on referred_tenant_id makes attribution idempotent.
            return TenantReferral::firstOrCreate(
                ['referred_tenant_id' => $referred->id],
                [
                    'referrer_tenant_id' => $referrer->id,
                    'referral_code' => $code,
                    'status' => 'signed_up',
                ],
            );
        });

        if ($referral->wasRecentlyCreated) {
            $this->notifyReferrer($referral->fresh(['referrer', 'referred']));
        }

        return $referral;
    }

    /**
     * @return array{code: string, share_url: string, stats: array<string, int>, referrals: array<int, array<string, mixed>>}
     */
    public function overview(Tenant $tenant): array
    {
        $code = $this->ensureCode($tenant);

        $referrals = TenantReferral::query()
            ->where('referrer_tenant_id', $tenant->id)
            ->with('referred:id,name,slug')
            ->orderByDesc('created_at')
            ->get();

        return [
            'code' => $code,
            'share_url' => $this->shareUrl($code),
            'stats' => [
                'total' => $referrals->count(),
                'this_month' => $referrals->where('created_at', '>=', now()->startOfMonth())->count(),
                'signed_up' => $referrals->where('status', 'signed_up')->count(),
            ],
            'referrals' => $referrals->map(fn (TenantReferral $referral): array => [
                'uuid' => $referral->uuid,
                'business_name' => $referral->referred?->name,
                'slug' => $referral->referred?->slug,
                'status' => $referral->status,
                'created_at' => $referral->created_at?->toIso8601String(),
            ])->all(),
        ];
    }

    public function shareUrl(string $code): string
    {
        $base = rtrim((string) config('marketing.app_url', config('app.url')), '/');

        return $base.'/register?ref='.urlencode($code);
    }

    /**
     * Public lookup used by the registration page to show who referred a
     * visitor. Returns only the business display name — never tenant ids.
     */
    public function publicLookup(string $code): ?array
    {
        $code = strtoupper(trim($code));

        $agent = app(AgentService::class)->findByCode($code);
        if ($agent !== null && $agent->isActive()) {
            return [
                'type' => 'agent',
                'name' => $agent->user?->name,
            ];
        }

        $tenant = Tenant::where('referral_code', $code)->first();
        if ($tenant === null) {
            return null;
        }

        return ['type' => 'tenant', 'business_name' => $tenant->name];
    }

    private function notifyReferrer(TenantReferral $referral): void
    {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $referral->referrer_tenant_id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $referral->referrer_tenant_id)
                ->whereIn('roles.slug', self::ADMIN_ROLE_SLUGS))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $this->notifications->notify(
            $admins,
            'tenant_referral',
            'New referral signup',
            ($referral->referred?->name ?? 'A new business').' joined BrathaMatu using your referral link.',
            [
                'event' => 'tenant_referral',
                'referral_uuid' => $referral->uuid,
                'referred_tenant' => $referral->referred?->name,
            ],
            $referral->referrer_tenant_id,
        );
    }
}
