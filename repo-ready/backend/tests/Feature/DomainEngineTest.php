<?php

namespace Tests\Feature;

use App\Models\DomainReservation;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use App\Services\Tenancy\DomainEngine;
use App\Services\Tenancy\TenantContext;
use App\Support\TenantUrl;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Tests\TestCase;

class DomainEngineTest extends TestCase
{
    use RefreshDatabase;

    public function test_suggestions_are_generated_from_the_business_name(): void
    {
        $response = $this->getJson('/api/v1/public/domains/suggestions?business_name=Green%20Valley%20Supermarket&location=Nairobi');

        $response->assertOk()
            ->assertJsonPath('data.suggestions.0.slug', 'greenvalley')
            ->assertJsonFragment(['slug' => 'greenvalleysupermarket'])
            ->assertJsonFragment(['slug' => 'greenvalleyshop'])
            ->assertJsonFragment(['slug' => 'greenvalley2']);
    }

    public function test_single_suggestion_returns_only_the_first_available_address(): void
    {
        $response = $this->getJson('/api/v1/public/domains/suggestion?business_name=Green%20Valley%20Supermarket&location=Nairobi');

        $response->assertOk()
            ->assertJsonPath('data.suggestion.slug', 'greenvalley')
            ->assertJsonPath('data.suggestion.subdomain', 'greenvalley.communitygroup.co.ke')
            ->assertJsonPath('data.suggestion.url', TenantUrl::for('greenvalley'))
            ->assertJsonPath('data.suggestion.available', true)
            ->assertJsonMissingPath('data.suggestions');
    }

    public function test_single_suggestion_skips_taken_addresses(): void
    {
        Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);

        $this->getJson('/api/v1/public/domains/suggestion?business_name=Green%20Valley%20Supermarket')
            ->assertOk()
            ->assertJsonPath('data.suggestion.slug', 'greenvalleysupermarket')
            ->assertJsonPath('data.suggestion.available', true);
    }

    public function test_availability_reports_whether_a_slug_is_generated_for_the_business(): void
    {
        $this->postJson('/api/v1/public/domains/availability', [
            'slug' => 'greenvalley2',
            'business_name' => 'Green Valley Supermarket',
        ])->assertOk()
            ->assertJsonPath('data.available', true)
            ->assertJsonPath('data.generated', true);

        $this->postJson('/api/v1/public/domains/availability', [
            'slug' => 'myrealbusinessdomain',
            'business_name' => 'Green Valley Supermarket',
        ])->assertOk()
            ->assertJsonPath('data.available', false)
            ->assertJsonPath('data.generated', false);
    }

    public function test_reserved_and_existing_names_are_unavailable(): void
    {
        $domains = app(DomainEngine::class);

        $this->assertFalse($domains->isAvailable('admin'));

        Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);

        $this->assertFalse($domains->isAvailable('greenvalley'));
    }

    public function test_platform_and_existing_subdomains_are_unavailable(): void
    {
        $domains = app(DomainEngine::class);

        foreach (['www', 'api', 'app', 'admin', 'mail', 'support', 'status', 'communitynet', 'ecosystem', 'kuku', 'onlineconsole'] as $slug) {
            $this->assertFalse($domains->isAvailable($slug), "{$slug} must be reserved");
        }
    }

    public function test_tenant_url_uses_subdomain_when_enabled(): void
    {
        config()->set('app.url', 'https://communitygroup.co.ke');
        config()->set('tenancy.subdomains_enabled', true);

        $this->assertSame(
            'https://greenvalley.'.config('tenancy.base_domain'),
            TenantUrl::for('greenvalley'),
        );

        config()->set('tenancy.subdomains_enabled', false);

        $this->assertSame(
            rtrim((string) config('app.url'), '/').'/greenvalley',
            TenantUrl::for('greenvalley'),
        );
    }

    public function test_reservation_is_atomic_and_second_request_gets_conflict_alternatives(): void
    {
        $domains = app(DomainEngine::class);

        $first = $domains->reserve('greenvalley', 'Green Valley Supermarket', 'owner@example.com');
        $second = $domains->reserve('greenvalley', 'Green Valley Supermarket', 'other@example.com');

        $this->assertTrue($first['reserved']);
        $this->assertTrue($second['conflict']);
        $this->assertContains('greenvalley2', array_column($second['suggestions'], 'slug'));
    }

    public function test_invalid_and_reserved_slugs_are_rejected_by_the_api(): void
    {
        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley',
            'slug' => 'admin',
        ])->assertStatus(422)
            ->assertJsonPath('error.details.slug.0', 'This domain name is reserved or prohibited.');

        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley',
            'slug' => 'green valley!',
        ])->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['slug']]]);
    }

    public function test_domain_check_rejects_slugs_not_generated_for_the_business(): void
    {
        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'myrealbusinessdomain',
        ])->assertUnprocessable()
            ->assertJsonPath('error.details.slug.0', 'Choose one of the workspace addresses generated for your business.');

        $this->assertDatabaseCount('domain_reservations', 0);
    }

    public function test_domain_check_reserves_a_generated_slug_exactly_once(): void
    {
        $suggested = $this->getJson('/api/v1/public/domains/suggestion?business_name=Green%20Valley%20Supermarket')
            ->assertOk()
            ->json('data.suggestion.slug');

        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => $suggested,
            'registration_attempt_uuid' => '01J9Z0000000000000000000A1',
        ])->assertOk()
            ->assertJsonPath('data.reserved', true)
            ->assertJsonPath('data.slug', 'greenvalley');

        // A reservation owned by a different registration attempt cannot be claimed.
        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => $suggested,
            'owner_email' => 'other@example.com',
            'registration_attempt_uuid' => '01J9Z0000000000000000000B2',
        ])->assertStatus(409)
            ->assertJsonPath('error.code', 'DOMAIN_CONFLICT');

        $this->assertSame(1, DomainReservation::where('slug', 'greenvalley')->count());
    }

    public function test_domain_check_rejects_a_taken_generated_slug(): void
    {
        Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);

        $this->postJson('/api/v1/public/domains/check', [
            'business_name' => 'Green Valley Supermarket',
            'slug' => 'greenvalley',
        ])->assertStatus(409)
            ->assertJsonPath('error.code', 'DOMAIN_CONFLICT');
    }

    public function test_platform_cannot_override_the_configured_platform_domain(): void
    {
        $this->seed(RbacSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->postJson('/api/v1/platform/domains/settings', ['base_domain' => 'customer-owned.example'])
            ->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['base_domain']]]);

        $this->assertDatabaseCount('domain_settings', 0);
    }

    public function test_platform_allocation_rejects_addresses_not_generated_for_the_tenant(): void
    {
        $this->seed(RbacSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->postJson('/api/v1/platform/domains/allocate', [
                'tenant_uuid' => $tenant->uuid,
                'slug' => 'myrealbusinessdomain',
            ])->assertUnprocessable()
            ->assertJsonPath('error.details.slug.0', 'Choose an address generated from the tenant name.');

        $this->assertDatabaseCount('tenant_domains', 0);
    }

    public function test_platform_domain_settings_round_trip_and_drive_reservation_window(): void
    {
        $this->seed(RbacSeeder::class);
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');
        $token = $admin->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->getJson('/api/v1/platform/domains/settings')
            ->assertOk()
            ->assertJsonPath('data.reservation_minutes', 30);

        $this->withToken($token)
            ->postJson('/api/v1/platform/domains/settings', [
                'reservation_minutes' => 120,
                'verification_minutes' => 45,
                'invitation_days' => 10,
            ])->assertOk()
            ->assertJsonPath('data.reservation_minutes', 120);

        $this->withToken($token)
            ->getJson('/api/v1/platform/domains/settings')
            ->assertOk()
            ->assertJsonPath('data.reservation_minutes', 120)
            ->assertJsonPath('data.invitation_days', 10);

        $this->assertSame(120, app(DomainEngine::class)->reservationMinutes());
    }

    public function test_expired_reservation_can_be_reused(): void
    {
        $domains = app(DomainEngine::class);
        $first = $domains->reserve('renewme', 'Renew Me', 'owner@example.com', null, null, -1);

        $this->assertTrue($first['reserved']);
        $this->assertSame(1, $domains->expireReservations());
        $this->assertTrue($domains->isAvailable('renewme'));

        $second = $domains->reserve('renewme', 'Renew Me', 'new-owner@example.com');

        $this->assertTrue($second['reserved']);
        $this->assertSame(2, DomainReservation::where('slug', 'renewme')->count());
        $this->assertDatabaseHas('domain_allocation_logs', [
            'slug' => 'renewme',
            'action' => 'reservation_expired',
        ]);
    }

    public function test_repeated_reservation_for_the_same_registration_attempt_is_idempotent(): void
    {
        $domains = app(DomainEngine::class);

        $first = $domains->reserve('retrybusiness', 'Retry Business', 'owner@example.com', '01J9Z000000000000000000000');
        $retry = $domains->reserve('retrybusiness', 'Retry Business', 'owner@example.com', '01J9Z000000000000000000000');

        $this->assertTrue($first['reserved']);
        $this->assertTrue($retry['reserved']);
        $this->assertSame($first['expires_at'], $retry['expires_at']);
        $this->assertSame(1, DomainReservation::where('slug', 'retrybusiness')->count());
    }

    public function test_conflict_alternatives_prioritize_the_next_numbered_name(): void
    {
        $domains = app(DomainEngine::class);
        $domains->reserve('greenvalley', 'Green Valley Supermarket', 'owner@example.com');

        $conflict = $domains->reserve('greenvalley', 'Green Valley Supermarket', 'other@example.com');

        $this->assertTrue($conflict['conflict']);
        $this->assertSame('greenvalley2', $conflict['suggestions'][0]['slug']);
    }

    public function test_normalization_transliterates_names_and_obeys_configured_slug_length(): void
    {
        config([
            'tenancy.minimum_slug_length' => 3,
            'tenancy.maximum_slug_length' => 12,
        ]);

        $domains = app(DomainEngine::class);

        $this->assertSame('josemarket', $domains->normalize('José Market'));

        $this->expectException(\InvalidArgumentException::class);
        $domains->normalize('AB');
    }

    public function test_allocated_tenant_subdomain_is_resolved_and_unknown_subdomains_are_rejected(): void
    {
        config(['tenancy.base_domain' => 'communitygroup.co.ke']);
        $tenant = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => 'greenvalley',
            'subdomain' => 'greenvalley',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        $this->getJson('https://greenvalley.communitygroup.co.ke/api/v1/public/domains/suggestions?business_name=Another%20Business')
            ->assertOk();

        $this->getJson('https://notallocated.communitygroup.co.ke/api/v1/public/domains/suggestions?business_name=Another%20Business')
            ->assertNotFound();
    }

    public function test_tenant_context_uses_the_host_tenant_and_rejects_a_mismatched_tenant_header(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Blue Market', 'slug' => 'bluemarket', 'status' => 'active']);
        $user = User::factory()->create();
        $tenant->members()->attach($user->id, ['status' => 'active', 'joined_at' => now()]);

        $request = Request::create('https://greenvalley.communitygroup.co.ke/api/v1/tenant');
        $request->setUserResolver(fn () => $user);
        $request->attributes->set('tenant_host_id', $tenant->id);
        $this->assertSame($tenant->id, (new TenantContext($request))->id());

        $request->headers->set('X-Tenant-Id', $otherTenant->uuid);
        $this->assertNull((new TenantContext($request))->id());
    }

    public function test_allocated_tenant_web_hosts_are_not_redirected_to_the_canonical_parent_host(): void
    {
        config([
            'tenancy.base_domain' => 'communitygroup.co.ke',
            'marketing.canonical_base' => 'https://communitygroup.co.ke',
        ]);
        $tenant = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => 'greenvalley',
            'subdomain' => 'greenvalley',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        $this->get('https://greenvalley.communitygroup.co.ke/robots.txt')->assertOk();
    }

    public function test_allocate_for_tenant_gives_a_slugless_tenant_a_workspace_url(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley Store', 'status' => 'active']);

        $slug = app(DomainEngine::class)->allocateForTenant($tenant);

        $this->assertNotNull($slug);
        $this->assertSame($slug, $tenant->fresh()->slug);
        $this->assertDatabaseHas('tenant_domains', [
            'tenant_id' => $tenant->id,
            'slug' => $slug,
            'status' => 'allocated',
        ]);
        $this->assertSame(TenantUrl::for($slug), TenantUrl::forTenant($tenant->fresh()));
    }

    public function test_allocate_for_tenant_is_idempotent_and_never_duplicates(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley Store', 'status' => 'active']);
        $engine = app(DomainEngine::class);

        $first = $engine->allocateForTenant($tenant);
        $second = $engine->allocateForTenant($tenant->fresh());

        $this->assertSame($first, $second);
        $this->assertSame(1, TenantDomain::where('tenant_id', $tenant->id)->count());
    }

    public function test_allocate_for_tenant_skips_slugs_taken_by_other_tenants(): void
    {
        $taken = Tenant::create(['name' => 'Green Valley', 'slug' => 'greenvalley', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $taken->id,
            'slug' => 'greenvalley',
            'subdomain' => 'greenvalley',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);
        $tenant = Tenant::create(['name' => 'Green Valley Store', 'status' => 'active']);

        $slug = app(DomainEngine::class)->allocateForTenant($tenant);

        $this->assertNotNull($slug);
        $this->assertNotSame('greenvalley', $slug);
        $this->assertSame(1, TenantDomain::where('slug', 'greenvalley')->count());
    }

    public function test_allocate_domains_command_backfills_existing_tenants(): void
    {
        $tenant = Tenant::create(['name' => 'Legacy Business', 'status' => 'active']);
        $already = Tenant::create(['name' => 'Has Domain', 'slug' => 'hasdomain', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $already->id,
            'slug' => 'hasdomain',
            'subdomain' => 'hasdomain',
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        $this->artisan('tenants:allocate-domains')->assertSuccessful();

        $this->assertNotNull($tenant->fresh()->slug);
        $this->assertDatabaseHas('tenant_domains', ['tenant_id' => $tenant->id, 'status' => 'allocated']);
        $this->assertSame(1, TenantDomain::where('tenant_id', $already->id)->count());
    }
}
