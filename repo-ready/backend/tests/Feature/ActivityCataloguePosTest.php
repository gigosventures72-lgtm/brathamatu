<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\BusinessCapability;
use App\Models\InventoryMovement;
use App\Models\PosSale;
use App\Models\PosSaleItem;
use App\Models\PosSalePayment;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantActivityTerminalAssignment;
use App\Models\TenantEntitlement;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ActivityCataloguePosTest extends TestCase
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

    /**
     * @return array{
     *   tenant: Tenant,
     *   owner: User,
     *   branch: Branch,
     *   terminal: PosTerminal,
     *   retail: TenantActivity,
     *   pharmacy: TenantActivity,
     *   retail_product: array<string, mixed>,
     *   pharmacy_product: array<string, mixed>
     * }
     */
    private function multiActivityTenant(): array
    {
        $tenant = Tenant::create(['name' => 'Mixed Business', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        // Grant POS sales capability for testing
        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $tenant->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Head Office',
            'status' => 'active',
        ]);

        $retail = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
            'source' => 'tenant',
        ]);
        $pharmacy = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Pharmacy',
            'status' => 'active',
            'is_primary' => false,
            'source' => 'tenant',
        ]);

        $retail->branches()->attach($branch->id, ['tenant_id' => $tenant->id]);
        $pharmacy->branches()->attach($branch->id, ['tenant_id' => $tenant->id]);

        $terminalPayload = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Till 1',
                'branch_id' => $branch->uuid,
            ])
            ->assertCreated()
            ->json('data');
        $terminal = PosTerminal::where('uuid', $terminalPayload['id'])->firstOrFail();

        TenantActivityTerminalAssignment::create([
            'tenant_id' => $tenant->id,
            'tenant_activity_id' => $retail->id,
            'pos_terminal_id' => $terminal->id,
            'status' => 'active',
            'assigned_by' => $owner->id,
        ]);

        $retailProduct = $this->createProduct($owner, $tenant, 'Rice 1kg', 'RICE-1KG', 150, $retail);
        $pharmacyProduct = $this->createProduct($owner, $tenant, 'Pain Relief', 'PAIN-01', 90, $pharmacy);

        return [
            'tenant' => $tenant,
            'owner' => $owner,
            'branch' => $branch,
            'terminal' => $terminal,
            'retail' => $retail,
            'pharmacy' => $pharmacy,
            'retail_product' => $retailProduct,
            'pharmacy_product' => $pharmacyProduct,
        ];
    }

    private function createProduct(
        User $owner,
        Tenant $tenant,
        string $name,
        string $sku,
        float $price,
        TenantActivity $activity,
    ): array {
        return $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => $name,
                'sku' => $sku,
                'base_unit' => 'piece',
                'selling_price' => $price,
                'activities' => [
                    ['id' => $activity->uuid, 'is_available' => true],
                ],
            ])
            ->assertCreated()
            ->json('data');
    }

    private function openShift(User $owner, Tenant $tenant, PosTerminal $terminal): array
    {
        return $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal->uuid}/shifts/open", [
                'opening_float' => 1000,
            ])
            ->assertCreated()
            ->json('data');
    }

    public function test_terminal_with_multiple_assignments_requires_an_explicit_activity(): void
    {
        $context = $this->multiActivityTenant();
        $second = TenantActivityTerminalAssignment::create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['pharmacy']->id,
            'pos_terminal_id' => $context['terminal']->id,
            'status' => 'active',
            'assigned_by' => $context['owner']->id,
        ]);
        $this->assertSame('active', $second->status);

        $this->as($context['owner'], $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/products?terminal_id={$context['terminal']->uuid}")
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath(
                'error.details.activity_id.0',
                'Select the activity for this sale. This terminal has multiple assignments.',
            );
    }

    public function test_pos_search_is_scoped_to_the_selected_activity(): void
    {
        $context = $this->multiActivityTenant();
        TenantActivityTerminalAssignment::create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['pharmacy']->id,
            'pos_terminal_id' => $context['terminal']->id,
            'status' => 'active',
            'assigned_by' => $context['owner']->id,
        ]);

        $retail = $this->as($context['owner'], $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/products?terminal_id={$context['terminal']->uuid}&activity_id={$context['retail']->uuid}")
            ->assertOk()
            ->json('data');

        $this->assertSame(['Rice 1kg'], array_column($retail['products'], 'name'));
        $this->assertSame($context['retail']->uuid, $retail['activity']['id']);

        $pharmacy = $this->as($context['owner'], $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/products?terminal_id={$context['terminal']->uuid}&activity_id={$context['pharmacy']->uuid}")
            ->assertOk()
            ->json('data');

        $this->assertSame(['Pain Relief'], array_column($pharmacy['products'], 'name'));
    }

    public function test_sale_records_activity_on_sale_items_payments_and_stock_movement(): void
    {
        $context = $this->multiActivityTenant();
        $shift = $this->openShift($context['owner'], $context['tenant'], $context['terminal']);

        $sale = $this->as($context['owner'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'activity_id' => $context['retail']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [
                    [
                        'variant_id' => $context['retail_product']['variants'][0]['id'],
                        'quantity' => 2,
                    ],
                ],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame($context['retail']->uuid, $sale['activity_id']);
        $this->assertSame('explicit', $sale['activity_resolution']);

        $saleModel = PosSale::where('uuid', $sale['id'])->firstOrFail();
        $this->assertSame($context['retail']->id, $saleModel->activity_id);
        $this->assertSame(
            $context['retail']->id,
            PosSaleItem::where('sale_id', $saleModel->id)->value('activity_id'),
        );
        $this->assertSame(
            $context['retail']->id,
            PosSalePayment::where('sale_id', $saleModel->id)->value('activity_id'),
        );
        $this->assertSame(
            $context['retail']->id,
            InventoryMovement::where('tenant_id', $context['tenant']->id)
                ->where('external_id', $saleModel->uuid)
                ->where('type', 'sale')
                ->value('activity_id'),
        );

        $this->assertSame($shift['id'], $sale['shift_id']);
    }

    public function test_sale_rejects_a_product_from_another_activity(): void
    {
        $context = $this->multiActivityTenant();
        $this->openShift($context['owner'], $context['tenant'], $context['terminal']);

        $this->as($context['owner'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'activity_id' => $context['retail']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [
                    [
                        'variant_id' => $context['pharmacy_product']['variants'][0]['id'],
                        'quantity' => 1,
                    ],
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonPath('error.details.items.0', 'Pain Relief is not available in Retail.');
    }

    public function test_pos_activity_listing_marks_assignments_and_requires_selection_when_ambiguous(): void
    {
        $context = $this->multiActivityTenant();
        TenantActivityTerminalAssignment::create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['pharmacy']->id,
            'pos_terminal_id' => $context['terminal']->id,
            'status' => 'active',
            'assigned_by' => $context['owner']->id,
        ]);

        $this->as($context['owner'], $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/activities?terminal_id={$context['terminal']->uuid}")
            ->assertOk()
            ->assertJsonPath('data.default_activity_id', null)
            ->assertJsonPath('data.selection_required', true)
            ->assertJsonCount(2, 'data.activities')
            ->assertJsonPath('data.activities.0.assigned_to_terminal', true)
            ->assertJsonPath('data.activities.1.assigned_to_terminal', true);

        $cashier = $this->memberOf($context['tenant'], 'pos-cashier');
        $cashier->activityScopes()->create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['retail']->id,
        ]);

        $this->as($cashier, $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/activities?terminal_id={$context['terminal']->uuid}")
            ->assertOk()
            ->assertJsonPath('data.default_activity_id', $context['retail']->uuid)
            ->assertJsonPath('data.selection_required', false)
            ->assertJsonCount(1, 'data.activities');
    }

    public function test_scoped_cashier_can_only_search_and_sell_assigned_activities(): void
    {
        $context = $this->multiActivityTenant();
        TenantActivityTerminalAssignment::create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['pharmacy']->id,
            'pos_terminal_id' => $context['terminal']->id,
            'status' => 'active',
            'assigned_by' => $context['owner']->id,
        ]);
        $this->openShift($context['owner'], $context['tenant'], $context['terminal']);

        $cashier = $this->memberOf($context['tenant'], 'pos-cashier');
        $cashier->activityScopes()->create([
            'tenant_id' => $context['tenant']->id,
            'tenant_activity_id' => $context['retail']->id,
        ]);

        $search = $this->as($cashier, $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/products?terminal_id={$context['terminal']->uuid}")
            ->assertOk()
            ->json('data');

        $this->assertSame(['Rice 1kg'], array_column($search['products'], 'name'));
        $this->assertSame([$context['retail']->uuid], array_column($search['activities'], 'id'));

        $this->as($cashier, $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/products?terminal_id={$context['terminal']->uuid}&activity_id={$context['pharmacy']->uuid}")
            ->assertForbidden();

        $this->as($cashier, $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'activity_id' => $context['pharmacy']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [
                    ['variant_id' => $context['pharmacy_product']['variants'][0]['id'], 'quantity' => 1],
                ],
            ])
            ->assertForbidden();

        $sale = $this->as($cashier, $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [
                    ['variant_id' => $context['retail_product']['variants'][0]['id'], 'quantity' => 1],
                ],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame($context['retail']->uuid, $sale['activity_id']);
        $this->assertSame('terminal_assignment', $sale['activity_resolution']);
    }

    public function test_single_activity_tenant_automatically_links_new_products(): void
    {
        $tenant = Tenant::create(['name' => 'Single Activity', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $activity = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
            'source' => 'tenant',
        ]);

        $product = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Bread',
                'sku' => 'BREAD-01',
                'base_unit' => 'piece',
                'selling_price' => 60,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertTrue(
            Product::where('uuid', $product['id'])->firstOrFail()
                ->activities()
                ->where('tenant_activities.id', $activity->id)
                ->exists(),
        );
        $this->assertSame($activity->uuid, $product['activities'][0]['id']);
    }

    public function test_legacy_tenant_without_activities_keeps_tenant_wide_catalogue(): void
    {
        $tenant = Tenant::create(['name' => 'Legacy Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        // Grant POS sales capability for testing
        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $tenant->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Legacy Till'])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Salt',
                'sku' => 'SALT-01',
                'base_unit' => 'piece',
                'selling_price' => 40,
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}")
            ->assertOk()
            ->assertJsonPath('data.products.0.name', 'Salt')
            ->assertJsonPath('data.activity', null);
    }

    public function test_adding_an_activity_keeps_the_previous_one_active_and_new_items_sell_under_it(): void
    {
        $tenant = Tenant::create(['name' => 'Growing Business', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $tenant->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }

        $first = TenantActivity::create([
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
            'source' => 'tenant',
        ]);

        $product = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Sugar 1kg',
                'sku' => 'SUGAR-1KG',
                'base_unit' => 'piece',
                'selling_price' => 120,
            ])
            ->assertCreated()
            ->json('data');
        $this->assertSame($first->uuid, $product['activities'][0]['id']);

        $second = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/activities", ['name' => 'Butchery'])
            ->assertCreated()
            ->json('data');

        $this->assertDatabaseHas('tenant_activities', [
            'tenant_id' => $tenant->id,
            'name' => 'Retail',
            'status' => 'active',
            'is_primary' => true,
        ]);
        $this->assertDatabaseHas('tenant_activities', [
            'tenant_id' => $tenant->id,
            'name' => 'Butchery',
            'status' => 'active',
        ]);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $terminalModel = PosTerminal::where('uuid', $terminal['id'])->firstOrFail();
        $this->openShift($owner, $tenant, $terminalModel);
        TenantActivityTerminalAssignment::create([
            'tenant_id' => $tenant->id,
            'tenant_activity_id' => TenantActivity::where('uuid', $second['id'])->value('id'),
            'pos_terminal_id' => $terminalModel->id,
            'status' => 'active',
            'assigned_by' => $owner->id,
        ]);

        $newItem = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Beef 1kg',
                'sku' => 'BEEF-1KG',
                'base_unit' => 'piece',
                'selling_price' => 450,
                'activities' => [['id' => $second['id'], 'is_available' => true]],
            ])
            ->assertCreated()
            ->json('data');

        $search = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&activity_id={$second['id']}")
            ->assertOk()
            ->json('data');
        $this->assertSame(['Beef 1kg'], array_column($search['products'], 'name'));

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'activity_id' => $second['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $newItem['variants'][0]['id'], 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.total_amount', 450);
    }
}
