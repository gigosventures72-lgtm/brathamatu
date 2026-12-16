<?php

namespace App\Http\Controllers\Api\V1\Agent;

use App\Http\Controllers\Controller;
use App\Services\Agents\AgentService;
use App\Services\Audit\AuditLogger;
use App\Services\Auth\LoginIssuer;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rules\Password;

final class AgentRegisterController extends Controller
{
    public function __invoke(
        Request $request,
        AgentService $agents,
        LoginIssuer $issuer,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email', 'max:190', 'unique:users,email'],
            'password' => ['required', 'string', 'confirmed', Password::min(8)->letters()->numbers()->mixedCase()->symbols()],
            'phone' => ['nullable', 'string', 'max:32'],
        ]);

        ['user' => $user] = $agents->register($data);

        $result = $issuer->issue($user, $request, $audit);

        return ApiResponse::success([
            'user' => $result['user'],
            'token' => $result['token'],
            'session' => $result['session'],
            'agent' => ['status' => 'pending'],
        ], 201);
    }
}
