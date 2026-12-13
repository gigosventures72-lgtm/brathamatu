<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Auth\LoginIssuer;
use App\Services\Auth\MfaService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\ValidationException;

final class MfaChallengeController extends Controller
{
    public function __invoke(
        Request $request,
        MfaService $mfa,
        LoginIssuer $issuer,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'mfa_token' => ['required', 'string', 'min:32', 'max:128'],
            'code' => ['required', 'string', 'max:12'],
            'device_name' => ['nullable', 'string', 'max:120'],
            'desktop_device' => ['sometimes', 'array:installation_id,platform,architecture,app_version'],
            'desktop_device.installation_id' => ['required_with:desktop_device', 'uuid'],
            'desktop_device.platform' => ['required_with:desktop_device', 'in:windows,macos,linux'],
            'desktop_device.architecture' => ['required_with:desktop_device', 'in:x64,arm64'],
            'desktop_device.app_version' => [
                'required_with:desktop_device',
                'string',
                'max:64',
                'regex:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/',
            ],
        ]);

        // Keep the challenge alive across mistyped codes (route is throttled);
        // it is only consumed once the second factor verifies.
        $userId = Cache::get('mfa:'.$data['mfa_token']);
        $user = is_numeric($userId) ? User::query()->find($userId) : null;

        if ($user === null || $user->mfa_enabled_at === null) {
            throw ValidationException::withMessages([
                'mfa_token' => ['This sign-in challenge has expired. Please sign in again.'],
            ]);
        }

        if (! $mfa->verifyCode($user, $data['code'])) {
            $audit->log('auth.mfa_failed', $user, actorId: $user->id);
            throw ValidationException::withMessages([
                'code' => ['The authentication code is invalid or has expired.'],
            ]);
        }

        Cache::forget('mfa:'.$data['mfa_token']);

        // Merge the challenge fields back into the request so LoginIssuer can
        // read device_name / desktop_device exactly as it does for /login.
        $request->merge(collect($data)->except('mfa_token', 'code')->all());

        $result = $issuer->issue($user, $request, $audit);

        return ApiResponse::success([
            'user' => $result['user'],
            'token' => $result['token'],
            'session' => $result['session'],
        ]);
    }
}
