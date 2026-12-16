<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\AgentEarning;
use App\Models\AgentPayout;
use App\Models\AgentProfile;
use App\Models\AgentReferral;
use App\Services\Agents\AgentService;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;

final class PlatformAgentController extends Controller
{
    private const STATUSES = [
        AgentProfile::STATUS_PENDING,
        AgentProfile::STATUS_ACTIVE,
        AgentProfile::STATUS_SUSPENDED,
    ];

    public function index(Request $request): JsonResponse
    {
        $query = AgentProfile::query()
            ->with('user:id,name,email')
            ->withCount('referrals');

        if ($search = $request->string('search')->trim()->toString()) {
            $query->where(function ($q) use ($search): void {
                $q->where('referral_code', 'like', "%{$search}%")
                    ->orWhereHas('user', fn ($u) => $u
                        ->where('name', 'like', "%{$search}%")
                        ->orWhere('email', 'like', "%{$search}%"));
            });
        }

        if ($status = $request->string('status')->trim()->toString()) {
            if (in_array($status, self::STATUSES, true)) {
                $query->where('status', $status);
            }
        }

        $paginator = $query->latest('created_at')->paginate(50)->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (AgentProfile $profile): array => $this->payload($profile))->all(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
                'stats' => [
                    'total' => AgentProfile::count(),
                    'active' => AgentProfile::where('status', AgentProfile::STATUS_ACTIVE)->count(),
                    'pending' => AgentProfile::where('status', AgentProfile::STATUS_PENDING)->count(),
                    'suspended' => AgentProfile::where('status', AgentProfile::STATUS_SUSPENDED)->count(),
                    'referrals' => AgentReferral::count(),
                    'rewarded' => AgentReferral::where('status', AgentReferral::STATUS_REWARDED)->count(),
                    'earnings_payable' => round((float) AgentEarning::where('status', AgentEarning::STATUS_APPROVED)->whereNull('payout_id')->sum('amount'), 2),
                    'payouts_requested' => AgentPayout::where('status', AgentPayout::STATUS_REQUESTED)->count(),
                ],
            ],
        );
    }

    public function store(Request $request, AgentService $agents, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:190', 'unique:users,email'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)->letters()->numbers()->mixedCase()->symbols()],
            'phone' => ['nullable', 'string', 'max:32'],
            'commission_type' => ['nullable', Rule::in([AgentProfile::COMMISSION_FLAT, AgentProfile::COMMISSION_PERCENT])],
            'commission_value' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ]);

        ['profile' => $profile] = $agents->createForPlatform($data);

        return ApiResponse::success($this->payload($profile->load('user:id,name,email')), 201);
    }

    public function show(AgentProfile $agent, AgentService $agents): JsonResponse
    {
        $profile = $agent->load('user:id,name,email,created_at');

        $referrals = AgentReferral::query()
            ->where('agent_profile_id', $profile->id)
            ->with(['tenant:id,name,slug,status', 'earning'])
            ->latest('created_at')
            ->limit(50)
            ->get()
            ->map(fn (AgentReferral $referral): array => [
                'uuid' => $referral->uuid,
                'business_name' => $referral->tenant?->name,
                'slug' => $referral->tenant?->slug,
                'tenant_status' => $referral->tenant?->status,
                'status' => $referral->status,
                'referral_code' => $referral->referral_code,
                'earning_amount' => $referral->earning?->amount !== null ? (float) $referral->earning->amount : null,
                'earning_status' => $referral->earning?->status,
                'created_at' => $referral->created_at?->toIso8601String(),
            ])->all();

        $earnings = AgentEarning::query()
            ->where('agent_profile_id', $profile->id)
            ->with('tenant:id,name,slug')
            ->latest('created_at')
            ->limit(50)
            ->get()
            ->map(fn (AgentEarning $earning): array => [
                'uuid' => $earning->uuid,
                'business_name' => $earning->tenant?->name,
                'amount' => (float) $earning->amount,
                'status' => $earning->status,
                'payout_uuid' => $earning->payout?->uuid,
                'created_at' => $earning->created_at?->toIso8601String(),
            ])->all();

        $payouts = AgentPayout::query()
            ->where('agent_profile_id', $profile->id)
            ->latest('created_at')
            ->limit(20)
            ->get()
            ->map(fn (AgentPayout $payout): array => $agents->payoutPayload($payout))->all();

        return ApiResponse::success([
            'profile' => $this->payload($profile),
            'share_url' => $agents->shareUrl($profile),
            'referrals' => $referrals,
            'earnings' => $earnings,
            'payouts' => $payouts,
        ]);
    }

    public function update(Request $request, AgentProfile $agent, AgentService $agents, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'status' => ['sometimes', Rule::in(self::STATUSES)],
            'commission_type' => ['sometimes', Rule::in([AgentProfile::COMMISSION_FLAT, AgentProfile::COMMISSION_PERCENT])],
            'commission_value' => ['sometimes', 'numeric', 'min:0'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:32'],
            'payout_method' => ['sometimes', 'nullable', 'string', 'max:32'],
            'payout_account' => ['sometimes', 'nullable', 'string', 'max:255'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);

        $before = $agent->only(array_keys($data));
        $agent->forceFill($data)->save();

        $audit->log('agent.updated', $agent, null, $before, $agent->only(array_keys($data)), null, $request->user()->id, false);

        return ApiResponse::success($this->payload($agent->fresh('user:id,name,email')));
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(AgentProfile $profile): array
    {
        return [
            'uuid' => $profile->uuid,
            'user' => $profile->user ? [
                'id' => $profile->user->uuid,
                'name' => $profile->user->name,
                'email' => $profile->user->email,
            ] : null,
            'referral_code' => $profile->referral_code,
            'status' => $profile->status,
            'commission_type' => $profile->commission_type,
            'commission_value' => (float) $profile->commission_value,
            'phone' => $profile->phone,
            'payout_method' => $profile->payout_method,
            'payout_account' => $profile->payout_account,
            'notes' => $profile->notes,
            'referrals_count' => (int) ($profile->referrals_count ?? $profile->referrals()->count()),
            'earnings_total' => round((float) ($profile->earnings_total ?? $profile->earnings()->where('status', '!=', AgentEarning::STATUS_VOID)->sum('amount')), 2),
            'created_at' => $profile->created_at?->toIso8601String(),
        ];
    }
}
