<?php

namespace Tests\Feature;

use App\Mail\UserInvitationMail;
use App\Models\Branch;
use App\Models\Department;
use App\Models\InventoryBalance;
use App\Models\Invitation;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\UnitOfMeasure;
use App\Models\User;
use App\Models\UserBranchScope;
use App\Models\Warehouse;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class OrganisationStructureTest extends TestCase
{
    use RefreshDatabase;

    /** @var array<int, string> */
    private array $tokens = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_invitation_scopes_are_stored_previewed_and_applied_on_acceptance(): void
    {
        Mail::fake();
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $firstBranch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands']);
        $secondBranch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'CBD']);
        $activity = TenantActivity::create(['tenant_id' => $tenant->id, 'name' => 'Retail']);
        $department = Department::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $firstBranch->id,
            'name' => 'Fresh Produce',
        ]);

        $created = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/invitations", [
            'email' => 'scoped.member@example.test',
            'role' => 'tenant-read-only',
            'branch_ids' => [$firstBranch->uuid, $secondBranch->uuid],
            'activity_ids' => [$activity->uuid],
            'department_ids' => [$department->uuid],
        ])->assertCreated()
            ->assertJsonCount(2, 'data.branch_ids')
            ->assertJsonPath('data.activity_ids.0', $activity->uuid)
            ->assertJsonPath('data.departments.0.id', $department->uuid)
            ->assertJsonPath('data.branch_id', null)
            ->json('data');

        $invitation = Invitation::where('uuid', $created['id'])->firstOrFail();
        $this->assertNull($invitation->branch_id);
        $this->assertDatabaseHas('invitation_branch_scopes', ['invitation_id' => $invitation->id, 'branch_id' => $firstBranch->id]);
        $this->assertDatabaseHas('invitation_activity_scopes', ['invitation_id' => $invitation->id, 'tenant_activity_id' => $activity->id]);
        $this->assertDatabaseHas('invitation_department_scopes', ['invitation_id' => $invitation->id, 'department_id' => $department->id]);

        $token = $this->queuedInvitationToken('scoped.member@example.test');
        $this->getJson("/api/v1/public/invitations/{$token}")
            ->assertOk()
            ->assertJsonCount(2, 'data.branches')
            ->assertJsonPath('data.activities.0', 'Retail')
            ->assertJsonPath('data.departments.0', 'Fresh Produce');

        $invitee = User::factory()->create(['email' => 'scoped.member@example.test']);
        $this->app->make('auth')->forgetGuards();
        $this->withToken($invitee->createToken('test')->plainTextToken)
            ->postJson("/api/v1/invitations/{$token}/accept")
            ->assertOk();

        $this->assertDatabaseCount('user_branch_scopes', 2);
        $this->assertDatabaseHas('user_branch_scopes', ['user_id' => $invitee->id, 'branch_id' => $secondBranch->id]);
        $this->assertDatabaseHas('user_activity_scopes', ['user_id' => $invitee->id, 'tenant_activity_id' => $activity->id]);
        $this->assertDatabaseHas('user_department_scopes', ['user_id' => $invitee->id, 'department_id' => $department->id]);
        $this->assertSame('accepted', $invitation->fresh()->status);
    }

    public function test_invitation_permission_grants_are_stored_and_applied_on_acceptance(): void
    {
        Mail::fake();
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/invitations", [
            'email' => 'discount.cashier@example.test',
            'role' => 'pos-cashier',
            'permissions' => ['pos.discount.create'],
        ])->assertCreated()
            ->assertJsonPath('data.permissions.0', 'pos.discount.create');

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/invitations", [
            'email' => 'over.privileged@example.test',
            'role' => 'pos-cashier',
            'permissions' => ['pos.manage'],
        ])->assertUnprocessable();

        $token = $this->queuedInvitationToken('discount.cashier@example.test');
        $invitee = User::factory()->create(['email' => 'discount.cashier@example.test']);
        $this->app->make('auth')->forgetGuards();
        $this->withToken($invitee->createToken('test')->plainTextToken)
            ->postJson("/api/v1/invitations/{$token}/accept")
            ->assertOk();

        $this->assertTrue($invitee->fresh()->hasPermission('pos.discount.create', $tenant->id));
        $this->assertFalse($invitee->fresh()->hasPermission('pos.manage', $tenant->id));
    }

    public function test_member_activity_and_department_scopes_are_replaced_and_tenant_scoped(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $member = $this->memberOf($tenant, 'tenant-read-only');
        $activity = TenantActivity::create(['tenant_id' => $tenant->id, 'name' => 'Retail']);
        $department = Department::create(['tenant_id' => $tenant->id, 'name' => 'Warehouse']);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$member->uuid}", [
            'activity_ids' => [$activity->uuid],
            'department_ids' => [$department->uuid],
        ])->assertOk()
            ->assertJsonPath('data.activity_scopes.0.id', $activity->uuid)
            ->assertJsonPath('data.department_scopes.0.id', $department->uuid);

        $this->assertDatabaseHas('user_activity_scopes', ['user_id' => $member->id, 'tenant_activity_id' => $activity->id]);
        $this->assertDatabaseHas('user_department_scopes', ['user_id' => $member->id, 'department_id' => $department->id]);

        $otherTenant = Tenant::create(['name' => 'Other business', 'status' => 'active']);
        $otherActivity = TenantActivity::create(['tenant_id' => $otherTenant->id, 'name' => 'Services']);
        $otherDepartment = Department::create(['tenant_id' => $otherTenant->id, 'name' => 'Support']);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$member->uuid}", [
            'activity_ids' => [$otherActivity->uuid],
        ])->assertStatus(422);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$member->uuid}", [
            'department_ids' => [$otherDepartment->uuid],
        ])->assertStatus(422);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$member->uuid}", [
            'activity_ids' => [],
            'department_ids' => [],
        ])->assertOk()
            ->assertJsonCount(0, 'data.activity_scopes')
            ->assertJsonCount(0, 'data.department_scopes');

        $this->assertDatabaseCount('user_activity_scopes', 0);
        $this->assertDatabaseCount('user_department_scopes', 0);
    }

    public function test_department_scopes_limit_visible_and_editable_departments(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $manager = $this->memberOf($tenant, 'branch-manager');
        $first = Department::create(['tenant_id' => $tenant->id, 'name' => 'Fresh Produce']);
        $second = Department::create(['tenant_id' => $tenant->id, 'name' => 'Butchery']);
        $manager->departmentScopes()->create([
            'tenant_id' => $tenant->id,
            'department_id' => $first->id,
        ]);

        $visible = $this->as($manager, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/departments")
            ->assertOk()
            ->json('data');

        $this->assertSame(['Fresh Produce'], array_column($visible, 'name'));

        $this->as($manager, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/departments/{$second->uuid}", ['name' => 'Renamed'])
            ->assertForbidden();

        $this->as($manager, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/departments/{$first->uuid}", ['name' => 'Produce'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Produce');

        $this->assertSame('Butchery', $second->fresh()->name);
    }

    public function test_deactivation_is_blocked_while_operational_dependencies_exist(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $branch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands']);
        $warehouse = Warehouse::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Central']);
        $location = StockLocation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'warehouse_id' => $warehouse->id,
            'name' => 'Main floor',
        ]);
        $department = Department::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Sales']);

        PosTerminal::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Till 1']);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/branches/{$branch->uuid}")
            ->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['branch']]]);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/branches/{$branch->uuid}", ['status' => 'inactive'])
            ->assertUnprocessable();

        PosTerminal::where('tenant_id', $tenant->id)->update(['status' => 'inactive']);

        $this->stockAt($tenant, $branch, $location);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/branches/{$branch->uuid}")
            ->assertUnprocessable();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/stock-locations/{$location->uuid}")
            ->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['stock_location']]]);

        StockLocation::whereKey($location->id)->update(['status' => 'active']);
        Warehouse::whereKey($warehouse->id)->update(['status' => 'active']);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/warehouses/{$warehouse->uuid}")
            ->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['warehouse']]]);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$owner->uuid}", [
            'department_ids' => [$department->uuid],
        ])->assertOk();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/departments/{$department->uuid}")
            ->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['department']]]);
    }

    public function test_structure_without_operational_dependencies_can_be_deactivated(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $branch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands']);
        $location = StockLocation::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Main floor']);
        $warehouse = Warehouse::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Central']);
        $department = Department::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'name' => 'Sales']);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/stock-locations/{$location->uuid}")
            ->assertOk();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/warehouses/{$warehouse->uuid}")
            ->assertOk();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/departments/{$department->uuid}")
            ->assertOk();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/branches/{$branch->uuid}")
            ->assertOk();

        $this->assertSame('inactive', $branch->fresh()->status);
        $this->assertSame('inactive', $location->fresh()->status);
        $this->assertSame('inactive', $warehouse->fresh()->status);
        $this->assertSame('inactive', $department->fresh()->status);
    }

    public function test_tenant_registration_details_can_be_updated(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}", [
            'registration_number' => 'PVT-2024-00123',
            'tax_pin' => 'P051234567X',
        ])->assertOk()
            ->assertJsonPath('data.registration_number', 'PVT-2024-00123')
            ->assertJsonPath('data.tax_pin', 'P051234567X');

        $this->assertDatabaseHas('tenants', [
            'id' => $tenant->id,
            'registration_number' => 'PVT-2024-00123',
            'tax_pin' => 'P051234567X',
        ]);
    }

    public function test_member_can_switch_active_branch_and_clear_back_to_all_branches(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands']);
        $cbd = Branch::create(['tenant_id' => $tenant->id, 'name' => 'CBD']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $cbd->uuid,
            ])
            ->assertOk()
            ->assertJsonPath('data.active_branch.id', $cbd->uuid)
            ->assertJsonPath('data.active_branch.name', 'CBD');

        $this->assertDatabaseHas('tenant_memberships', [
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'active_branch_id' => $cbd->id,
        ]);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => null,
            ])
            ->assertOk()
            ->assertJsonPath('data.active_branch', null);

        $this->assertDatabaseHas('tenant_memberships', [
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'active_branch_id' => null,
        ]);
    }

    public function test_branch_switch_rejects_unavailable_and_out_of_scope_branches(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $member = $this->memberOf($tenant, 'tenant-read-only');
        $allowed = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands']);
        $restricted = Branch::create(['tenant_id' => $tenant->id, 'name' => 'CBD']);
        $inactive = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Closed', 'status' => 'inactive']);
        $otherTenant = Tenant::create(['name' => 'Other Co', 'status' => 'active']);
        $foreign = Branch::create(['tenant_id' => $otherTenant->id, 'name' => 'Elsewhere']);

        UserBranchScope::create([
            'tenant_id' => $tenant->id,
            'user_id' => $member->id,
            'branch_id' => $allowed->id,
        ]);

        // Branch-scoped member cannot select a branch outside their scope.
        $this->as($member, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $restricted->uuid,
            ])
            ->assertForbidden();

        // Inactive and foreign branches are unavailable to everyone.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $inactive->uuid,
            ])
            ->assertStatus(422);
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $foreign->uuid,
            ])
            ->assertStatus(422);

        // Scoped member can still pick an allowed branch.
        $this->as($member, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $allowed->uuid,
            ])
            ->assertOk()
            ->assertJsonPath('data.active_branch.id', $allowed->uuid);
    }

    public function test_invitation_terminal_scopes_are_stored_and_applied_on_acceptance(): void
    {
        Mail::fake();
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $terminalA = PosTerminal::create(['tenant_id' => $tenant->id, 'name' => 'Till A', 'status' => 'active']);
        $terminalB = PosTerminal::create(['tenant_id' => $tenant->id, 'name' => 'Till B', 'status' => 'active']);

        $created = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/invitations", [
            'email' => 'till.cashier@example.test',
            'role' => 'pos-cashier',
            'terminal_ids' => [$terminalA->uuid],
        ])->assertCreated()
            ->assertJsonPath('data.terminal_ids.0', $terminalA->uuid)
            ->assertJsonPath('data.terminals.0.id', $terminalA->uuid)
            ->json('data');

        $invitation = Invitation::where('uuid', $created['id'])->firstOrFail();
        $this->assertDatabaseHas('invitation_terminal_scopes', [
            'invitation_id' => $invitation->id,
            'pos_terminal_id' => $terminalA->id,
        ]);

        // Terminals from another organisation are rejected.
        $otherTenant = Tenant::create(['name' => 'Other business', 'status' => 'active']);
        $foreignTerminal = PosTerminal::create(['tenant_id' => $otherTenant->id, 'name' => 'Foreign till', 'status' => 'active']);
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/invitations", [
            'email' => 'foreign.till@example.test',
            'role' => 'pos-cashier',
            'terminal_ids' => [$foreignTerminal->uuid],
        ])->assertUnprocessable();

        $token = $this->queuedInvitationToken('till.cashier@example.test');
        $invitee = User::factory()->create(['email' => 'till.cashier@example.test']);
        $this->app->make('auth')->forgetGuards();
        $this->withToken($invitee->createToken('test')->plainTextToken)
            ->postJson("/api/v1/invitations/{$token}/accept")
            ->assertOk();

        $this->assertDatabaseHas('user_terminal_scopes', [
            'user_id' => $invitee->id,
            'tenant_id' => $tenant->id,
            'pos_terminal_id' => $terminalA->id,
        ]);
        $this->assertDatabaseMissing('user_terminal_scopes', [
            'user_id' => $invitee->id,
            'pos_terminal_id' => $terminalB->id,
        ]);
        $this->assertSame([$terminalA->id], $invitee->fresh()->terminalScopeIds($tenant->id));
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
        $this->tokens[$user->id] ??= $user->createToken('test')->plainTextToken;

        return $this->withToken($this->tokens[$user->id])->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    private function stockAt(Tenant $tenant, Branch $branch, StockLocation $location): void
    {
        $unit = UnitOfMeasure::create([
            'tenant_id' => $tenant->id,
            'code' => 'PCS',
            'name' => 'Piece',
            'dimension' => 'count',
            'is_base' => true,
        ]);
        $product = Product::create(['tenant_id' => $tenant->id, 'name' => 'Test product']);
        $variant = ProductVariant::create([
            'tenant_id' => $tenant->id,
            'product_id' => $product->id,
            'sku' => 'SKU-001',
            'base_unit_id' => $unit->id,
        ]);

        InventoryBalance::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'stock_location_id' => $location->id,
            'variant_id' => $variant->id,
            'quantity' => 5,
        ]);
    }

    private function queuedInvitationToken(string $recipient): string
    {
        $token = null;

        Mail::assertQueued(UserInvitationMail::class, function (UserInvitationMail $mail) use (&$token, $recipient): bool {
            if ($mail->recipientEmail !== $recipient) {
                return false;
            }

            parse_str((string) parse_url($mail->acceptUrl, PHP_URL_QUERY), $query);
            $token = $query['token'] ?? null;

            return is_string($token) && $token !== '';
        });

        $this->assertNotEmpty($token);

        return $token;
    }
}
