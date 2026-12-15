<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Models\AgentPayout;
use App\Models\AgentProfile;
use App\Services\Agents\AgentService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class AgentPayoutController extends Controller
{
    public function index(Request $request, AgentService $agents): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        $paginator = AgentPayout::query()
            ->where('agent_profile_id', $profile->id)
            ->latest('created_at')
            ->paginate(50)
            ->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (AgentPayout $payout): array => $agents->payoutPayload($payout))->all(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        );
    }

    public function store(Request $request, AgentService $agents): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        if (! $profile->isActive()) {
            return ApiResponse::error('AGENT_NOT_ACTIVE', 'Your agent account is not yet active.', 403);
        }

        if ($profile->payout_method === null || $profile->payout_account === null) {
            return ApiResponse::error('PAYOUT_DETAILS_MISSING', 'Add your payout method and account details in your profile before requesting a payout.', 422);
        }

        $payout = $agents->requestPayout($profile);

        return ApiResponse::success($agents->payoutPayload($payout), 201);
    }
}
