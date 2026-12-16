<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Services\Audit\AuditLogger;
use App\Services\Auth\MfaService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class MfaController extends Controller
{
    public function enroll(Request $request, MfaService $mfa, AuditLogger $audit): JsonResponse
    {
        $result = $mfa->enroll($request->user());
        $audit->log('auth.mfa_enroll_started', $request->user(), actorId: $request->user()->id);

        return ApiResponse::success($result);
    }

    public function confirm(Request $request, MfaService $mfa, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:12'],
        ]);

        $recoveryCodes = $mfa->confirm($request->user(), $data['code']);
        $audit->log('auth.mfa_enabled', $request->user(), actorId: $request->user()->id);

        return ApiResponse::success([
            'mfa_enabled' => true,
            'recovery_codes' => $recoveryCodes,
        ]);
    }

    public function disable(Request $request, MfaService $mfa, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'password' => ['required', 'string'],
            'code' => ['required', 'string', 'max:12'],
        ]);

        $mfa->disable($request->user(), $data['password'], $data['code']);
        $audit->log('auth.mfa_disabled', $request->user(), actorId: $request->user()->id);

        return ApiResponse::success(['mfa_enabled' => false]);
    }
}
