<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Auth\LoginIssuer;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class LoginController extends Controller
{
    private const MFA_CHALLENGE_TTL_SECONDS = 300;

    public function __invoke(
        LoginRequest $request,
        AuditLogger $audit,
        LoginIssuer $issuer,
    ): JsonResponse {
        $email = strtolower(trim($request->string('email')->toString()));
        $user = User::whereRaw('LOWER(email) = ?', [$email])->first();

        if (! $user || ! Hash::check($request->string('password')->toString(), $user->password)) {
            $audit->log('auth.login_failed', null, null, null, [
                'email' => $email,
            ]);

            throw ValidationException::withMessages([
                'email' => ['These credentials do not match our records.'],
            ]);
        }

        if ($user->mfa_enabled_at !== null) {
            $challenge = Str::random(48);
            Cache::put('mfa:'.$challenge, $user->id, self::MFA_CHALLENGE_TTL_SECONDS);
            $audit->log('auth.mfa_challenged', $user, actorId: $user->id);

            return ApiResponse::success([
                'mfa_required' => true,
                'mfa_token' => $challenge,
            ]);
        }

        $result = $issuer->issue($user, $request, $audit);

        return ApiResponse::success([
            'user' => $result['user'],
            'token' => $result['token'],
            'session' => $result['session'],
        ]);
    }
}
