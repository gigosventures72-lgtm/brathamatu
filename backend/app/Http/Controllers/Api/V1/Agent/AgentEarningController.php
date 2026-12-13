<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Models\AgentEarning;
use App\Models\AgentProfile;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class AgentEarningController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        $query = AgentEarning::query()
            ->where('agent_profile_id', $profile->id)
            ->with(['tenant:id,name,slug', 'payout:uuid,status,processed_at'])
            ->latest('created_at');

        if ($status = $request->string('status')->trim()->toString()) {
            $query->where('status', $status);
        }

        $paginator = $query->paginate(20)->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (AgentEarning $earning): array => [
                'uuid' => $earning->uuid,
                'business_name' => $earning->tenant?->name,
                'amount' => (float) $earning->amount,
                'status' => $earning->status,
                'payout_uuid' => $earning->payout?->uuid,
                'payout_status' => $earning->payout?->status,
                'created_at' => $earning->created_at?->toIso8601String(),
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
}
