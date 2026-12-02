<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\BusinessCapability;
use App\Models\CapabilityEntitlement;
use App\Models\ConfigurationPack;
use App\Models\ConfigurationPackVersion;
use App\Models\FeatureFlag;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantEntitlement;
use App\Models\User;
use App\Services\Capabilities\CapabilityRegistryService;
use App\Services\Capabilities\EntitlementService;
use App\Services\Configuration\ConfigurationPackService;
use App\Services\Configuration\ConfigurationService;
use Database\Seeders\CapabilityConfigurationSeeder;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class CapabilityConfigurationControlPlaneTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed([RbacSeeder::class, CapabilityConfigurationSeeder::class]);
    }

    public function test_capability_configuration_migration_is_safe_to_retry_after_tables_exist(): void
    {
        $migration = require database_path('migrations/2026_11_22_000000_create_capability_configuration_control_plane.php');
        $migration->up();

        $this->assertTrue(Schema::hasForeignKey(
            'configuration_pack_capabilities',
            ['configuration_pack_version_id'],
        ));
        $this->assertTrue(Schema::hasForeignKey(
            'configuration_pack_capabilities',
            ['business_capability_id'],
        ));
        $this->assertTrue(Schema::hasForeignKey('configuration_change_logs', ['feature_flag_id']));
    }

    public function test_sensitive_configuration_requires_independent_approval_and_rollback_creates_a_new_version(): void
    {
        $tenant = Tenant::create(['name' => 'Configuration Tenant', 'status' => 'active']);
        $requester = User::factory()->create();
        $reviewer = User::factory()->create();
        $configuration = app(ConfigurationService::class);

        $sensitive = $configuration->propose(
            $tenant,
            'tenant',
            $tenant->uuid,
            ['tax.rate' => 12.5],
            'Set the tenant tax rate.',
            $requester->id,
        );

        $this->assertSame('pending', $sensitive->status);
        $this->assertSame([], $configuration->snapshot('tenant:' . $tenant->uuid));
        try {
            $configuration->approve($sensitive, $requester->id);
            $this->fail('A requester must not approve their own sensitive configuration change.');
        } catch (ValidationException) {
            $this->assertSame('pending', $sensitive->fresh()->status);
        }

        $approved = $configuration->approve($sensitive, $reviewer->id);
        $this->assertSame('approved', $approved->status);
        $this->assertSame(12.5, $configuration->snapshot('tenant:' . $tenant->uuid)['tax.rate']);

        $firstVersion = $approved->appliedVersion;
        $nextSensitive = $configuration->propose(
            $tenant,
            'tenant',
            $tenant->uuid,
            ['tax.rate' => 15.0],
            'Update the approved tax rate.',
            $requester->id,
        );
        $this->assertSame('pending', $nextSensitive->status);
        $nextSensitive = $configuration->approve($nextSensitive, $reviewer->id);
        $this->assertEquals(15.0, $configuration->snapshot('tenant:' . $tenant->uuid)['tax.rate']);
        $configuration->propose(
            $tenant,
            'tenant',
            $tenant->uuid,
            ['pos.catalogue.sort_mode' => 'price_asc'],
            'Set the preferred catalogue ordering.',
            $requester->id,
        );
        $configuration->propose(
            $tenant,
            'tenant',
            $tenant->uuid,
            ['pos.catalogue.sort_mode' => 'popular'],
            'Update the preferred catalogue ordering.',
            $requester->id,
        );

        $rollback = $configuration->rollback($firstVersion, $requester->id, 'Restore the earlier approved version.');
        $this->assertSame('pending', $rollback->status);
        $this->assertSame('popular', $configuration->snapshot('tenant:' . $tenant->uuid)['pos.catalogue.sort_mode']);
        $rolledBack = $configuration->approve($rollback, $reviewer->id);
        $this->assertSame('approved', $rolledBack->status);
        $this->assertSame(12.5, $configuration->snapshot('tenant:' . $tenant->uuid)['tax.rate']);
        $this->assertCount(5, \App\Models\ConfigurationVersion::query()->where('scope_key', 'tenant:' . $tenant->uuid)->get());
        $this->assertSame($firstVersion->id, $rolledBack->appliedVersion->rollback_of_version_id);
    }

    public function test_configuration_resolution_uses_scope_precedence_and_rejects_foreign_tenant_scopes(): void
    {
        $tenant = Tenant::create(['name' => 'Primary Tenant', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Tenant', 'status' => 'active']);
        $activity = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $otherActivity = TenantActivity::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'Foreign activity',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main branch',
        ]);
        DB::table('branch_activities')->insert([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'tenant_activity_id' => $activity->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $actor = User::factory()->create();
        $configuration = app(ConfigurationService::class);

        $configuration->propose(
            $tenant,
            'tenant',
            $tenant->uuid,
            ['pos.catalogue.sort_mode' => 'name_asc'],
            'Set tenant default.',
            $actor->id,
        );
        $configuration->propose(
            $tenant,
            'activity',
            $activity->uuid,
            ['pos.catalogue.sort_mode' => 'popular'],
            'Override for retail activity.',
            $actor->id,
        );
        $configuration->propose(
            $tenant,
            'branch',
            $branch->uuid,
            ['pos.catalogue.sort_mode' => 'price_asc'],
            'Override for main branch.',
            $actor->id,
        );

        $resolved = $configuration->resolve($tenant, [
            'activity' => $activity->uuid,
            'branch' => $branch->uuid,
        ]);
        $this->assertSame('price_asc', $resolved['effective']['pos.catalogue.sort_mode']);
        $this->assertSame('branch', $resolved['sources']['pos.catalogue.sort_mode']);

        try {
            $configuration->propose(
                $tenant,
                'activity',
                $otherActivity->uuid,
                ['pos.catalogue.sort_mode' => 'popular'],
                'Attempt cross-tenant activity configuration.',
                $actor->id,
            );
            $this->fail('Foreign activity scopes must be rejected.');
        } catch (ValidationException) {
            $this->assertDatabaseMissing('tenant_configurations', [
                'scope_key' => 'activity:' . $otherActivity->uuid,
            ]);
        }
    }

    public function test_capability_entitlement_is_separate_from_permissions_and_dependency_cycles_are_rejected(): void
    {
        $tenant = Tenant::create(['name' => 'Entitlement Tenant', 'status' => 'active']);
        $owner = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $owner->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $owner->assignRole('business-owner', $tenant->id);
        $base = $this->makeCapability('test.base');
        $dependent = $this->makeCapability('test.dependent');
        $registry = app(CapabilityRegistryService::class);
        $registry->syncRelations($dependent, [
            ['slug' => 'test.base', 'relationship' => 'requires'],
        ]);

        try {
            $registry->syncRelations($base, [
                ['slug' => 'test.dependent', 'relationship' => 'requires'],
            ]);
            $this->fail('Required capability cycles must be rejected.');
        } catch (ValidationException) {
            $this->assertDatabaseMissing('capability_relations', [
                'capability_id' => $base->id,
                'related_capability_id' => $dependent->id,
                'relationship' => 'requires',
            ]);
        }

        Route::middleware(['api', 'auth:sanctum', 'permission:pos.sales.create', 'entitlement:pos.sales'])
            ->get('/api/v1/testing/entitlement-gate', fn () => response()->json(['allowed' => true]));
        $this->withToken($owner->createToken('test')->plainTextToken)
            ->withHeader('X-Tenant-Id', $tenant->uuid)
            ->getJson('/api/v1/testing/entitlement-gate')
            ->assertForbidden();

        $pos = BusinessCapability::query()->where('slug', 'pos.sales')->firstOrFail();
        $this->grant($tenant, $pos);
        $this->getJson('/api/v1/testing/entitlement-gate')->assertOk()->assertJsonPath('allowed', true);
        $this->assertTrue($owner->hasPermission('pos.sales.create', $tenant->id));
        $this->assertFalse($owner->hasPermission('configuration.manage', $tenant->id));
    }

    public function test_pack_versions_validate_dependencies_and_sensitive_flags_use_maker_checker(): void
    {
        $tenant = Tenant::create(['name' => 'Pack Tenant', 'status' => 'active']);
        $activity = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail activity',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $requester = User::factory()->create();
        $reviewer = User::factory()->create();
        $base = $this->makeCapability('pack.base');
        $addon = $this->makeCapability('pack.addon');
        app(CapabilityRegistryService::class)->syncRelations($addon, [
            ['slug' => 'pack.base', 'relationship' => 'requires'],
        ]);

        $pack = ConfigurationPack::query()->create([
            'slug' => 'test-pack',
            'name' => 'Test pack',
            'status' => 'active',
        ]);
        $version = $pack->versions()->create([
            'version' => 1,
            'status' => 'draft',
            'configuration' => ['pos.catalogue.sort_mode' => 'popular'],
        ]);
        $version->capabilities()->sync([$addon->id => ['is_required' => true]]);

        try {
            app(CapabilityRegistryService::class)->assertPackCompatible($version);
            $this->fail('Pack publication must require declared capability dependencies.');
        } catch (ValidationException) {
            $this->assertSame('draft', $version->fresh()->status);
        }

        $version->capabilities()->sync([
            $base->id => ['is_required' => true],
            $addon->id => ['is_required' => true],
        ]);
        $version->unsetRelation('capabilities');
        app(CapabilityRegistryService::class)->assertPackCompatible($version);
        $version->update(['status' => 'published', 'published_at' => now()]);

        try {
            app(ConfigurationPackService::class)->proposeAssignment(
                $tenant,
                $activity,
                $version,
                100,
                'Assign without required entitlements.',
                $requester->id,
            );
            $this->fail('Pack installation must enforce required capability entitlements.');
        } catch (ValidationException) {
            $this->assertDatabaseMissing('tenant_configuration_pack_assignments', [
                'tenant_activity_id' => $activity->id,
                'configuration_pack_id' => $pack->id,
            ]);
        }

        $this->grant($tenant, $base);
        $this->grant($tenant, $addon);
        $assignment = app(ConfigurationPackService::class)->proposeAssignment(
            $tenant,
            $activity,
            $version,
            100,
            'Assign the entitled pack.',
            $requester->id,
        );
        $this->assertSame('applied', $assignment->status);
        $this->assertDatabaseHas('tenant_configuration_pack_assignments', [
            'tenant_activity_id' => $activity->id,
            'configuration_pack_version_id' => $version->id,
            'status' => 'active',
        ]);

        $flag = FeatureFlag::query()->create([
            'key' => 'regulated.workflow',
            'name' => 'Regulated workflow',
            'risk_level' => 'high',
            'enabled' => false,
            'rollout_percent' => 0,
            'is_active' => true,
        ]);
        $flagService = app(\App\Services\Configuration\FeatureFlagService::class);
        $change = $flagService->proposeGlobalChange(
            $flag,
            ['enabled' => true, 'rollout_percent' => 100],
            'Stage the regulated workflow.',
            $requester->id,
        );
        $this->assertSame('pending', $change->status);
        $this->assertFalse($flagService->isEnabled($flag->key));
        app(ConfigurationService::class)->approve($change, $reviewer->id);
        $this->assertTrue($flagService->isEnabled($flag->key));
    }

    private function makeCapability(string $slug): BusinessCapability
    {
        $capability = BusinessCapability::query()->create([
            'slug' => $slug,
            'name' => $slug,
            'status' => 'active',
            'risk_level' => 'low',
        ]);
        CapabilityEntitlement::query()->create([
            'business_capability_id' => $capability->id,
            'key' => $slug,
            'value_type' => 'boolean',
        ]);

        return $capability;
    }

    private function grant(Tenant $tenant, BusinessCapability $capability): void
    {
        TenantEntitlement::query()->create([
            'tenant_id' => $tenant->id,
            'capability_entitlement_id' => $capability->entitlement->id,
            'status' => 'active',
            'value' => true,
        ]);
    }
}
