<?php

namespace Tests\Feature;

use App\Http\Middleware\ResolveTenantPath;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use App\Support\TenantUrl;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class TenantPathResolutionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_first_path_segment_resolves_the_tenant_workspace(): void
    {
        [$tenant] = $this->tenantWithDomain('greenvalley');
        $this->probeRoute();

        $this->getJson('/greenvalley/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', $tenant->id)
            ->assertJsonPath('tenant_slug', 'greenvalley');
    }

    public function test_nested_workspace_paths_keep_the_same_tenant(): void
    {
        [$tenant] = $this->tenantWithDomain('greenvalley');
        $this->probeRoute();

        $this->getJson('/greenvalley/app/settings/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', $tenant->id)
            ->assertJsonPath('tenant_slug', 'greenvalley');
    }

    public function test_unknown_slug_leaves_the_request_unscoped(): void
    {
        $this->tenantWithDomain('greenvalley');
        $this->probeRoute();

        $this->getJson('/nosuchtenant/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', null)
            ->assertJsonPath('tenant_slug', null);
    }

    public function test_inactive_tenant_slug_is_not_resolved(): void
    {
        [$tenant] = $this->tenantWithDomain('greenvalley', 'suspended');
        $this->probeRoute();

        $this->getJson('/greenvalley/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', null);
    }

    public function test_unallocated_domain_slug_is_not_resolved(): void
    {
        $tenant = Tenant::create(['name' => 'Pending', 'slug' => 'pendingws', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => 'pendingws',
            'subdomain' => 'pendingws',
            'status' => 'reserved',
        ]);
        $this->probeRoute();

        $this->getJson('/pendingws/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', null);
    }

    public function test_reserved_platform_paths_are_never_tenant_slugs(): void
    {
        $this->tenantWithDomain('app');

        $middleware = new ResolveTenantPath;

        foreach (config('tenancy.reserved_paths') as $segment) {
            $request = Request::create('/'.$segment.'/anything', 'GET');
            $resolved = null;
            $middleware->handle($request, function (Request $request) use (&$resolved) {
                $resolved = $request->attributes->get('tenant_host_id');

                return response()->json([]);
            });

            $this->assertNull($resolved, "segment {$segment} must stay platform-scoped");
        }

        $this->probeRoute();
        $this->getJson('/app/__probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', null);
    }

    public function test_subdomain_host_resolution_still_works(): void
    {
        [$tenant] = $this->tenantWithDomain('greenvalley');

        Route::middleware('web')->get('/__host_probe', function (Request $request) {
            return response()->json([
                'tenant_host_id' => $request->attributes->get('tenant_host_id'),
            ]);
        });

        $this->getJson('http://greenvalley.'.config('tenancy.base_domain').'/__host_probe')
            ->assertOk()
            ->assertJsonPath('tenant_host_id', $tenant->id);
    }

    public function test_tenant_slug_header_scopes_the_api_tenant_context(): void
    {
        [$tenant, $user] = $this->tenantWithDomain('greenvalley');
        $token = $user->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Tenant-Slug', 'greenvalley')
            ->getJson('/api/v1/me')
            ->assertOk()
            ->assertJsonPath('data.current_tenant.id', $tenant->uuid);
    }

    public function test_slug_header_cannot_select_a_foreign_tenant(): void
    {
        [$ownTenant, $user] = $this->tenantWithDomain('greenvalley');
        [, $rival] = $this->tenantWithDomain('rivalmart');
        $token = $user->createToken('test')->plainTextToken;

        // A foreign slug never grants access: the context falls back to the
        // user's own membership rather than selecting the other tenant.
        $response = $this->withToken($token)
            ->withHeader('X-Tenant-Slug', 'rivalmart')
            ->getJson('/api/v1/me')
            ->assertOk();

        $this->assertSame($ownTenant->uuid, $response->json('data.current_tenant.id'));
        $this->assertNotSame($rival->uuid, $response->json('data.current_tenant.id'));

        $this->withToken($token)
            ->withHeader('X-Tenant-Slug', 'rivalmart')
            ->getJson('/api/v1/tenants/rivalmart')
            ->assertForbidden();
    }

    public function test_tenant_scoped_routes_accept_the_workspace_slug(): void
    {
        [$tenant, $user] = $this->tenantWithDomain('greenvalley');
        $token = $user->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Tenant-Id', $tenant->uuid)
            ->getJson('/api/v1/tenants/greenvalley')
            ->assertOk()
            ->assertJsonPath('data.id', $tenant->uuid);
    }

    public function test_tenant_route_binding_rejects_unknown_and_foreign_slugs(): void
    {
        [, $user] = $this->tenantWithDomain('greenvalley');
        $this->tenantWithDomain('rivalmart');
        $token = $user->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->getJson('/api/v1/tenants/doesnotexist')
            ->assertNotFound();

        $this->withToken($token)
            ->getJson('/api/v1/tenants/rivalmart')
            ->assertForbidden();
    }

    public function test_login_accepts_the_workspace_slug_header(): void
    {
        [$tenant, $user] = $this->tenantWithDomain('greenvalley');
        $user->forceFill(['password' => bcrypt('password')])->save();

        $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'password',
        ], ['X-Tenant-Slug' => 'greenvalley'])
            ->assertOk()
            ->assertJsonPath('data.user.current_tenant.id', $tenant->uuid);
    }

    public function test_public_workspace_endpoint_resolves_slug_to_tenant(): void
    {
        [$tenant] = $this->tenantWithDomain('greenvalley');

        $this->getJson('/api/v1/public/workspaces/greenvalley')
            ->assertOk()
            ->assertJsonPath('data.slug', 'greenvalley')
            ->assertJsonPath('data.tenant_uuid', $tenant->uuid)
            ->assertJsonPath('data.url', TenantUrl::for('greenvalley'));
    }

    public function test_public_workspace_endpoint_hides_unknown_and_inactive_slugs(): void
    {
        $this->tenantWithDomain('greenvalley');
        $this->tenantWithDomain('sleeper', 'suspended');

        $this->getJson('/api/v1/public/workspaces/unknownws')->assertNotFound();
        $this->getJson('/api/v1/public/workspaces/sleeper')->assertNotFound();
    }

    public function test_registration_returns_the_path_workspace_url(): void
    {
        $this->postJson('/api/v1/public/registration', [
            'business_name' => 'Green Valley Supermarket',
            'display_name' => 'Green Valley',
            'industry' => 'Retail',
            'activity_category_slugs' => ['retail-grocery'],
            'module_selection' => 'both',
            'operating_mode' => 'manual',
            'country' => 'KE',
            'county' => 'Nairobi',
            'owner_name' => 'Amina Odhiambo',
            'owner_email' => 'path-url@example.co.ke',
            'owner_phone' => '254700000000',
            'slug' => 'greenvalley',
            'domain_accepted' => true,
            'password' => 'StrongPass1!',
            'password_confirmation' => 'StrongPass1!',
        ])->assertCreated()
            ->assertJsonPath('data.slug', 'greenvalley')
            ->assertJsonPath('data.url', TenantUrl::for('greenvalley'));
    }

    /**
     * @return array{Tenant, User}
     */
    private function tenantWithDomain(string $slug, string $tenantStatus = 'active'): array
    {
        $tenant = Tenant::create(['name' => ucfirst($slug), 'slug' => $slug, 'status' => $tenantStatus]);
        $user = User::factory()->create();
        $tenant->memberships()->create(['user_id' => $user->id, 'status' => 'active', 'joined_at' => now()]);
        $user->assignRole('business-owner', $tenant->id);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => $slug,
            'subdomain' => $slug,
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        return [$tenant, $user];
    }

    private function probeRoute(): void
    {
        Route::middleware('web')->get('/{workspace}/{rest}', function (Request $request) {
            return response()->json([
                'tenant_host_id' => $request->attributes->get('tenant_host_id'),
                'tenant_slug' => $request->attributes->get('tenant_slug'),
            ]);
        })->where('rest', '.*');
    }
}
