<?php

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TenantAuditLogTest extends TestCase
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

    private function as(User $user, Tenant $tenant): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();

        return $this->withToken($user->createToken('test')->plainTextToken)
            ->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    public function test_tenant_members_can_view_their_own_audit_logs(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $other = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);

        AuditLog::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'action' => 'pos.sale.created',
            'subject_type' => 'PosSale',
            'subject_id' => 1,
        ]);
        AuditLog::create([
            'tenant_id' => $other->id,
            'user_id' => $owner->id,
            'action' => 'pos.sale.created',
            'subject_type' => 'PosSale',
            'subject_id' => 2,
        ]);

        $response = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/audit-logs")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.action', 'pos.sale.created')
            ->assertJsonPath('data.0.actor', $owner->name)
            ->assertJsonPath('meta.total', 1);

        // Cashiers can see the same tenant trail.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/audit-logs")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        // Filters narrow the trail.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/audit-logs?action=void")
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_audit_logs_endpoint_requires_tenant_membership(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $outsider = User::factory()->create();

        $this->as($outsider, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/audit-logs")
            ->assertForbidden();
    }
}
