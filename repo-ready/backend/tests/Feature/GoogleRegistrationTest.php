<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class GoogleRegistrationTest extends TestCase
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

    public function test_google_registration_creates_user_then_provisions_tenant_workspace(): void
    {
        $this->fakeGoogleProfile('google-777', 'newowner@example.com');

        $redirect = $this->getJson('/api/v1/auth/google/redirect?intent=register')->assertOk()->json('data');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$redirect['state']);
        parse_str((string) parse_url((string) $callback->headers->get('Location'), PHP_URL_QUERY), $query);

        $this->assertSame('register', $query['google_intent']);

        $exchange = $this->postJson('/api/v1/auth/google/exchange', [
            'exchange' => $query['google_exchange'],
        ])->assertOk();

        $user = User::where('email', 'newowner@example.com')->firstOrFail();
        $this->assertSame('google-777', $user->google_id);
        $this->assertNotNull($user->email_verified_at);
        $this->assertCount(0, $user->memberships);

        $token = $exchange->json('data.token');

        $response = $this->withToken($token)->postJson('/api/v1/workspace-registrations', [
            'business_name' => 'Green Valley Supermarket',
            'display_name' => 'Green Valley',
            'industry' => 'Retail',
            'activity_category_slugs' => ['retail-grocery'],
            'module_selection' => 'both',
            'operating_mode' => 'external',
            'country' => 'KE',
            'county' => 'Nairobi',
            'owner_phone' => '254700000000',
            'slug' => 'greenvalley',
            'domain_accepted' => true,
        ])->assertCreated();

        $response->assertJsonPath('data.completed', true)
            ->assertJsonPath('data.slug', 'greenvalley');
        $this->assertSame(
            rtrim((string) config('app.url'), '/').'/greenvalley',
            $response->json('data.url'),
        );

        $tenant = Tenant::where('slug', 'greenvalley')->firstOrFail();
        $this->assertSame('active', $tenant->status);
        $this->assertDatabaseHas('tenant_memberships', [
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'status' => 'active',
        ]);
        $this->assertDatabaseHas('tenant_domains', [
            'slug' => 'greenvalley',
            'status' => 'allocated',
        ]);
    }

    public function test_google_register_intent_links_existing_user_without_creating_a_duplicate(): void
    {
        $user = User::factory()->create(['email' => 'existing@example.com']);
        $this->fakeGoogleProfile('google-888', 'existing@example.com');

        $redirect = $this->getJson('/api/v1/auth/google/redirect?intent=register')->json('data');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$redirect['state']);
        parse_str((string) parse_url((string) $callback->headers->get('Location'), PHP_URL_QUERY), $query);

        $exchange = $this->postJson('/api/v1/auth/google/exchange', [
            'exchange' => $query['google_exchange'],
        ])->assertOk();

        $this->assertSame($user->uuid, $exchange->json('data.user.id'));
        $this->assertSame('google-888', $user->refresh()->google_id);
        $this->assertSame(1, User::where('email', 'existing@example.com')->count());
    }

    public function test_workspace_registration_requires_authentication(): void
    {
        $this->postJson('/api/v1/workspace-registrations', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'greenvalley',
            'domain_accepted' => true,
        ])->assertUnauthorized();
    }

    public function test_workspace_registration_rejects_a_non_generated_slug(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')->postJson('/api/v1/workspace-registrations', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'totally-custom-name',
            'domain_accepted' => true,
        ])->assertUnprocessable();

        $this->assertDatabaseMissing('tenants', ['slug' => 'totally-custom-name']);
    }

    public function test_workspace_registration_returns_domain_conflict_with_suggestions(): void
    {
        $user = User::factory()->create();
        $tenant = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => 'greenvalley',
            'subdomain' => 'greenvalley',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        $this->actingAs($user, 'sanctum')->postJson('/api/v1/workspace-registrations', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'greenvalley',
            'domain_accepted' => true,
        ])->assertStatus(409)->assertJsonPath('error.code', 'DOMAIN_CONFLICT');
    }

    public function test_google_register_flow_with_taken_slug_conflicts(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => 'greenvalley',
            'subdomain' => 'greenvalley',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);
        $this->fakeGoogleProfile('google-999', 'late@example.com');

        $redirect = $this->getJson('/api/v1/auth/google/redirect?intent=register')->json('data');
        $callback = $this->get('/api/v1/auth/google/callback?code=abc&state='.$redirect['state']);
        parse_str((string) parse_url((string) $callback->headers->get('Location'), PHP_URL_QUERY), $query);

        $exchange = $this->postJson('/api/v1/auth/google/exchange', [
            'exchange' => $query['google_exchange'],
        ])->assertOk();

        $this->withToken($exchange->json('data.token'))->postJson('/api/v1/workspace-registrations', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'greenvalley',
            'domain_accepted' => true,
        ])->assertStatus(409)->assertJsonPath('error.code', 'DOMAIN_CONFLICT');

        $this->assertSame(1, Tenant::where('slug', 'greenvalley')->count());
        $this->assertDatabaseHas('users', ['email' => 'late@example.com', 'google_id' => 'google-999']);
    }

    private function fakeGoogleProfile(string $id, string $email): void
    {
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'token'], 200),
            'https://openidconnect.googleapis.com/v1/userinfo' => Http::response([
                'sub' => $id,
                'email' => $email,
                'email_verified' => true,
                'name' => 'Test Owner',
                'picture' => 'https://lh3.googleusercontent.com/a/avatar',
            ], 200),
        ]);
    }
}
