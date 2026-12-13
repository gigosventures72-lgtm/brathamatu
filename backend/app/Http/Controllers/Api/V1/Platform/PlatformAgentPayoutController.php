<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\AgentPayout;
use App\Services\Agents\AgentService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PlatformAgentPayoutController extends Controller
{
    private const STATUSES = [
        AgentPayout::STATUS_REQUESTED,
        AgentPayout::STATUS_APPROVED,
        AgentPayout::STATUS_REJECTED,
        AgentPayout::STATUS_PAID,
    ];

    public function index(Request $request, AgentService $agents): JsonResponse
    {
        $query = AgentPayout::query()
            ->with(['agent.user:id,name,email', 'agent:id,uuid,user_id,referral_code,status'])
            ->withCount('earnings');

        if ($status = $request->string('status')->trim()->toString()) {
            if (in_array($status, self::STATUSES, true)) {
                $query->where('status', $status);
            }
        }

        if ($search = $request->string('search')->trim()->toString()) {
            $query->whereHas('agent.user', fn ($u) => $u
                ->where('name', 'like', "%{$search}%")
                ->orWhere('email', 'like', "%{$search}%"));
        }

        $paginator = $query->latest('created_at')->paginate(20)->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(function (AgentPayout $payout) use ($agents): array {
                $payload = $agents->payoutPayload($payout);
                $payload['agent'] = $payout->agent ? [
                    'uuid' => $payout->agent->uuid,
                    'name' => $payout->agent->user?->name,
                    'email' => $payout->agent->user?->email,
                    'referral_code' => $payout->agent->referral_code,
                ] : null;
                $payload['earnings_count'] = (int) $payout->earnings_count;
                $payload['processed_by'] = $payout->processed_by;

                return $payload;
            })->all(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
                'stats' => [
                    'requested' => AgentPayout::where('status', AgentPayout::STATUS_REQUESTED)->count(),
                    'approved' => AgentPayout::where('status', AgentPayout::STATUS_APPROVED)->count(),
                    'paid' => AgentPayout::where('status', AgentPayout::STATUS_PAID)->count(),
                    'rejected' => AgentPayout::where('status', AgentPayout::STATUS_REJECTED)->count(),
                ],
            ],
        );
    }

    public function update(Request $request, AgentPayout $payout, AgentService $agents): JsonResponse
    {
        $data = $request->validate([
            'status' => ['required', Rule::in([
                AgentPayout::STATUS_APPROVED,
                AgentPayout::STATUS_REJECTED,
                AgentPayout::STATUS_PAID,
            ])],
            'admin_notes' => ['nullable', 'string', 'max:2000'],
            'method' => ['nullable', 'string', 'max:32'],
            'account_details' => ['nullable', 'string', 'max:255'],
        ]);

        $payout = $agents->processPayout($payout, $data, $request->user());

        return ApiResponse::success($agents->payoutPayload($payout));
    }
}
