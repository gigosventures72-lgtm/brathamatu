<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Models\AgentProfile;
use App\Models\AgentReferral;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class AgentReferralController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        $paginator = AgentReferral::query()
            ->where('agent_profile_id', $profile->id)
            ->with(['tenant:id,name,slug,status', 'earning'])
            ->latest('created_at')
            ->paginate(20)
            ->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (AgentReferral $referral): array => [
                'uuid' => $referral->uuid,
                'business_name' => $referral->tenant?->name,
                'slug' => $referral->tenant?->slug,
                'tenant_status' => $referral->tenant?->status,
                'status' => $referral->status,
                'earning_amount' => $referral->earning?->amount !== null ? (float) $referral->earning->amount : null,
                'earning_status' => $referral->earning?->status,
                'created_at' => $referral->created_at?->toIso8601String(),
                'rewarded_at' => $referral->updated_at?->toIso8601String(),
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
