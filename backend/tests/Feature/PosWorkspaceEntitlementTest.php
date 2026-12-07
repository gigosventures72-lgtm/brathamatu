<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Services\Capabilities\EntitlementService;
use Database\Seeders\CapabilityConfigurationSeeder;
use Database\Seeders\IndustryTaxonomySeeder;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosWorkspaceEntitlementTest extends TestCase
{
    use RefreshDatabase;

    private EntitlementService $entitlements;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([RbacSeeder::class, IndustryTaxonomySeeder::class, CapabilityConfigurationSeeder::class]);
        $this->entitlements = $this->app->make(EntitlementService::class);
    }

    public function test_pos_sales_entitlement_includes_stocktaking_core(): void
    {
        $tenant = Tenant::create(['name' => 'POS Only', 'status' => 'active']);
        $this->entitlements->grant($tenant, 'pos.sales');

        $this->assertTrue($this->entitlements->isGranted($tenant, 'pos.sales'));
        $this->assertTrue($this->entitlements->isGranted($tenant, 'stocktaking.core'));
        $this->assertFalse($this->entitlements->isGranted($tenant, 'offline.pos'));
    }

    public function test_stocktaking_only_tenant_does_not_receive_pos(): void
    {
        $tenant = Tenant::create(['name' => 'Stocktake Only', 'status' => 'active']);
        $this->entitlements->grant($tenant, 'stocktaking.core');

        $this->assertTrue($this->entitlements->isGranted($tenant, 'stocktaking.core'));
        $this->assertFalse($this->entitlements->isGranted($tenant, 'pos.sales'));
    }

    public function test_core_bundle_grants_pos_only_when_pos_is_chosen(): void
    {
        $stocktakingTenant = Tenant::create([
            'name' => 'Stocktake Workspace',
            'status' => 'active',
            'operating_mode' => 'manual',
            'requested_modules' => ['stocktaking'],
        ]);
        $this->entitlements->grantCoreBundle($stocktakingTenant);

        $this->assertTrue($this->entitlements->isGranted($stocktakingTenant, 'stocktaking.core'));
        $this->assertFalse($this->entitlements->isGranted($stocktakingTenant, 'pos.sales'));

        $posTenant = Tenant::create([
            'name' => 'POS Workspace',
            'status' => 'active',
            'operating_mode' => 'brathamatu_pos',
            'requested_modules' => ['pos', 'stocktaking'],
        ]);
        $this->entitlements->grantCoreBundle($posTenant);

        $this->assertTrue($this->entitlements->isGranted($posTenant, 'pos.sales'));
        $this->assertTrue($this->entitlements->isGranted($posTenant, 'stocktaking.core'));
    }

    public function test_pos_module_request_alone_grants_pos_entitlement(): void
    {
        $tenant = Tenant::create([
            'name' => 'Requested POS',
            'status' => 'active',
            'operating_mode' => 'external',
            'requested_modules' => ['pos'],
        ]);
        $this->entitlements->grantCoreBundle($tenant);

        $this->assertTrue($this->entitlements->isGranted($tenant, 'pos.sales'));
    }

    public function test_sync_pos_sales_entitlement_fills_gap_but_respects_suspension(): void
    {
        $tenant = Tenant::create([
            'name' => 'Upgrade Candidate',
            'status' => 'active',
            'operating_mode' => 'brathamatu_pos',
            'requested_modules' => ['stocktaking'],
        ]);

        $this->entitlements->syncPosSalesEntitlement($tenant);
        $this->assertTrue($this->entitlements->isGranted($tenant, 'pos.sales'));

        $posCapability = BusinessCapability::query()->where('slug', 'pos.sales')->firstOrFail();
        TenantEntitlement::query()
            ->where('tenant_id', $tenant->id)
            ->where('capability_entitlement_id', $posCapability->entitlement->id)
            ->update(['status' => 'suspended']);

        $this->entitlements->syncPosSalesEntitlement($tenant);
        $this->assertFalse($this->entitlements->isGranted($tenant, 'pos.sales'));
    }

    public function test_sync_pos_sales_entitlement_ignores_non_pos_tenants(): void
    {
        $tenant = Tenant::create([
            'name' => 'Manual Only',
            'status' => 'active',
            'operating_mode' => 'manual',
            'requested_modules' => ['stocktaking'],
        ]);

        $this->entitlements->syncPosSalesEntitlement($tenant);

        $this->assertFalse($this->entitlements->isGranted($tenant, 'pos.sales'));
    }
}
