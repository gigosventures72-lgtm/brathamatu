<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Services\Agents\AgentService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class AgentDashboardController extends Controller
{
    public function __invoke(Request $request, AgentService $agents): JsonResponse
    {
        return ApiResponse::success($agents->dashboard($request->attributes->get('agent_profile')));
    }
}
