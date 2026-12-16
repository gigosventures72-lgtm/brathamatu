<?php

namespace Tests\Feature;

use App\Models\Payment;
use App\Models\Role;
use App\Models\StocktakeDeposit;
use App\Models\StocktakeJob;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TenancyTest extends TestCase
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

    public function test_login_returns_roles_permissions_and_tenants(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $user = $this->memberOf($tenant);

        $response = $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'password',
        ]);

        $response->assertOk()
            ->assertJsonPath('data.user.roles.0.slug', 'business-owner')
            ->assertJsonPath('data.user.tenants.0.id', $tenant->uuid)
            ->assertJsonPath('data.user.current_tenant.id', $tenant->uuid);

        $this->assertContains('catalogue.view', $response->json('data.user.permissions'));
        $this->assertDatabaseHas('audit_logs', ['action' => 'auth.login']);
    }

    public function test_tenant_onboarding_creates_membership_and_owner_role(): void
    {
        $user = User::factory()->create();
        $token = $user->createToken('test')->plainTextToken;

        $response = $this->withToken($token)->postJson('/api/v1/tenants', [
            'name' => 'Nia Provisions',
            'industry' => 'Retail',
            'operating_mode' => 'manual',
        ]);

        $response->assertCreated()
            ->assertJsonPath('data.name', 'Nia Provisions')
            ->assertJsonPath('data.status', 'active');

        $tenant = Tenant::where('name', 'Nia Provisions')->firstOrFail();
        $this->assertTrue($user->fresh()->isMemberOf($tenant));
        $this->assertDatabaseHas('user_roles', [
            'user_id' => $user->id,
            'tenant_id' => $tenant->id,
        ]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'tenant.created']);
    }

    public function test_tenant_cannot_view_another_tenants_record(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $user = $this->memberOf($tenantA);

        $this->withToken($user->createToken('test')->plainTextToken)
            ->getJson('/api/v1/tenants/'.$tenantB->uuid)
            ->assertStatus(403)
            ->assertJsonPath('error.code', 'FORBIDDEN');
    }

    public function test_spoofed_tenant_header_is_rejected(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $user = $this->memberOf($tenantA);
        $token = $user->createToken('test')->plainTextToken;

        $me = $this->withToken($token)->withHeader('X-Tenant-Id', $tenantB->uuid)
            ->getJson('/api/v1/me')
            ->assertOk();

        // A spoofed header never selects another tenant; the user's own tenant is used.
        $this->assertSame($tenantA->uuid, $me->json('data.current_tenant.id'));

        $this->app->make('auth')->forgetGuards();

        $this->withToken($token)->withHeader('X-Tenant-Id', $tenantB->uuid)
            ->getJson('/api/v1/tenants/'.$tenantB->uuid)
            ->assertStatus(403);
    }

    public function test_platform_admin_can_list_all_tenants_and_see_overview(): void
    {
        Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        Tenant::create(['name' => 'Tenant B', 'status' => 'active']);

        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->getJson('/api/v1/platform/tenants')
            ->assertOk()
            ->assertJsonCount(2, 'data');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->getJson('/api/v1/platform/overview')
            ->assertOk()
            ->assertJsonPath('data.tenants.total', 2);
    }

    public function test_tenant_user_cannot_access_platform_endpoints(): void
    {
        $tenant = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $user = $this->memberOf($tenant);

        $this->withToken($user->createToken('test')->plainTextToken)
            ->getJson('/api/v1/platform/tenants')
            ->assertStatus(403);

        $this->withToken($user->createToken('test')->plainTextToken)
            ->getJson('/api/v1/platform/audit-logs')
            ->assertStatus(403);
    }

    public function test_platform_tenants_expose_billing_account_state(): void
    {
        $owing = Tenant::create(['name' => 'Owing Biz', 'status' => 'active']);
        $settled = Tenant::create(['name' => 'Settled Biz', 'status' => 'active']);
        $quiet = Tenant::create(['name' => 'Quiet Biz', 'status' => 'active']);

        $owingJob = StocktakeJob::create([
            'tenant_id' => $owing->id,
            'reference' => 'STJ-OWE-1',
            'title' => 'Owing count',
            'status' => 'awaiting_deposit',
            'priority' => 'normal',
            'count_method' => 'quantity',
            'required_team_size' => 1,
            'product_scope' => 'all',
            'scope' => ['label' => 'Store'],
        ]);
        StocktakeDeposit::create([
            'tenant_id' => $owing->id,
            'job_id' => $owingJob->id,
            'status' => 'pending',
            'amount' => 5000,
            'paid_amount' => 0,
        ]);

        $settledJob = StocktakeJob::create([
            'tenant_id' => $settled->id,
            'reference' => 'STJ-SET-1',
            'title' => 'Settled count',
            'status' => 'scheduled',
            'priority' => 'normal',
            'count_method' => 'quantity',
            'required_team_size' => 1,
            'product_scope' => 'all',
            'scope' => ['label' => 'Store'],
        ]);
        Payment::create([
            'tenant_id' => $settled->id,
            'job_id' => $settledJob->id,
            'purpose' => 'balance',
            'method' => 'manual',
            'provider' => 'manual',
            'internal_reference' => 'PAY-SET-1',
            'amount' => 20000,
            'status' => 'succeeded',
        ]);

        $admin = User::factory()->create();
        $admin->assignRole('super-admin');
        $token = $admin->createToken('test')->plainTextToken;

        $rows = collect($this->withToken($token)
            ->getJson('/api/v1/platform/tenants')
            ->assertOk()
            ->json('data'))->keyBy('name');

        $this->assertSame('owing', $rows['Owing Biz']['billing']['account_state']);
        $this->assertEquals(5000, $rows['Owing Biz']['billing']['outstanding']);
        $this->assertSame('settled', $rows['Settled Biz']['billing']['account_state']);
        $this->assertEquals(20000, $rows['Settled Biz']['billing']['collected']);
        $this->assertSame('none', $rows['Quiet Biz']['billing']['account_state']);

        $this->withToken($token)
            ->getJson('/api/v1/tenants/'.$owing->uuid)
            ->assertOk()
            ->assertJsonPath('data.billing.account_state', 'owing')
            ->assertJsonPath('data.billing.outstanding', 5000);
    }

    public function test_tenant_update_requires_tenant_update_permission(): void
    {
        $tenant = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $owner = $this->memberOf($tenant, 'business-owner');
        $inventory = $this->memberOf($tenant, 'inventory-manager');

        $this->withToken($inventory->createToken('test')->plainTextToken)
            ->patchJson('/api/v1/tenants/'.$tenant->uuid, ['name' => 'Renamed'])
            ->assertStatus(403);

        $this->app->make('auth')->forgetGuards();

        $this->withToken($owner->createToken('test')->plainTextToken)
            ->patchJson('/api/v1/tenants/'.$tenant->uuid, ['name' => 'Renamed'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Renamed');

        $this->assertDatabaseHas('audit_logs', ['action' => 'tenant.updated']);
    }

    public function test_tenant_operating_modes_can_only_move_up_the_upgrade_path(): void
    {
        $tenant = Tenant::create([
            'name' => 'Mode Upgrade Test',
            'status' => 'active',
            'operating_mode' => 'manual',
        ]);
        $owner = $this->memberOf($tenant);
        $token = $owner->createToken('test')->plainTextToken;
        $url = '/api/v1/tenants/'.$tenant->uuid;

        $this->withToken($token)->patchJson($url, ['operating_mode' => 'external'])
            ->assertOk()
            ->assertJsonPath('data.operating_mode', 'external');

        $this->app->make('auth')->forgetGuards();
        $this->withToken($token)->patchJson($url, ['operating_mode' => 'manual'])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.operating_mode.0', fn ($message) => str_contains($message, 'cannot be switched to a lower mode'));
        $this->assertSame('external', $tenant->fresh()->operating_mode);

        $this->app->make('auth')->forgetGuards();
        $this->withToken($token)->patchJson($url, ['operating_mode' => 'brathamatu_pos'])
            ->assertOk()
            ->assertJsonPath('data.operating_mode', 'brathamatu_pos');

        $this->app->make('auth')->forgetGuards();
        $this->withToken($token)->patchJson($url, ['operating_mode' => 'external'])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.operating_mode.0', fn ($message) => str_contains($message, 'cannot be switched to a lower mode'));
        $this->assertSame('brathamatu_pos', $tenant->fresh()->operating_mode);

        $this->app->make('auth')->forgetGuards();
        $this->withToken($token)->patchJson($url, ['operating_mode' => 'brathamatu_pos'])
            ->assertOk();
    }

    public function test_manual_mode_can_upgrade_directly_to_brathamatu_pos(): void
    {
        $tenant = Tenant::create([
            'name' => 'Direct POS Upgrade Test',
            'status' => 'active',
            'operating_mode' => 'manual',
        ]);
        $owner = $this->memberOf($tenant);

        $this->withToken($owner->createToken('test')->plainTextToken)
            ->patchJson('/api/v1/tenants/'.$tenant->uuid, ['operating_mode' => 'brathamatu_pos'])
            ->assertOk()
            ->assertJsonPath('data.operating_mode', 'brathamatu_pos');
    }

    public function test_tenant_role_catalog_includes_permission_checklists_and_only_tenant_roles(): void
    {
        $tenant = Tenant::create(['name' => 'Role Catalog Test', 'status' => 'active']);
        $admin = $this->memberOf($tenant, 'business-admin');

        $response = $this->withToken($admin->createToken('test')->plainTextToken)
            ->getJson('/api/v1/tenants/'.$tenant->uuid.'/roles')
            ->assertOk();

        $roles = collect($response->json('data'))->keyBy('slug');
        $this->assertArrayNotHasKey('business-owner', $roles->all());
        $this->assertArrayNotHasKey('super-admin', $roles->all());
        $this->assertSame(
            'Manage business settings, staff, branches, catalogue, inventory, requests and reporting.',
            $roles['business-admin']['description'],
        );
        $this->assertContains('tenant.users.manage', $roles['business-admin']['permissions']);
        $this->assertContains('pos.sales.create', $roles['pos-cashier']['permissions']);
        $this->assertNotContains('tenant.users.manage', $roles['pos-cashier']['permissions']);
    }

    public function test_only_business_owner_can_grant_business_owner_role(): void
    {
        $tenant = Tenant::create(['name' => 'Role Assignment Test', 'status' => 'active']);
        $this->memberOf($tenant, 'business-owner');
        $admin = $this->memberOf($tenant, 'business-admin');
        $staff = $this->memberOf($tenant, 'tenant-read-only');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->patchJson('/api/v1/tenants/'.$tenant->uuid.'/members/'.$staff->uuid, [
                'roles' => ['business-owner'],
            ])
            ->assertForbidden();

        $this->assertDatabaseHas('user_roles', [
            'user_id' => $staff->id,
            'tenant_id' => $tenant->id,
            'role_id' => Role::where('slug', 'tenant-read-only')->value('id'),
        ]);
        $this->assertDatabaseMissing('user_roles', [
            'user_id' => $staff->id,
            'tenant_id' => $tenant->id,
            'role_id' => Role::where('slug', 'business-owner')->value('id'),
        ]);
    }

    public function test_dashboard_is_tenant_aware(): void
    {
        $tenant = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $user = $this->memberOf($tenant);

        $this->withToken($user->createToken('test')->plainTextToken)
            ->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.workspace', 'tenant')
            ->assertJsonPath('data.tenant.id', $tenant->uuid)
            ->assertJsonPath('data.stats.tenant_members', 1);

        $this->assertIsString($tenant->uuid);
        $this->assertSame(0, $tenant->fresh()->branches()->count());
        $this->assertArrayHasKey('catalogue_ready', $this->withToken($user->createToken('test')->plainTextToken)->getJson('/api/v1/dashboard')->json('data.onboarding'));
    }

    public function test_dashboard_hides_team_counts_from_staff_without_team_permission(): void
    {
        $tenant = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $this->memberOf($tenant);
        $staff = $this->memberOf($tenant, 'branch-manager');

        $this->withToken($staff->createToken('test')->plainTextToken)
            ->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.stats.tenant_members', 0)
            ->assertJsonPath('data.stats.pending_invitations', 0);
    }

    public function test_dashboard_platform_and_workforce_workspaces_are_permission_scoped(): void
    {
        $platform = User::factory()->create();
        $platform->assignRole('super-admin');
        $this->app->make('auth')->forgetGuards();
        $this->withToken($platform->createToken('test')->plainTextToken)
            ->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.workspace', 'platform')
            ->assertJsonStructure(['data' => ['platform_roles', 'stats']]);

        $worker = User::factory()->create();
        $worker->assignRole('verified-stock-taker');
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();
        $this->withToken($worker->createToken('test')->plainTextToken)
            ->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.workspace', 'workforce')
            ->assertJsonStructure(['data' => ['worker_roles', 'stats']]);
    }

    public function test_audit_log_failure_is_recorded_for_bad_login(): void
    {
        $this->postJson('/api/v1/auth/login', [
            'email' => 'nobody@example.com',
            'password' => 'wrong',
        ])->assertStatus(422);

        $this->assertDatabaseHas('audit_logs', ['action' => 'auth.login_failed']);
    }
}
