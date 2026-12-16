<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class SecurityPenetrationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    private function memberOf(Tenant $tenant, string $role = 'business-owner'): User
    {
        $user = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $user->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $user->assignRole($role, $tenant->id);

        return $user;
    }

    private function tokenFor(User $user): string
    {
        return $user->createToken('pentest')->plainTextToken;
    }

    public function test_unauthenticated_requests_to_protected_endpoints_are_rejected(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);

        foreach ([
            '/api/v1/me',
            '/api/v1/tenants',
            '/api/v1/tenants/'.$tenant->uuid,
            '/api/v1/tenants/'.$tenant->uuid.'/members',
            '/api/v1/tenants/'.$tenant->uuid.'/products',
            '/api/v1/tenants/'.$tenant->uuid.'/branches',
            '/api/v1/platform/tenants',
            '/api/v1/platform/overview',
        ] as $uri) {
            $this->getJson($uri)->assertStatus(401);
        }
    }

    public function test_malformed_and_forged_bearer_tokens_are_rejected(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $user = $this->memberOf($tenant);

        foreach (['not-a-token', '1|fake', $user->id.'|'.str_repeat('a', 40), ''] as $token) {
            $this->withToken($token)
                ->getJson('/api/v1/tenants/'.$tenant->uuid.'/members')
                ->assertStatus(401);
        }
    }

    public function test_cashier_cannot_reach_administrative_surfaces(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $token = $this->tokenFor($cashier);

        // Team/member administration
        $this->withToken($token)->getJson('/api/v1/tenants/'.$tenant->uuid.'/members')->assertStatus(403);
        // Tenant settings/profile mutation
        $this->withToken($token)->patchJson('/api/v1/tenants/'.$tenant->uuid, ['name' => 'Hijacked'])->assertStatus(403);
        // Catalogue writes
        $this->withToken($token)->postJson('/api/v1/tenants/'.$tenant->uuid.'/products', [
            'name' => 'Injected Product',
        ])->assertStatus(403);
        // Platform administration
        $this->withToken($token)->getJson('/api/v1/platform/tenants')->assertStatus(403);
        $this->withToken($token)->getJson('/api/v1/platform/finance/overview')->assertStatus(403);

        $this->assertSame('Acme', $tenant->fresh()->name);
        $this->assertSame(0, Product::withoutGlobalScopes()->count());
    }

    public function test_cross_tenant_nested_resources_return_not_found(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $userA = $this->memberOf($tenantA);
        $token = $this->tokenFor($userA);

        $branchB = Branch::create(['tenant_id' => $tenantB->id, 'name' => 'B Secret Branch', 'status' => 'active']);
        $productB = Product::create(['tenant_id' => $tenantB->id, 'name' => 'B Secret Product', 'status' => 'active', 'tracking_mode' => 'quantity']);

        // Member of A cannot read B's branch/product even when addressed under A's tenant path.
        $this->withToken($token)->getJson('/api/v1/tenants/'.$tenantA->uuid.'/branches/'.$branchB->uuid)->assertStatus(404);
        $this->withToken($token)->getJson('/api/v1/tenants/'.$tenantA->uuid.'/products/'.$productB->uuid)->assertStatus(404);
        $this->withToken($token)->patchJson('/api/v1/tenants/'.$tenantA->uuid.'/branches/'.$branchB->uuid, ['name' => 'Pwned'])->assertStatus(404);

        // And cannot address B's tenant at all.
        $this->withToken($token)->getJson('/api/v1/tenants/'.$tenantB->uuid.'/branches')->assertStatus(403);
    }

    public function test_sqli_payloads_in_search_and_filter_params_do_not_leak_or_crash(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $userA = $this->memberOf($tenantA);
        $token = $this->tokenFor($userA);

        Branch::create(['tenant_id' => $tenantA->id, 'name' => "A-Branch' OR '1'='1", 'status' => 'active']);
        Branch::create(['tenant_id' => $tenantB->id, 'name' => 'B-Branch-SHOULD-NEVER-APPEAR', 'status' => 'active']);

        $payloads = [
            "' OR '1'='1",
            "' OR 1=1--",
            "%' UNION SELECT id,name FROM branches--",
            '1; DROP TABLE branches--',
            "') OR ('1'='1",
        ];

        foreach ($payloads as $payload) {
            $response = $this->withToken($token)
                ->getJson('/api/v1/tenants/'.$tenantA->uuid.'/branches?search='.urlencode($payload));

            $response->assertOk();
            $this->assertStringNotContainsString(
                'B-Branch-SHOULD-NEVER-APPEAR',
                $response->getContent(),
                'Cross-tenant data leaked via SQLi payload: '.$payload
            );
        }

        // Table still exists and intact.
        $this->assertSame(2, Branch::withoutGlobalScopes()->count());
    }

    public function test_registration_mass_assignment_cannot_grant_privileges(): void
    {
        $tenant = Tenant::create(['name' => 'Existing', 'status' => 'active']);

        $response = $this->postJson('/api/v1/auth/register', [
            'name' => 'Mallory Attacker',
            'email' => 'mallory@example.co.ke',
            'password' => 'StrongPass1!',
            'password_confirmation' => 'StrongPass1!',
            // Privilege-escalation fields that must be ignored.
            'is_platform_admin' => true,
            'platform_role' => 'super-admin',
            'role' => 'super-admin',
            'tenant_id' => $tenant->id,
            'must_change_password' => false,
            'email_verified_at' => now()->toDateTimeString(),
        ]);

        $response->assertCreated();
        $user = User::where('email', 'mallory@example.co.ke')->firstOrFail();

        $this->assertFalse($user->isPlatformAdmin());
        $this->assertFalse($user->isMemberOf($tenant));
        $this->assertSame(0, $user->roles()->count());
        $this->assertNull($user->email_verified_at);
    }

    public function test_tenant_update_cannot_inject_protected_fields(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $token = $this->tokenFor($owner);

        $this->withToken($token)->patchJson('/api/v1/tenants/'.$tenant->uuid, [
            'name' => 'Acme Renamed',
            'uuid' => 'attacker-controlled-uuid',
            'status' => 'suspended',
            'id' => 99999,
        ])->assertOk();

        $fresh = $tenant->fresh();
        $this->assertSame('Acme Renamed', $fresh->name);
        $this->assertSame($tenant->uuid, $fresh->uuid);
        $this->assertSame('active', $fresh->status);
        $this->assertSame($tenant->id, $fresh->id);
    }

    public function test_invitation_token_guessing_fails(): void
    {
        $this->getJson('/api/v1/public/invitations/'.str_repeat('a', 48))->assertStatus(404);
        $this->getJson('/api/v1/public/invitations/not-a-real-token')->assertStatus(404);
        $this->postJson('/api/v1/public/invitations/'.str_repeat('b', 48).'/activate', [
            'name' => 'Guessing Intruder',
        ])->assertStatus(404);
    }

    public function test_password_reset_with_forged_token_fails(): void
    {
        $user = User::factory()->create();

        $this->postJson('/api/v1/auth/reset-password', [
            'token' => str_repeat('x', 64),
            'email' => $user->email,
            'password' => 'NewStrong1!',
            'password_confirmation' => 'NewStrong1!',
        ])->assertStatus(422);

        // Original password hash untouched.
        $this->assertTrue(Hash::check('password', $user->fresh()->password));
    }

    public function test_login_is_rate_limited_against_credential_stuffing(): void
    {
        $user = User::factory()->create();

        $codes = [];
        for ($i = 0; $i < 12; $i++) {
            $response = $this->postJson('/api/v1/auth/login', [
                'email' => $user->email,
                'password' => 'wrong-password-'.$i,
            ]);
            $codes[] = $response->status();
        }

        $this->assertContains(429, $codes, 'Login endpoint did not rate-limit brute force attempts.');
    }

    public function test_tenant_slug_header_cannot_escape_membership(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        TenantDomain::create([
            'tenant_id' => $tenantB->id,
            'slug' => 'tenant-b',
            'subdomain' => 'tenant-b',
            'status' => 'allocated',
        ]);

        $userA = $this->memberOf($tenantA);
        $token = $this->tokenFor($userA);

        $me = $this->withToken($token)->withHeader('X-Tenant-Slug', 'tenant-b')
            ->getJson('/api/v1/me')
            ->assertOk();

        $this->assertSame($tenantA->uuid, $me->json('data.current_tenant.id'));

        $this->withToken($token)->withHeader('X-Tenant-Slug', 'tenant-b')
            ->getJson('/api/v1/tenants/'.$tenantB->uuid.'/members')
            ->assertStatus(403);
    }

    public function test_member_cannot_self_promote_via_role_fields(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        // Low-privilege member attempts to grant themselves owner powers.
        $staff = $this->memberOf($tenant, 'pos-cashier');
        $token = $this->tokenFor($staff);

        $this->withToken($token)->patchJson('/api/v1/tenants/'.$tenant->uuid.'/members/'.$staff->uuid, [
            'roles' => ['business-owner'],
            'permissions' => ['*'],
            'is_platform_admin' => true,
        ])->assertStatus(403);

        $this->assertFalse($staff->fresh()->isPlatformAdmin());
        $this->assertFalse($staff->fresh()->hasPermission('tenant.users.manage', $tenant->id));
    }
}
