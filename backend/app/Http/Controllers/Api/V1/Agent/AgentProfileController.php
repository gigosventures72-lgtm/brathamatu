<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Models\AgentProfile;
use App\Services\Agents\AgentService;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class AgentProfileController extends Controller
{
    public function show(Request $request, AgentService $agents): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        return ApiResponse::success($agents->dashboard($profile)['profile']);
    }

    public function update(Request $request, AgentService $agents, AuditLogger $audit): JsonResponse
    {
        /** @var AgentProfile $profile */
        $profile = $request->attributes->get('agent_profile');

        $data = $request->validate([
            'phone' => ['nullable', 'string', 'max:32'],
            'payout_method' => ['nullable', 'string', Rule::in(['mpesa', 'bank', 'paypal', 'other'])],
            'payout_account' => ['nullable', 'string', 'max:255'],
        ]);

        $before = $profile->only(['phone', 'payout_method', 'payout_account']);
        $profile->forceFill(array_filter($data, fn ($value) => $value !== null))->save();

        $audit->log('agent.profile.updated', $profile, null, $before, $profile->only(['phone', 'payout_method', 'payout_account']), null, $request->user()->id, false);

        return ApiResponse::success($agents->dashboard($profile->fresh())['profile']);
    }
}
