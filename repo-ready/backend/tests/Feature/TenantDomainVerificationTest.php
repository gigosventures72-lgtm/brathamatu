<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Models\User;
use App\Services\Tenancy\Contracts\DomainDnsResolver;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class TenantDomainVerificationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_owner_claims_and_verifies_a_custom_domain_with_a_txt_record(): void
    {
        $resolver = $this->fakeResolver();
        [$tenant, $owner] = $this->tenantWithOwner();

        $claim = $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'Shop.Example.COM.'])
            ->assertOk()
            ->json('data');

        $this->assertSame('shop.example.com', $claim['custom_domain']);
        $this->assertSame('unverified', $claim['verification_status']);
        $this->assertSame('TXT', $claim['dns_record']['type']);
        $this->assertSame('_brathamatu-verification.shop.example.com', $claim['dns_record']['name']);

        $resolver->records = [$claim['dns_record']['value']];

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/domains/custom/verify")
            ->assertOk()
            ->assertJsonPath('data.verification_status', 'verified')
            ->assertJsonPath('data.custom_domain', 'shop.example.com');

        $this->assertNotNull(TenantDomain::where('tenant_id', $tenant->id)->value('verified_at'));
    }

    public function test_unmatched_txt_record_marks_verification_failed(): void
    {
        $resolver = $this->fakeResolver();
        $resolver->records = ['some-other-value'];
        [$tenant, $owner] = $this->tenantWithOwner();

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'shop.example.com'])
            ->assertOk();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/domains/custom/verify")
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'DOMAIN_VERIFICATION_FAILED');

        $this->assertSame('failed', TenantDomain::where('tenant_id', $tenant->id)->value('verification_status'));
    }

    public function test_platform_subdomains_and_invalid_hostnames_are_rejected(): void
    {
        $this->fakeResolver();
        [$tenant, $owner] = $this->tenantWithOwner();

        $base = (string) config('tenancy.base_domain');

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'shop.'.$base])
            ->assertUnprocessable();

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'not a domain'])
            ->assertUnprocessable();
    }

    public function test_a_domain_cannot_be_claimed_by_two_tenants(): void
    {
        $this->fakeResolver();
        [$first, $firstOwner] = $this->tenantWithOwner();
        [$second, $secondOwner] = $this->tenantWithOwner();

        $this->as($firstOwner, $first)
            ->putJson("/api/v1/tenants/{$first->uuid}/domains/custom", ['domain' => 'shop.example.com'])
            ->assertOk();

        $this->as($secondOwner, $second)
            ->putJson("/api/v1/tenants/{$second->uuid}/domains/custom", ['domain' => 'shop.example.com'])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.domain.0', 'This domain is already connected to another business.');
    }

    public function test_owner_can_disconnect_the_custom_domain(): void
    {
        $this->fakeResolver();
        [$tenant, $owner] = $this->tenantWithOwner();

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'shop.example.com'])
            ->assertOk();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/domains/custom")
            ->assertOk()
            ->assertJsonPath('data.custom_domain', null)
            ->assertJsonPath('data.verification_status', 'unverified');
    }

    public function test_member_without_tenant_update_permission_cannot_claim_domains(): void
    {
        $this->fakeResolver();
        [$tenant] = $this->tenantWithOwner();
        $branchManager = User::factory()->create();
        $tenant->memberships()->create(['user_id' => $branchManager->id, 'status' => 'active', 'joined_at' => now()]);
        $branchManager->assignRole('branch-manager', $tenant->id);

        $this->as($branchManager, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/domains/custom", ['domain' => 'shop.example.com'])
            ->assertForbidden();
    }

    /**
     * @return array{Tenant, User}
     */
    private function tenantWithOwner(): array
    {
        $slug = 'domainco'.Str::lower(Str::random(6));
        $tenant = Tenant::create(['name' => 'Domain Co', 'slug' => $slug, 'status' => 'active']);
        $owner = User::factory()->create();
        $tenant->memberships()->create(['user_id' => $owner->id, 'status' => 'active', 'joined_at' => now()]);
        $owner->assignRole('business-owner', $tenant->id);
        TenantDomain::create([
            'tenant_id' => $tenant->id,
            'slug' => $slug,
            'subdomain' => $slug,
            'status' => 'allocated',
            'allocated_at' => now(),
        ]);

        return [$tenant, $owner];
    }

    private function as(User $user, Tenant $tenant): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();

        return $this->withToken($user->createToken('test')->plainTextToken)
            ->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    private function fakeResolver(): object
    {
        $resolver = new class implements DomainDnsResolver
        {
            /** @var list<string> */
            public array $records = [];

            public function txtRecords(string $name): array
            {
                return $this->records;
            }
        };

        $this->app->instance(DomainDnsResolver::class, $resolver);

        return $resolver;
    }
}
