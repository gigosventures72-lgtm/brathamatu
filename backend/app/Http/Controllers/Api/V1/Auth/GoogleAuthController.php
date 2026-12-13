<?php

namespace App\Http\Controllers\Api\V1\Auth;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Identity\GoogleAuthentication;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class GoogleAuthController extends Controller
{
    private const EXCHANGE_TTL_SECONDS = 90;

    public function redirect(Request $request, GoogleAuthentication $google): JsonResponse
    {
        if (! $google->enabled()) {
            return ApiResponse::error(
                'GOOGLE_AUTH_NOT_CONFIGURED',
                'Google sign-in is not configured for this environment.',
                503,
            );
        }

        $data = $request->validate([
            'intent' => ['nullable', Rule::in(['login', 'register'])],
        ]);

        return ApiResponse::success($google->authorizationUrl($data['intent'] ?? 'login'));
    }

    public function callback(Request $request, GoogleAuthentication $google, AuditLogger $audit): RedirectResponse
    {
        $frontend = (string) config('services.google_auth.frontend_redirect');

        if ($request->filled('error') || ! $request->filled('code') || ! $request->filled('state')) {
            return $this->redirectToFrontend($frontend, ['google' => 'error', 'reason' => 'denied']);
        }

        try {
            $result = $google->authenticate(
                (string) $request->query('code'),
                (string) $request->query('state'),
            );
        } catch (ValidationException $exception) {
            $reason = array_key_first($exception->errors()) === 'email' ? 'account_not_found' : 'invalid_state';

            return $this->redirectToFrontend($frontend, ['google' => 'error', 'reason' => $reason]);
        }

        $exchange = Str::random(64);
        Cache::put(
            $this->exchangeKey($exchange),
            ['user_id' => $result['user']->id, 'intent' => $result['intent']],
            now()->addSeconds(self::EXCHANGE_TTL_SECONDS),
        );

        $audit->log('auth.google_authenticated', $result['user'], actorId: $result['user']->id);

        return $this->redirectToFrontend($frontend, [
            'google' => 'connected',
            'google_exchange' => $exchange,
            'google_intent' => $result['intent'],
        ]);
    }

    public function exchange(Request $request, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'exchange' => ['required', 'string', 'min:32', 'max:128'],
        ]);

        $pending = Cache::pull($this->exchangeKey($data['exchange']));

        if (! is_array($pending) || ! isset($pending['user_id'])) {
            return ApiResponse::error(
                'GOOGLE_EXCHANGE_EXPIRED',
                'This Google sign-in has expired. Please try again.',
                422,
            );
        }

        $user = User::query()->find($pending['user_id']);

        if ($user === null) {
            return ApiResponse::error(
                'GOOGLE_EXCHANGE_EXPIRED',
                'This Google sign-in has expired. Please try again.',
                422,
            );
        }

        $token = null;
        $session = false;
        if ($request->hasSession()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();
            $session = true;
        } else {
            $token = $user->createToken('web');
        }
        $audit->log('auth.login', $user, actorId: $user->id);

        return ApiResponse::success([
            'user' => new UserResource($user),
            'token' => $token?->plainTextToken,
            'session' => $session,
        ]);
    }

    /**
     * @param  array<string, string>  $params
     */
    private function redirectToFrontend(string $base, array $params): RedirectResponse
    {
        $separator = str_contains($base, '?') ? '&' : '?';

        return redirect()->away($base.$separator.http_build_query($params));
    }

    private function exchangeKey(string $exchange): string
    {
        return 'google-auth:exchange:'.hash('sha256', $exchange);
    }
}
