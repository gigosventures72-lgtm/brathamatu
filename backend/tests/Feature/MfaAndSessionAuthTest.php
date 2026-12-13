<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Totp;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MfaAndSessionAuthTest extends TestCase
{
    use RefreshDatabase;

    private const STATEFUL_HEADERS = ['referer' => 'http://localhost/'];

    private function makeUser(array $attributes = []): User
    {
        return User::factory()->create(array_merge([
            'password' => Hash::make('StrongPass1!'),
        ], $attributes));
    }

    public function test_mfa_enrolment_confirm_and_login_challenge(): void
    {
        $user = $this->makeUser();
        Sanctum::actingAs($user);

        $enrol = $this->postJson('/api/v1/auth/mfa/enroll')->assertOk();
        $secret = $enrol->json('data.secret');
        $this->assertNotEmpty($secret);
        $this->assertStringStartsWith('otpauth://totp/', $enrol->json('data.otpauth_url'));

        // Wrong code rejected.
        $this->postJson('/api/v1/auth/mfa/confirm', ['code' => '000000'])
            ->assertStatus(422);

        $code = Totp::code($secret);
        $confirm = $this->postJson('/api/v1/auth/mfa/confirm', ['code' => $code])
            ->assertOk()
            ->assertJsonPath('data.mfa_enabled', true);

        $recoveryCodes = $confirm->json('data.recovery_codes');
        $this->assertCount(8, $recoveryCodes);
        $this->assertTrue($user->fresh()->mfa_enabled_at !== null);

        // Password login now requires the second factor.
        $login = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ])->assertOk()->assertJsonPath('data.mfa_required', true);

        $mfaToken = $login->json('data.mfa_token');
        $this->assertNotEmpty($mfaToken);
        $this->assertNull($login->json('data.token'));

        // Bad challenge code rejected; challenge survives for retry.
        $this->postJson('/api/v1/auth/mfa/challenge', [
            'mfa_token' => $mfaToken,
            'code' => '999999',
        ])->assertStatus(422);

        $this->postJson('/api/v1/auth/mfa/challenge', [
            'mfa_token' => $mfaToken,
            'code' => Totp::code(Crypt::decryptString($user->fresh()->mfa_secret)),
        ])->assertOk()->assertJsonStructure(['data' => ['user', 'token']]);

        // Challenge is single-use.
        $this->postJson('/api/v1/auth/mfa/challenge', [
            'mfa_token' => $mfaToken,
            'code' => '123456',
        ])->assertStatus(422);
    }

    public function test_mfa_recovery_code_is_single_use(): void
    {
        $user = $this->makeUser();
        Sanctum::actingAs($user);

        $secret = $this->postJson('/api/v1/auth/mfa/enroll')->json('data.secret');
        $recovery = $this->postJson('/api/v1/auth/mfa/confirm', [
            'code' => Totp::code($secret),
        ])->json('data.recovery_codes');

        $login = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ]);
        $mfaToken = $login->json('data.mfa_token');

        $this->postJson('/api/v1/auth/mfa/challenge', [
            'mfa_token' => $mfaToken,
            'code' => $recovery[0],
        ])->assertOk();

        // Same recovery code cannot be reused on a fresh challenge.
        $login2 = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ]);
        $this->postJson('/api/v1/auth/mfa/challenge', [
            'mfa_token' => $login2->json('data.mfa_token'),
            'code' => $recovery[0],
        ])->assertStatus(422);
    }

    public function test_mfa_disable_requires_password_and_code(): void
    {
        $user = $this->makeUser();
        Sanctum::actingAs($user);

        $secret = $this->postJson('/api/v1/auth/mfa/enroll')->json('data.secret');
        $this->postJson('/api/v1/auth/mfa/confirm', ['code' => Totp::code($secret)]);

        $this->postJson('/api/v1/auth/mfa/disable', [
            'password' => 'wrong-password',
            'code' => Totp::code($secret),
        ])->assertStatus(422);

        $this->postJson('/api/v1/auth/mfa/disable', [
            'password' => 'StrongPass1!',
            'code' => Totp::code($secret),
        ])->assertOk()->assertJsonPath('data.mfa_enabled', false);

        $this->assertNull($user->fresh()->mfa_secret);
        $this->assertNull($user->fresh()->mfa_enabled_at);
    }

    public function test_stateful_login_uses_session_not_token(): void
    {
        $user = $this->makeUser();

        $response = $this->withHeaders(self::STATEFUL_HEADERS)->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ])->assertOk();

        $this->assertTrue($response->json('data.session'));
        $this->assertNull($response->json('data.token'));
        $this->assertSame(0, $user->tokens()->count());

        $sessionCookie = collect($response->headers->getCookies())
            ->first(fn ($cookie) => $cookie->getName() === config('session.cookie'));
        $this->assertNotNull($sessionCookie);

        // Subsequent request authenticated by the session cookie alone.
        $me = $this->withUnencryptedCookie($sessionCookie->getName(), $sessionCookie->getValue())
            ->withHeaders(self::STATEFUL_HEADERS)
            ->getJson('/api/v1/me')
            ->assertOk()
            ->assertJsonPath('data.email', $user->email);

        // Logout destroys the session; the same cookie no longer authenticates.
        $this->withUnencryptedCookie($sessionCookie->getName(), $sessionCookie->getValue())
            ->withHeaders(self::STATEFUL_HEADERS)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        // RequestGuard memoizes the resolved user across calls in one test;
        // forget guards so the next request re-authenticates from scratch.
        $this->app->make('auth')->forgetGuards();

        $this->withUnencryptedCookie($sessionCookie->getName(), $sessionCookie->getValue())
            ->withHeaders(self::STATEFUL_HEADERS)
            ->getJson('/api/v1/me')
            ->assertStatus(401);
    }

    public function test_bearer_login_still_issues_token_without_session(): void
    {
        $user = $this->makeUser();

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ])->assertOk();

        $this->assertFalse($response->json('data.session'));
        $this->assertNotEmpty($response->json('data.token'));
        $this->assertSame(1, $user->tokens()->count());
    }

    public function test_tokens_expire_after_sanctum_configured_ttl(): void
    {
        config(['sanctum.expiration' => 60]);
        $user = $this->makeUser();

        $login = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'StrongPass1!',
        ])->assertOk();

        $token = $login->json('data.token');
        $this->withToken($token)->getJson('/api/v1/me')->assertOk();

        $this->travel(61)->minutes();
        $this->app->make('auth')->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/me')->assertStatus(401);
    }

    public function test_daraja_callback_ip_allowlist(): void
    {
        config(['payments.mpesa.callback_allowed_ips' => ['41.90.0.1']]);

        $payload = ['Body' => ['stkCallback' => ['CheckoutRequestID' => 'ws_CO_1']]];

        $this->call('POST', '/api/v1/payments/mpesa/callback', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'REMOTE_ADDR' => '203.0.113.9',
        ], json_encode($payload))->assertStatus(403);

        $this->call('POST', '/api/v1/payments/mpesa/callback', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'REMOTE_ADDR' => '41.90.0.1',
        ], json_encode($payload))->assertStatus(200);
    }
}
