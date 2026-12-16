<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantActivityCataloguePolicy;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MixedActivityTest extends TestCase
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

    public function test_mixed_activities_isolate_terminal_assignment_catalogue_policy_and_conflicts(): void
    {
        $tenant = Tenant::create([
            'name' => 'Mixed Retail Group',
            'status' => 'active',
            'catalogue_policy' => 'separated',
        ]);
        $otherTenant = Tenant::create([
            'name' => 'Foreign Retail Group',
            'status' => 'active',
            'catalogue_policy' => 'shared',
        ]);
        $owner = $this->memberOf($tenant);
        $otherOwner = $this->memberOf($otherTenant);

        $retail = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
            'source' => 'tenant',
        ]);
        $restaurant = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Restaurant',
            'status' => 'active',
            'is_primary' => false,
            'source' => 'tenant',
        ]);
        $foreignActivity = TenantActivity::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'Foreign activity',
            'status' => 'active',
            'is_primary' => true,
            'source' => 'tenant',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Mixed Main',
            'status' => 'active',
        ]);
        $branch->activities()->attach($retail->id, ['tenant_id' => $tenant->id]);
        $branch->activities()->attach($restaurant->id, ['tenant_id' => $tenant->id]);
        $terminal = PosTerminal::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'name' => 'Mixed Restaurant Till',
            'profile_key' => 'restaurant',
            'cart_mode' => 'table',
            'status' => 'active',
        ]);
        $foreignTerminal = PosTerminal::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'Foreign Till',
            'profile_key' => 'retail',
            'cart_mode' => 'retail',
            'status' => 'active',
        ]);

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/activities/{$restaurant->uuid}/terminals/{$terminal->uuid}")
            ->assertOk()
            ->assertJsonPath('data.status', 'active');

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/activities/{$retail->uuid}/catalogue-policy", [
                'catalogue_scope' => 'separated',
                'configuration' => ['catalogue_name' => 'Retail catalogue'],
            ])
            ->assertOk()
            ->assertJsonPath('data.catalogue_scope', 'separated');

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/activities/{$restaurant->uuid}/catalogue-policy", [
                'catalogue_scope' => 'shared',
                'configuration' => ['catalogue_name' => 'Restaurant catalogue'],
            ])
            ->assertOk()
            ->assertJsonPath('data.catalogue_scope', 'shared');

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/activities/{$retail->uuid}/terminals/{$foreignTerminal->uuid}")
            ->assertStatus(404);

        $this->as($otherOwner, $otherTenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/mixed-activities/summary")
            ->assertForbidden();

        $summary = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/mixed-activities/summary")
            ->assertOk()
            ->assertJsonCount(2, 'data.activities')
            ->assertJsonPath('data.activities.0.is_primary', true)
            ->json('data');

        $this->assertSame('separated', $summary['tenant']['catalogue_policy']);
        $this->assertGreaterThanOrEqual(1, count($summary['open_conflicts']));
        $this->assertDatabaseHas('tenant_activity_terminal_assignments', [
            'tenant_id' => $tenant->id,
            'tenant_activity_id' => $restaurant->id,
            'pos_terminal_id' => $terminal->id,
            'status' => 'active',
        ]);
        $this->assertDatabaseHas('tenant_activity_catalogue_policies', [
            'tenant_id' => $tenant->id,
            'tenant_activity_id' => $restaurant->id,
            'catalogue_scope' => 'shared',
        ]);
        $this->assertDatabaseMissing('tenant_activity_terminal_assignments', [
            'tenant_id' => $tenant->id,
            'tenant_activity_id' => $retail->id,
            'pos_terminal_id' => $foreignTerminal->id,
        ]);
    }
}
