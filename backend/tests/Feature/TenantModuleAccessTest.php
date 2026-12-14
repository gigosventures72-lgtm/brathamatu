<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use App\Services\Capabilities\EntitlementService;
use Database\Seeders\CapabilityConfigurationSeeder;
use Database\Seeders\IndustryTaxonomySeeder;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TenantModuleAccessTest extends TestCase
{
    use RefreshDatabase;

    private EntitlementService $entitlements;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([
            RbacSeeder::class,
            IndustryTaxonomySeeder::class,
            CapabilityConfigurationSeeder::class,
        ]);
        $this->entitlements = $this->app->make(EntitlementService::class);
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

    /**
     * @param  array<int, string>  $modules
     * @return array{tenant: Tenant, owner: User}
     */
    private function workspace(array $modules, string $operatingMode = 'brathamatu_pos'): array
    {
        $tenant = Tenant::create([
            'name' => 'Module Workspace',
            'status' => 'active',
            'operating_mode' => $operatingMode,
            'requested_modules' => $modules,
        ]);
        $owner = $this->memberOf($tenant);
        $this->entitlements->grantCoreBundle($tenant, $owner->id);

        return ['tenant' => $tenant, 'owner' => $owner];
    }

    public function test_pos_only_tenant_can_use_pos_but_not_stocktaking(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/stocktake-jobs")
            ->assertForbidden()
            ->assertJsonPath('error.message', 'This module is not included in the tenant registration.');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/schedules")
            ->assertForbidden();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/stocktake/fetch-eligibility")
            ->assertForbidden();
    }

    public function test_stocktaking_only_tenant_keeps_stocktaking_without_pos(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['stocktaking'], 'manual');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/stocktake-jobs")
            ->assertOk();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertForbidden();
    }

    public function test_tenant_with_both_modules_can_use_stocktaking_and_pos(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos', 'stocktaking']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/stocktake-jobs")
            ->assertOk();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk();
    }

    public function test_pos_only_tenant_can_request_stocktaking_and_keeps_pos_first(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['module_selection' => 'both'])
            ->assertOk();

        $this->assertSame(['pos', 'stocktaking'], $tenant->fresh()->requested_modules);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/stocktake-jobs")
            ->assertOk();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk();
    }

    public function test_stocktaking_tenant_adding_pos_keeps_stocktaking_first(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['stocktaking'], 'manual');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['module_selection' => 'both'])
            ->assertOk()
            ->assertJsonPath('data.operating_mode', 'brathamatu_pos');

        $this->assertSame(['stocktaking', 'pos'], $tenant->fresh()->requested_modules);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk();
    }

    public function test_stocktaking_tenant_upgrading_operating_mode_also_gets_pos_module(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['stocktaking'], 'manual');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['operating_mode' => 'brathamatu_pos'])
            ->assertOk()
            ->assertJsonPath('data.operating_mode', 'brathamatu_pos');

        $this->assertSame(['stocktaking', 'pos'], $tenant->fresh()->requested_modules);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk();
    }

    public function test_pos_tenant_cannot_drop_the_pos_module_while_on_brathamatu_pos_mode(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['module_selection' => 'stocktaking'])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.module_selection.0', 'BrathaMatu POS operating mode requires the POS module to be selected.');

        $this->assertSame(['pos'], $tenant->fresh()->requested_modules);
    }

    public function test_tenant_cannot_downgrade_modules_only_upgrade_is_allowed(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos', 'stocktaking']);

        // Dropping stocktaking while keeping POS is a downgrade — blocked.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['module_selection' => 'pos'])
            ->assertUnprocessable()
            ->assertJsonPath(
                'error.details.module_selection.0',
                'Modules can only be added, not removed. Contact BrathaMatu support to downgrade your plan.',
            );

        $this->assertSame(['pos', 'stocktaking'], $tenant->fresh()->requested_modules);

        // Re-submitting the same modules is harmless and still succeeds.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}", ['module_selection' => 'both'])
            ->assertOk();

        $this->assertSame(['pos', 'stocktaking'], $tenant->fresh()->requested_modules);
    }

    public function test_pos_only_tenant_reports_and_analytics_hide_stocktaking(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->workspace(['pos']);

        $reports = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/reports")
            ->assertOk()
            ->json('data.available');

        $this->assertContains('pos_sales', $reports);
        $this->assertNotContains('stocktake_jobs', $reports);

        $analytics = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/analytics/overview")
            ->assertOk()
            ->json('data');

        $kpiKeys = collect($analytics['kpis'])->pluck('key');
        $seriesKeys = collect($analytics['series'])->pluck('key');

        $this->assertContains('sales_30d', $kpiKeys);
        $this->assertNotContains('active_jobs', $kpiKeys);
        $this->assertNotContains('open_disputes', $kpiKeys);
        $this->assertContains('sales', $seriesKeys);
        $this->assertNotContains('jobs', $seriesKeys);
    }

    public function test_reconciliation_migration_repairs_pos_module_operating_mode_drift(): void
    {
        $posDrift = Tenant::create([
            'name' => 'POS Module Drift',
            'status' => 'active',
            'operating_mode' => 'manual',
            'requested_modules' => ['stocktaking', 'pos'],
        ]);
        $modeDrift = Tenant::create([
            'name' => 'Mode Drift',
            'status' => 'active',
            'operating_mode' => 'brathamatu_pos',
            'requested_modules' => ['stocktaking'],
        ]);
        $stockOnly = Tenant::create([
            'name' => 'Stocktaking Only',
            'status' => 'active',
            'operating_mode' => 'manual',
            'requested_modules' => ['stocktaking'],
        ]);

        $migration = include database_path('migrations/2026_12_11_000000_sync_pos_module_and_operating_mode.php');
        $migration->up();

        $this->assertSame('brathamatu_pos', $posDrift->fresh()->operating_mode);
        $this->assertSame(['stocktaking', 'pos'], $posDrift->fresh()->requested_modules);
        $this->assertSame(['stocktaking', 'pos'], $modeDrift->fresh()->requested_modules);
        $this->assertSame('brathamatu_pos', $modeDrift->fresh()->operating_mode);
        $this->assertSame('manual', $stockOnly->fresh()->operating_mode);
        $this->assertSame(['stocktaking'], $stockOnly->fresh()->requested_modules);
    }
}
