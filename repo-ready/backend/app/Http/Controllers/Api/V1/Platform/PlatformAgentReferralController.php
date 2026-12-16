<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\AgentReferral;
use App\Services\Agents\AgentService;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PlatformAgentReferralController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = AgentReferral::query()
            ->with(['agent.user:id,name,email', 'tenant:id,name,slug,status', 'earning']);

        if ($status = $request->string('status')->trim()->toString()) {
            if (in_array($status, [AgentReferral::STATUS_SIGNED_UP, AgentReferral::STATUS_REWARDED, AgentReferral::STATUS_VOIDED], true)) {
                $query->where('status', $status);
            }
        }

        if ($search = $request->string('search')->trim()->toString()) {
            $query->where(function ($q) use ($search): void {
                $q->where('referral_code', 'like', "%{$search}%")
                    ->orWhereHas('tenant', fn ($t) => $t->where('name', 'like', "%{$search}%")->orWhere('slug', 'like', "%{$search}%"))
                    ->orWhereHas('agent.user', fn ($u) => $u->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%"));
            });
        }

        $paginator = $query->latest('created_at')->paginate(50)->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (AgentReferral $referral): array => [
                'uuid' => $referral->uuid,
                'referral_code' => $referral->referral_code,
                'status' => $referral->status,
                'agent' => $referral->agent ? [
                    'uuid' => $referral->agent->uuid,
                    'name' => $referral->agent->user?->name,
                    'email' => $referral->agent->user?->email,
                ] : null,
                'tenant' => $referral->tenant ? [
                    'id' => $referral->tenant->uuid,
                    'name' => $referral->tenant->name,
                    'slug' => $referral->tenant->slug,
                    'status' => $referral->tenant->status,
                ] : null,
                'earning_amount' => $referral->earning?->amount !== null ? (float) $referral->earning->amount : null,
                'earning_status' => $referral->earning?->status,
                'created_at' => $referral->created_at?->toIso8601String(),
            ])->all(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        );
    }

    public function update(Request $request, AgentReferral $referral, AgentService $agents, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'action' => ['required', Rule::in(['reward', 'void'])],
            'amount' => ['nullable', 'numeric', 'min:0', 'max:999999999'],
        ]);

        $before = $referral->status;

        if ($data['action'] === 'reward') {
            $earning = $agents->reward($referral, isset($data['amount']) ? (float) $data['amount'] : null);
            $after = AgentReferral::STATUS_REWARDED;
        } else {
            $agents->void($referral);
            $after = AgentReferral::STATUS_VOIDED;
            $earning = null;
        }

        $audit->log(
            'platform.agent_referral.'.$data['action'],
            $referral->fresh(),
            null,
            ['status' => $before],
            ['status' => $after, 'earning_amount' => $earning?->amount],
            null,
            $request->user()->id,
            false,
        );

        return ApiResponse::success([
            'uuid' => $referral->uuid,
            'status' => $referral->fresh()->status,
            'earning' => $earning ? [
                'uuid' => $earning->uuid,
                'amount' => (float) $earning->amount,
                'status' => $earning->status,
            ] : null,
        ]);
    }
}
