<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class GoogleAuthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('services.google_auth.client_id', 'test-client');
        config()->set('services.google_auth.client_secret', 'test-secret');
        config()->set('services.google_auth.redirect_uri', 'https://api.example.test/api/v1/auth/google/callback');
        config()->set('services.google_auth.frontend_redirect', 'https://app.example.test/login');
    }

    public function test_google_callback_links_an_existing_account_and_exchanges_a_one_time_code(): void
    {
        $user = User::factory()->create(['email' => 'owner@example.com']);
        $this->fakeGoogleProfile('google-123', 'owner@example.com');

        $redirect = $this->getJson('/api/v1/auth/google/redirect')->assertOk()->json('data');
        $this->assertStringStartsWith('https://accounts.google.com/o/oauth2/v2/auth?', $redirect['url']);

        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$redirect['state']);
        $callback->assertRedirect();
        $location = (string) $callback->headers->get('Location');
        $this->assertStringStartsWith('https://app.example.test/login?', $location);

        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);
        $this->assertSame('connected', $query['google']);
        $this->assertNotEmpty($query['google_exchange']);

        $exchange = $this->postJson('/api/v1/auth/google/exchange', [
            'exchange' => $query['google_exchange'],
        ])->assertOk();

        $exchange->assertJsonPath('data.user.id', $user->uuid);
        $this->assertNotEmpty($exchange->json('data.token'));
        $this->assertSame('google-123', $user->refresh()->google_id);
        $this->assertNotNull($user->email_verified_at);
    }

    public function test_unknown_google_account_is_sent_back_to_registration(): void
    {
        $this->fakeGoogleProfile('google-999', 'unknown@example.com');

        $redirect = $this->getJson('/api/v1/auth/google/redirect')->assertOk()->json('data');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$redirect['state']);

        $location = (string) $callback->headers->get('Location');
        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);

        $this->assertSame('error', $query['google']);
        $this->assertSame('account_not_found', $query['reason']);
        $this->assertDatabaseMissing('users', ['email' => 'unknown@example.com']);
    }

    public function test_state_cannot_be_reused(): void
    {
        User::factory()->create(['email' => 'owner@example.com']);
        $this->fakeGoogleProfile('google-123', 'owner@example.com');

        $state = $this->getJson('/api/v1/auth/google/redirect')->json('data.state');

        $this->get('/api/v1/auth/google/callback?code=abc&state='.$state)->assertRedirect();
        $second = $this->get('/api/v1/auth/google/callback?code=abc&state='.$state);

        $location = (string) $second->headers->get('Location');
        $this->assertStringContainsString('reason=invalid_state', $location);
    }

    public function test_unverified_google_email_is_rejected(): void
    {
        User::factory()->create(['email' => 'owner@example.com']);

        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'token'], 200),
            'https://openidconnect.googleapis.com/v1/userinfo' => Http::response([
                'sub' => 'google-123',
                'email' => 'owner@example.com',
                'email_verified' => false,
            ], 200),
        ]);

        $state = $this->getJson('/api/v1/auth/google/redirect')->json('data.state');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$state);

        $this->assertStringContainsString('reason=account_not_found', (string) $callback->headers->get('Location'));
    }

    public function test_exchange_code_expires_after_one_use(): void
    {
        User::factory()->create(['email' => 'owner@example.com']);
        $this->fakeGoogleProfile('google-123', 'owner@example.com');

        $state = $this->getJson('/api/v1/auth/google/redirect')->json('data.state');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$state);
        parse_str((string) parse_url((string) $callback->headers->get('Location'), PHP_URL_QUERY), $query);

        $this->postJson('/api/v1/auth/google/exchange', ['exchange' => $query['google_exchange']])
            ->assertOk();

        $this->postJson('/api/v1/auth/google/exchange', ['exchange' => $query['google_exchange']])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'GOOGLE_EXCHANGE_EXPIRED');
    }

    public function test_google_sign_in_requires_configuration(): void
    {
        config()->set('services.google_auth.client_id', null);
        config()->set('services.google_auth.client_secret', null);

        $this->getJson('/api/v1/auth/google/redirect')
            ->assertStatus(503)
            ->assertJsonPath('error.code', 'GOOGLE_AUTH_NOT_CONFIGURED');
    }

    private function fakeGoogleProfile(string $id, string $email): void
    {
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'token'], 200),
            'https://openidconnect.googleapis.com/v1/userinfo' => Http::response([
                'sub' => $id,
                'email' => $email,
                'email_verified' => true,
                'picture' => 'https://lh3.googleusercontent.com/a/avatar',
            ], 200),
        ]);
    }
}
