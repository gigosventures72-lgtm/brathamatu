<?php

namespace App\Services\Identity;

use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class GoogleAuthentication
{
    private const STATE_TTL_MINUTES = 10;

    public function enabled(): bool
    {
        return filled(config('services.google_auth.client_id'))
            && filled(config('services.google_auth.client_secret'));
    }

    /**
     * @return array{url: string, state: string}
     */
    public function authorizationUrl(string $intent = 'login'): array
    {
        $state = Str::random(48);
        $verifier = Str::random(64);
        $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');

        Cache::put($this->stateKey($state), [
            'intent' => $intent,
            'verifier' => $verifier,
        ], now()->addMinutes(self::STATE_TTL_MINUTES));

        $query = http_build_query([
            'client_id' => (string) config('services.google_auth.client_id'),
            'redirect_uri' => (string) config('services.google_auth.redirect_uri'),
            'response_type' => 'code',
            'scope' => 'openid email profile',
            'state' => $state,
            'code_challenge' => $challenge,
            'code_challenge_method' => 'S256',
            'prompt' => 'select_account',
        ]);

        return [
            'url' => 'https://accounts.google.com/o/oauth2/v2/auth?'.$query,
            'state' => $state,
        ];
    }

    /**
     * @return array{user: User, intent: string}
     */
    public function authenticate(string $code, string $state): array
    {
        $pending = Cache::pull($this->stateKey($state));

        if (! is_array($pending) || ! isset($pending['verifier'], $pending['intent'])) {
            throw ValidationException::withMessages([
                'state' => ['This Google sign-in request has expired. Please try again.'],
            ]);
        }

        $tokenResponse = Http::asForm()
            ->timeout(10)
            ->connectTimeout(5)
            ->post((string) config('services.google_auth.token_url'), [
                'code' => $code,
                'client_id' => (string) config('services.google_auth.client_id'),
                'client_secret' => (string) config('services.google_auth.client_secret'),
                'redirect_uri' => (string) config('services.google_auth.redirect_uri'),
                'grant_type' => 'authorization_code',
                'code_verifier' => $pending['verifier'],
            ]);

        if ($tokenResponse->failed() || ! is_string($tokenResponse->json('access_token'))) {
            throw ValidationException::withMessages([
                'code' => ['Google sign-in could not be completed. Please try again.'],
            ]);
        }

        $profileResponse = Http::withToken($tokenResponse->json('access_token'))
            ->timeout(10)
            ->connectTimeout(5)
            ->acceptJson()
            ->get((string) config('services.google_auth.userinfo_url'));

        $profile = $profileResponse->json();

        if (
            $profileResponse->failed()
            || ! is_array($profile)
            || ! filled($profile['sub'] ?? null)
            || ! filled($profile['email'] ?? null)
            || ! $this->emailIsVerified($profile['email_verified'] ?? false)
        ) {
            throw ValidationException::withMessages([
                'email' => ['Google did not return a verified email address for this account.'],
            ]);
        }

        $googleId = (string) $profile['sub'];
        $email = strtolower(trim((string) $profile['email']));

        $user = User::query()->where('google_id', $googleId)->first()
            ?? User::query()->whereRaw('LOWER(email) = ?', [$email])->first();

        if ($user === null) {
            if ($pending['intent'] !== 'register') {
                throw ValidationException::withMessages([
                    'email' => ['No BrathaMatu account uses this Google email. Register your business first, then sign in with Google.'],
                ]);
            }

            // Google registration creates a password-less account; the owner
            // still completes tenant registration before reaching a workspace.
            $user = new User;
            $user->forceFill([
                'name' => filled($profile['name'] ?? null)
                    ? (string) $profile['name']
                    : Str::before($email, '@'),
                'email' => $email,
                'password' => Hash::make(Str::random(48)),
                'google_id' => $googleId,
                'avatar_url' => filled($profile['picture'] ?? null) ? (string) $profile['picture'] : null,
                'email_verified_at' => now(),
                'must_change_password' => false,
            ]);
            $user->save();
        }

        $user->forceFill([
            'google_id' => $googleId,
            'avatar_url' => filled($profile['picture'] ?? null) ? (string) $profile['picture'] : $user->avatar_url,
            'email_verified_at' => $user->email_verified_at ?? now(),
        ])->save();

        return [
            'user' => $user->refresh(),
            'intent' => (string) $pending['intent'],
        ];
    }

    private function emailIsVerified(mixed $value): bool
    {
        return $value === true || $value === 'true' || $value === 1 || $value === '1';
    }

    private function stateKey(string $state): string
    {
        return 'google-auth:state:'.hash('sha256', $state);
    }
}
