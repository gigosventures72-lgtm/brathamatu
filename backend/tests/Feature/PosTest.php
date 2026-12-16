<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\BusinessCapability;
use App\Models\IndustryCategory;
use App\Models\InventoryBalance;
use App\Models\InventoryMovement;
use App\Models\Notification;
use App\Models\PosCustomer;
use App\Models\PosPurchase;
use App\Models\PosReceipt;
use App\Models\PosSale;
use App\Models\PosShift;
use App\Models\Product;
use App\Models\ProductBarcode;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PosTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, variant: string, product: string}
     */
    private function tenantWithProduct(): array
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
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

        $product = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Sugar 1kg',
                'sku' => 'SUG-1KG',
                'brand' => 'Bratha Foods',
                'category' => 'Dry Goods',
                'base_unit' => 'piece',
                'cost_price' => 100,
            ])
            ->assertCreated()
            ->json('data');
        $variantId = $product['variants'][0]['id'];
        $variant = ProductVariant::where('uuid', $variantId)->firstOrFail();
        $variant->update(['attributes' => ['retail_price' => 120]]);
        ProductBarcode::create([
            'tenant_id' => $tenant->id,
            'variant_id' => $variant->id,
            'barcode' => '6001234500011',
            'type' => 'ean13',
            'is_primary' => true,
        ]);

        return ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'product' => $product['id']];
    }

    public function test_product_index_can_include_variants_for_pos_pickers(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products?include=variants")
            ->assertOk()
            ->assertJsonPath('data.0.name', 'Sugar 1kg')
            ->assertJsonPath('data.0.variants.0.id', fn ($value) => is_string($value) && $value !== '');
    }

    public function test_pos_category_directory_returns_active_categories_and_parent_filters_include_subcategories(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'product' => $productId] = $this->tenantWithProduct();
        $parent = ProductCategory::create([
            'tenant_id' => $tenant->id,
            'name' => 'Food',
            'status' => 'active',
        ]);
        $subcategory = ProductCategory::create([
            'tenant_id' => $tenant->id,
            'parent_id' => $parent->id,
            'name' => 'Beef',
            'status' => 'active',
        ]);
        Product::where('uuid', $productId)->update(['category_id' => $subcategory->id]);
        ProductCategory::create([
            'tenant_id' => $tenant->id,
            'name' => 'Inactive',
            'status' => 'inactive',
        ]);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/categories")
            ->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonFragment([
                'id' => $parent->uuid,
                'parent_id' => null,
                'name' => 'Food',
            ])
            ->assertJsonFragment([
                'id' => $subcategory->uuid,
                'parent_id' => $parent->uuid,
                'name' => 'Beef',
            ]);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&category={$parent->uuid}")
            ->assertOk()
            ->assertJsonPath('data.products.0.id', $productId);
    }

    public function test_pos_product_search_filters_and_paginates_with_tenant_and_terminal_scope(): void
    {
        Storage::fake('public');
        ['tenant' => $tenant, 'owner' => $owner, 'product' => $productId] = $this->tenantWithProduct();
        $uploaded = $this->as($owner, $tenant)
            ->post("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/image", [
                'image' => UploadedFile::fake()->image('sugar.png'),
            ], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('data.name', 'Sugar 1kg')
            ->json('data');
        $imagePath = Product::where('uuid', $productId)->value('image_path');
        Storage::disk('public')->assertExists($imagePath);
        $this->assertSame(Storage::disk('public')->url($imagePath), $uploaded['image_url']);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Westlands',
            'status' => 'active',
        ]);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Westlands Till',
                'branch_id' => $branch->uuid,
            ])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Sugar Cubes',
                'sku' => 'SUG-CUBES',
                'brand' => 'Other Brand',
                'category' => 'Dry Goods',
                'base_unit' => 'piece',
            ])
            ->assertCreated();
        $otherBranch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Eastlands',
            'status' => 'active',
        ]);
        $otherLocation = StockLocation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $otherBranch->id,
            'name' => 'Eastlands stock',
        ]);
        $branchOnlyProduct = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Sugar Powder',
                'sku' => 'SUG-POWDER',
                'brand' => 'Other Brand',
                'category' => 'Dry Goods',
                'base_unit' => 'piece',
            ])
            ->assertCreated()
            ->json('data');
        $branchOnlyVariant = ProductVariant::where('uuid', $branchOnlyProduct['variants'][0]['id'])->firstOrFail();
        InventoryBalance::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $otherBranch->id,
            'stock_location_id' => $otherLocation->id,
            'variant_id' => $branchOnlyVariant->id,
            'quantity' => 3,
        ]);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&search=Sugar&per_page=1")
            ->assertOk()
            ->assertJsonCount(1, 'data.products')
            ->assertJsonPath('data.pagination.total', 2)
            ->assertJsonPath('data.pagination.last_page', 2)
            ->assertJsonPath('data.products.0.name', 'Sugar 1kg')
            ->assertJsonPath('data.products.0.image_url', $uploaded['image_url'])
            ->assertJsonPath('data.terminal_id', $terminal['id'])
            ->assertJsonPath('data.branch_id', $branch->uuid);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&search=6001234500011&brand=Bratha&category=Dry%20Goods")
            ->assertOk()
            ->assertJsonCount(1, 'data.products')
            ->assertJsonPath('data.products.0.variants.0.selling_price', 120)
            ->assertJsonPath('data.products.0.variants.0.barcodes.0.barcode', '6001234500011');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&letter=S")
            ->assertOk()
            ->assertJsonFragment(['name' => 'Sugar 1kg']);

        $otherTenant = Tenant::create(['name' => 'Other Retail', 'status' => 'active']);
        $otherOwner = $this->memberOf($otherTenant);

        // Grant POS sales capability to other tenant for testing
        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $otherTenant->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }

        $otherTerminal = $this->as($otherOwner, $otherTenant)
            ->postJson("/api/v1/tenants/{$otherTenant->uuid}/pos/terminals", ['name' => 'Other Till'])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$otherTerminal['id']}")
            ->assertStatus(422)
            ->assertJsonPath('error.details.terminal_id.0', 'Select a POS terminal belonging to this business.');
    }

    public function test_sale_uses_catalogue_price_and_keeps_financial_snapshots_after_price_changes(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $rejectedPrice = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 2,
                    'unit_price' => 0,
                ]],
            ])
            ->assertStatus(422);
        $this->assertArrayHasKey('items.0.unit_price', $rejectedPrice->json('error.details'));

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 2,
                    'tax_amount' => 5,
                    'discount_amount' => 10,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.0.unit_price', 120)
            ->assertJsonPath('data.items.0.line_total', 240)
            ->assertJsonPath('data.items.0.tax_amount', 5)
            ->assertJsonPath('data.items.0.discount_amount', 10)
            ->assertJsonPath('data.total_amount', 235)
            ->json('data');

        ProductVariant::where('uuid', $variantId)->firstOrFail()
            ->update(['attributes' => ['retail_price' => 300]]);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->assertJsonPath('data.items.0.unit_price', 120)
            ->assertJsonPath('data.items.0.line_total', 240)
            ->assertJsonPath('data.items.0.tax_amount', 5)
            ->assertJsonPath('data.items.0.discount_amount', 10)
            ->assertJsonPath('data.total_amount', 235);
    }

    public function test_second_price_sales_are_recorded_discounted_and_reported_to_admins(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $variant = ProductVariant::where('uuid', $variantId)->firstOrFail();
        $variant->update(['attributes' => ['retail_price' => 120, 'second_price' => 100]]);
        $variant->product->update(['discount_percent' => 10]);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        // The product search exposes the alternate price to the till.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&search=Sugar")
            ->assertOk()
            ->assertJsonPath('data.products.0.variants.0.second_price', 100);

        // Selling at the second price uses that price, keeps discount logic
        // and flags the line for sales history.
        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 2,
                    'price_type' => 'second',
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.used_second_price', true)
            ->assertJsonPath('data.items.0.price_type', 'second')
            ->assertJsonPath('data.items.0.unit_price', 100)
            ->assertJsonPath('data.items.0.line_total', 200)
            // 10% catalogue product discount still applies on the second price.
            ->assertJsonPath('data.items.0.discount_amount', 20)
            ->assertJsonPath('data.total_amount', 180)
            ->json('data');

        // Sales history repeats the price-tier marker for admins.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->assertJsonPath('data.used_second_price', true)
            ->assertJsonPath('data.items.0.price_type', 'second');

        // A standard-price sale on the same product is not flagged.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 1,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.used_second_price', false)
            ->assertJsonPath('data.items.0.price_type', 'standard')
            ->assertJsonPath('data.items.0.unit_price', 120);

        // The admin was notified about the second-price sale.
        $this->assertDatabaseHas('notifications', [
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'type' => 'pos_alerts',
        ]);
        $notification = Notification::query()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $owner->id)
            ->where('type', 'pos_alerts')
            ->latest('id')
            ->firstOrFail();
        $this->assertSame('pos_second_price_sale', $notification->data['event'] ?? null);
        $this->assertSame($sale['reference'], $notification->data['sale_reference'] ?? null);
    }

    public function test_second_price_sale_fails_when_no_second_price_is_configured(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $rejected = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 1,
                    'price_type' => 'second',
                ]],
            ])
            ->assertStatus(422);

        $this->assertStringContainsString('second price', mb_strtolower(json_encode($rejected->json())));
    }

    public function test_fixed_amount_product_discount_and_custom_price_are_recorded_and_reported(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $variant = ProductVariant::where('uuid', $variantId)->firstOrFail();
        $variant->update(['attributes' => ['retail_price' => 200]]);
        $variant->product->update(['discount_amount' => 50]);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        // A fixed-amount product discount applies per unit at the till.
        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 2,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.0.unit_price', 200)
            ->assertJsonPath('data.items.0.line_total', 400)
            // 2 × KES 50 fixed discount = KES 100 off.
            ->assertJsonPath('data.items.0.discount_amount', 100)
            ->assertJsonPath('data.total_amount', 300)
            ->json('data');

        // A cashier-entered unit price overrides the catalogue price, is
        // recorded on the line and flagged for admins.
        $custom = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 1,
                    'unit_price' => 150,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.used_custom_price', true)
            ->assertJsonPath('data.items.0.price_overridden', true)
            ->assertJsonPath('data.items.0.unit_price', 150)
            // Fixed product discount still applies on the custom price.
            ->assertJsonPath('data.items.0.discount_amount', 50)
            ->assertJsonPath('data.total_amount', 100)
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$custom['id']}")
            ->assertOk()
            ->assertJsonPath('data.used_custom_price', true)
            ->assertJsonPath('data.items.0.price_overridden', true);

        $notification = Notification::query()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $owner->id)
            ->where('type', 'pos_alerts')
            ->latest('id')
            ->firstOrFail();
        $this->assertSame('pos_price_override_sale', $notification->data['event'] ?? null);
        $this->assertSame($custom['reference'], $notification->data['sale_reference'] ?? null);
    }

    public function test_cashier_cannot_see_cost_price_or_profit_on_sales(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 1,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.has_cost', false)
            ->assertJsonPath('data.cost_complete', false)
            ->assertJsonPath('data.profit_amount', 0)
            ->assertJsonPath('data.items.0.cost_price', null)
            ->json('data');

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales")
            ->assertOk()
            ->assertJsonPath('data.0.has_cost', false)
            ->assertJsonPath('data.0.cost_complete', false)
            ->assertJsonPath('data.0.items.0.cost_price', null);

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->assertJsonPath('data.has_cost', false)
            ->assertJsonPath('data.cost_complete', false)
            ->assertJsonPath('data.profit_amount', 0)
            ->assertJsonPath('data.items.0.cost_price', null);

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?search=Sugar")
            ->assertOk()
            ->assertJsonPath('data.products.0.cost_price', null);

        // Managers and report viewers keep full cost/profit visibility.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->assertJsonPath('data.has_cost', true)
            ->assertJsonPath('data.cost_complete', true)
            ->assertJsonPath('data.items.0.cost_price', 100)
            ->assertJsonPath('data.profit_amount', 20);
    }

    public function test_sales_history_can_be_filtered_to_a_single_cashier_by_user_uuid(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $payload = [
            'terminal_id' => $terminal['id'],
            'items' => [['variant_id' => $variantId, 'quantity' => 1]],
        ];
        $ownerSale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data.id');
        $cashierSale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data.id');

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?cashier_id={$cashier->uuid}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $cashierSale);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?cashier_id={$owner->uuid}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $ownerSale);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?cashier_id=".str()->ulid())
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_cashier_sales_history_is_scoped_to_their_own_sales(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $payload = [
            'terminal_id' => $terminal['id'],
            'items' => [['variant_id' => $variantId, 'quantity' => 1]],
        ];
        $ownerSale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data.id');
        $cashierSale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data.id');

        // No filter: the cashier only ever sees their own sale.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $cashierSale);

        // A forged filter for someone else's sales is ignored.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?cashier_id={$owner->uuid}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $cashierSale);

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?cashier={$owner->name}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $cashierSale);

        // Managers still see the full ledger.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales")
            ->assertOk()
            ->assertJsonCount(2, 'data');
    }

    public function test_pos_summary_scopes_to_the_callers_active_branch(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $branchA = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands', 'status' => 'active']);
        $branchB = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Eastlands', 'status' => 'active']);

        $openTill = function (string $name, Branch $branch) use ($owner, $tenant): array {
            $terminal = $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                    'name' => $name,
                    'branch_id' => $branch->uuid,
                ])
                ->assertCreated()
                ->json('data');
            $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
                ->assertCreated();

            return $terminal;
        };
        $sell = function (array $terminal) use ($owner, $tenant, $variantId): void {
            $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                    'terminal_id' => $terminal['id'],
                    'items' => [['variant_id' => $variantId, 'quantity' => 1]],
                ])
                ->assertCreated();
        };

        $tillA = $openTill('Westlands Till', $branchA);
        $tillB = $openTill('Eastlands Till', $branchB);
        $sell($tillA);
        $sell($tillB);

        $allBranches = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/summary")
            ->assertOk()
            ->json('data.today');
        $this->assertSame(2, $allBranches['transaction_count']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", [
                'branch_id' => $branchA->uuid,
            ])
            ->assertOk();

        $branchOnly = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/summary")
            ->assertOk()
            ->json('data.today');
        $this->assertSame(1, $branchOnly['transaction_count']);
        $this->assertEquals($allBranches['sales_total'] / 2, $branchOnly['sales_total']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/me/active-branch", ['branch_id' => null])
            ->assertOk();
        $this->assertSame(
            2,
            $this->as($owner, $tenant)
                ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/summary")
                ->assertOk()
                ->json('data.today.transaction_count'),
        );
    }

    public function test_sale_fails_explicitly_when_catalogue_selling_price_is_not_configured(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProduct();
        ProductVariant::where('uuid', $variantId)->firstOrFail()->update(['attributes' => []]);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422)
            ->assertJsonPath(
                'error.details.items.0',
                'No selling price is configured for Sugar 1kg. Add a retail_price, selling_price, unit_price or price to the catalogue variant, or sell it at a custom price.',
            );

        // The same unpriced product sells fine at an explicit custom price.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1, 'unit_price' => 120]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.used_custom_price', true)
            ->assertJsonPath('data.total_amount', 120);
    }

    public function test_location_price_overrides_apply_per_branch_and_terminal_at_the_till(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'product' => $productId] = $this->tenantWithProduct();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        // No branches yet — location pricing is locked.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/price-overrides")
            ->assertOk()
            ->assertJsonPath('data.enabled', false);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/price-overrides", [
                'variant_id' => $variantId,
                'target_type' => 'branch',
                'branch_id' => 'missing',
                'price' => 100,
            ])
            ->assertStatus(422);

        $branchA = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands', 'status' => 'active']);
        $branchB = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Eastlands', 'status' => 'active']);

        // Two active branches unlock the feature — no terminals required.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/price-overrides")
            ->assertOk()
            ->assertJsonPath('data.enabled', true);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/price-overrides", [
                'variant_id' => $variantId,
                'target_type' => 'branch',
                'branch_id' => $branchA->uuid,
                'price' => 100,
            ])
            ->assertCreated();

        $openTill = function (string $name, Branch $branch) use ($owner, $tenant): array {
            $terminal = $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                    'name' => $name,
                    'branch_id' => $branch->uuid,
                ])
                ->assertCreated()
                ->json('data');
            $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
                ->assertCreated();

            return $terminal;
        };
        $tillA = $openTill('Westlands Till 1', $branchA);
        $tillB = $openTill('Westlands Till 2', $branchA);
        $tillC = $openTill('Eastlands Till', $branchB);

        // Terminal Till 2 sells at 90 (beats the branch price).
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/price-overrides", [
                'variant_id' => $variantId,
                'target_type' => 'terminal',
                'terminal_id' => $tillB['id'],
                'price' => 90,
            ])
            ->assertCreated();

        $sell = function (array $terminal) use ($owner, $tenant, $variantId): float {
            return (float) $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                    'terminal_id' => $terminal['id'],
                    'items' => [['variant_id' => $variantId, 'quantity' => 1]],
                ])
                ->assertCreated()
                ->json('data.items.0.unit_price');
        };

        $this->assertSame(100.0, $sell($tillA));
        $this->assertSame(90.0, $sell($tillB));
        $this->assertSame(120.0, $sell($tillC));
    }

    public function test_service_products_are_searchable_and_sell_without_inventory_movements(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $service = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Consultation',
                'sku' => 'SVC-CONSULT',
                'base_unit' => 'piece',
                'tracking_mode' => 'service',
                'selling_price' => 500,
            ])
            ->assertCreated()
            ->json('data');
        $variantId = $service['variants'][0]['id'];

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $search = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&search=Consultation")
            ->assertOk()
            ->json('data.products');
        $this->assertSame('service', $search[0]['tracking_mode'] ?? null);

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.total_amount', 1000)
            ->json('data');

        $this->assertDatabaseHas('pos_sale_items', [
            'sale_id' => PosSale::where('uuid', $sale['id'])->value('id'),
            'quantity' => 2,
        ]);
        $this->assertDatabaseCount('inventory_movements', 0);
        $this->assertDatabaseCount('inventory_movement_lines', 0);
    }

    public function test_product_checkout_options_are_tenant_configured_priced_and_persisted(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'product' => $productId] = $this->tenantWithProduct();
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        // Priced checkout options require more than one active branch.
        Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main', 'status' => 'active']);
        Branch::create(['tenant_id' => $tenant->id, 'name' => 'Branch 2', 'status' => 'active']);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}", [
                'description' => 'Freshly baked bread served warm.',
                'pos_options' => [
                    ['id' => 'extra-cheese', 'label' => 'Extra cheese', 'price' => 50],
                    ['id' => 'no-charge', 'label' => 'Cutlery', 'price' => 0],
                ],
            ])
            ->assertOk()
            ->assertJsonPath('data.description', 'Freshly baked bread served warm.')
            ->assertJsonPath('data.pos_options.0.label', 'Extra cheese');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}")
            ->assertOk()
            ->assertJsonPath('data.products.0.description', 'Freshly baked bread served warm.')
            ->assertJsonPath('data.products.0.pos_options.0.id', 'extra-cheese');

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 400,
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 2,
                    'options' => ['extra-cheese', 'no-charge'],
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.0.unit_price', 120)
            ->assertJsonPath('data.items.0.line_total', 340)
            ->assertJsonPath('data.items.0.options.0.label', 'Extra cheese')
            ->assertJsonPath('data.items.0.options.0.price', 50)
            ->assertJsonPath('data.subtotal', 340)
            ->assertJsonPath('data.total_amount', 340)
            ->assertJsonPath('data.cash_change', 60)
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/returns", [
                'sale_id' => $sale['id'],
                'refund_method' => 'cash',
                'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.items.0.unit_price', 170)
            ->assertJsonPath('data.items.0.line_total', 170)
            ->assertJsonPath('data.total_amount', 170);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [[
                    'variant_id' => $variantId,
                    'quantity' => 1,
                    'options' => ['not-configured'],
                ]],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.details.items.0', 'The selected checkout option is unavailable for Sugar 1kg.');
    }

    public function test_terminals_can_be_created_and_listed(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Till 1',
                'device_id' => 'POS-001',
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Till 1')
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.branch_id', null);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Till 1');
    }

    public function test_phase_four_terminal_profile_and_sale_idempotency_are_enforced(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Restaurant Till',
                'profile_key' => 'restaurant',
                'cart_mode' => 'table',
                'profile_settings' => ['table_required' => true],
            ])
            ->assertCreated()
            ->assertJsonPath('data.profile_key', 'restaurant')
            ->assertJsonPath('data.cart_mode', 'table')
            ->assertJsonPath('data.profile_settings.table_required', true)
            ->json('data');

        $this->as($owner, $tenant)
            ->withHeader('Idempotency-Key', 'phase-four-open-shift')
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 100,
            ])
            ->assertCreated();
        $this->as($owner, $tenant)
            ->withHeader('Idempotency-Key', 'phase-four-open-shift')
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 100,
            ])
            ->assertCreated();

        $payload = [
            'terminal_id' => $terminal['id'],
            'profile_context' => ['table_reference' => 'Table 1'],
            'items' => [['variant_id' => $variant, 'quantity' => 2]],
        ];
        $first = $this->as($owner, $tenant)
            ->withHeader('Idempotency-Key', 'phase-four-sale-1')
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data');
        $second = $this->as($owner, $tenant)
            ->withHeader('Idempotency-Key', 'phase-four-sale-1')
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $payload)
            ->assertCreated()
            ->json('data');

        $this->assertSame($first['id'], $second['id']);
        $this->assertDatabaseCount('pos_sales', 1);

        $this->as($owner, $tenant)
            ->withHeader('Idempotency-Key', 'phase-four-sale-1')
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'profile_context' => ['table_reference' => 'Table 1'],
                'items' => [['variant_id' => $variant, 'quantity' => 3]],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.details.Idempotency-Key.0', 'This idempotency key was already used for different POS sale details.');
    }

    public function test_shift_sale_receipt_close_and_reconcile_flow(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->json('data');

        StockLocation::create([
            'tenant_id' => $tenant->id,
            'name' => 'Shop floor',
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [[
                    'variant_id' => $variant,
                    'quantity' => 1,
                ]],
            ])
            ->assertStatus(422)

            ->assertJsonPath('error.details.shift.0', fn ($v) => is_string($v) && $v !== '');

        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'open')
            ->json('data');

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 300,
                'items' => [[
                    'variant_id' => $variant,
                    'quantity' => 2,
                    'tax_amount' => 0,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.subtotal', 240)
            ->assertJsonPath('data.total_amount', 240)
            ->assertJsonPath('data.cash_change', 60)
            ->assertJsonPath('data.receipt.printed', true)
            ->assertJsonPath('data.status', 'completed')
            ->json('data');

        $this->assertNotNull($sale['receipt_number']);
        $this->assertNotEmpty($sale['items']);
        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'sale',
            'source' => 'brathamatu_pos',
        ]);

        $balance = InventoryBalance::where('tenant_id', $tenant->id)->first();
        $this->assertNotNull($balance);
        $this->assertSame(-2.0, (float) $balance->quantity);
        $this->assertNotNull($balance->stock_location_id);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.reference', $sale['reference']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->assertJsonPath('data.receipt.receipt_number', $sale['receipt_number']);

        $closed = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 740,
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'closed')
            ->assertJsonPath('data.expected_cash', 740)
            ->assertJsonPath('data.cash_variance', 0)
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$closed['id']}/reconciliation")
            ->assertOk()
            ->assertJsonPath('data.cash_sales', 240)
            ->assertJsonPath('data.transaction_count', 1);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$closed['id']}/reconcile")
            ->assertOk()
            ->assertJsonPath('data.status', 'reconciled');
    }

    public function test_shift_close_with_variance_records_cash_difference(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');

        $closed = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 480,
                'variance_reason' => 'miscount',
                'variance_explanation' => 'Two hundred-shilling notes were miscounted.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'closed')
            ->assertJsonPath('data.cash_variance', -20)
            ->json('data');

        $shiftModel = PosShift::where('uuid', $closed['id'])->firstOrFail();
        $this->assertDatabaseHas('pos_cash_differences', [
            'tenant_id' => $tenant->id,
            'shift_id' => $shiftModel->id,
            'user_id' => $owner->id,
            'type' => 'shortage',
            'amount' => 20,
            'status' => 'pending',
        ]);

        $differences = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences")
            ->assertOk()
            ->json('data');

        $this->assertCount(1, $differences);
        $this->assertSame('shortage', $differences[0]['type']);
        $this->assertSame('miscount', $differences[0]['reason']);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences/{$differences[0]['id']}/approve")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $performance = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/cashier-performance")
            ->assertOk()
            ->json('data');

        $this->assertCount(1, $performance);
        $this->assertSame(1, $performance[0]['shortage_count']);
        $this->assertSame(0, $performance[0]['overage_count']);
        $this->assertSame(-20.0, (float) $performance[0]['net_variance']);
    }

    public function test_shift_close_shortage_notifies_managers_but_not_the_cashier(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $shift = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 470,
                'variance_reason' => 'miscount',
            ])
            ->assertOk();

        // The owner/manager is alerted about the pending shortage...
        $this->assertDatabaseHas('notifications', [
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'type' => 'pos_alerts',
        ]);
        $notification = Notification::query()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $owner->id)
            ->where('type', 'pos_alerts')
            ->latest('id')
            ->firstOrFail();
        $this->assertSame('pos_cash_difference', $notification->data['event'] ?? null);
        $this->assertSame('shortage', $notification->data['type'] ?? null);
        $this->assertEquals(30.0, (float) ($notification->data['amount'] ?? 0));

        // ...but the cashier who closed the shift is not notified about their own.
        $this->assertDatabaseMissing('notifications', [
            'tenant_id' => $tenant->id,
            'user_id' => $cashier->id,
            'type' => 'pos_alerts',
        ]);
    }

    public function test_only_the_shift_opener_can_close_it(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $other = $this->memberOf($tenant);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');

        $this->as($other, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 500,
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.shift.0', 'Only the cashier who opened this shift can close it.');

        $this->assertDatabaseHas('pos_shifts', [
            'uuid' => $shift['id'],
            'status' => 'open',
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 500,
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'closed');
    }

    public function test_cashier_is_locked_to_one_terminal_until_the_shift_closes(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $otherCashier = $this->memberOf($tenant, 'pos-cashier');

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $terminalA = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till A'])
            ->assertCreated()
            ->json('data');
        $terminalB = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till B'])
            ->assertCreated()
            ->json('data');

        $shift = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalA['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');

        // The cashier cannot open a second shift on another terminal.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalB['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertUnprocessable()
            ->assertJsonPath(
                'error.details.terminal.0',
                'You already have an open shift on "Till A". Close your current shift before switching terminals.'
            );

        // Re-opening the same terminal is blocked too.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalA['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertUnprocessable()
            ->assertJsonPath(
                'error.details.terminal.0',
                'You already have an open shift on this terminal. Close your current shift before switching terminals.'
            );

        // A different cashier cannot sell on the locked till.
        $locked = $this->as($otherCashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminalA['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertUnprocessable();
        $this->assertStringContainsString('locked to', $locked->json('error.details.terminal.0'));

        // The shift owner can still sell on their own till.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminalA['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        // A manager can still cover the till.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminalA['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        // Once the shift closes, the cashier may open another terminal.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", [
                'actual_cash' => 740,
            ])
            ->assertOk();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalB['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated();
    }

    public function test_supplier_directory_is_paginated_and_searchable(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        foreach (range(1, 60) as $index) {
            $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", [
                    'name' => "Supplier {$index}",
                    'phone' => "2547000000{$index}",
                ])
                ->assertCreated();
        }
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", [
                'name' => 'Unique Traders Ltd',
                'phone' => '254799999999',
            ])
            ->assertCreated();

        // First page only carries a page worth of rows, never the whole table.
        $first = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers?per_page=50")
            ->assertOk()
            ->assertJsonCount(50, 'data')
            ->assertJsonPath('meta.total', 61)
            ->assertJsonPath('meta.last_page', 2)
            ->json('meta');
        $this->assertSame(61, $first['stats']['total']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers?per_page=50&page=2")
            ->assertOk()
            ->assertJsonCount(11, 'data');

        // Search narrows across name, contact, phone and email.
        $hits = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers?search=Unique")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->json('data');
        $this->assertSame('Unique Traders Ltd', $hits[0]['name']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers?search=25470000007")
            ->assertOk()
            ->assertJsonCount(1, 'data');
    }

    public function test_only_management_can_redeem_cash_differences(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $otherCashier = $this->memberOf($tenant, 'pos-cashier');

        $terminalA = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till A'])
            ->assertCreated()
            ->json('data');
        $terminalB = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till B'])
            ->assertCreated()
            ->json('data');

        // Owner's shift closes short — creates the owner's difference.
        $ownerShift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalA['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$ownerShift['id']}/close", [
                'actual_cash' => 480,
                'variance_reason' => 'miscount',
            ])
            ->assertOk();

        // Cashier's shift closes short — creates the cashier's difference.
        $cashierShift = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalB['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$cashierShift['id']}/close", [
                'actual_cash' => 490,
                'variance_reason' => 'miscount',
            ])
            ->assertOk();

        // The cashier only sees their own difference.
        $mine = $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $mine);
        $this->assertSame(10.0, (float) $mine[0]['amount']);
        $differenceId = $mine[0]['id'];

        // No cashier can redeem — not even the cashier who owns the
        // difference. Settlement is a management action.
        foreach ([$cashier, $otherCashier] as $attempt) {
            $this->as($attempt, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences/{$differenceId}/redeem", [
                    'resolution_method' => 'repaid',
                    'resolution_note' => 'Settling my own shortage.',
                ])
                ->assertForbidden();
        }

        // The owner still sees both differences.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences")
            ->assertOk()
            ->assertJsonCount(2, 'data');

        // A manager redeems the cashier's difference once resolved.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences/{$differenceId}/redeem", [
                'resolution_method' => 'repaid',
                'resolution_note' => 'Cashier repaid KES 10 to the till.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'redeemed')
            ->assertJsonPath('data.resolution_method', 'repaid')
            ->assertJsonPath('data.resolution_note', 'Cashier repaid KES 10 to the till.');

        $this->assertDatabaseHas('pos_cash_differences', [
            'uuid' => $differenceId,
            'status' => 'redeemed',
            'resolution_method' => 'repaid',
        ]);

        // A redeemed difference cannot be redeemed again.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/cash-differences/{$differenceId}/redeem", [
                'resolution_method' => 'other',
                'resolution_note' => 'Again.',
            ])
            ->assertUnprocessable();
    }

    public function test_completed_sale_can_be_voided_and_restores_stock(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated()
            ->json('data');

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 300,
                'items' => [[
                    'variant_id' => $variant,
                    'quantity' => 2,
                ]],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame(-2.0, (float) InventoryBalance::where('tenant_id', $tenant->id)->first()->quantity);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/void", [
                'reason' => 'Entered twice by mistake',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'voided');

        $this->assertSame(0.0, (float) InventoryBalance::where('tenant_id', $tenant->id)->first()->quantity);
        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'sale_void',
            'source' => 'brathamatu_pos',
        ]);
        $this->assertDatabaseHas('pos_receipts', [
            'tenant_id' => $tenant->id,
            'sale_id' => PosSale::where('uuid', $sale['id'])->value('id'),
            'type' => 'void',
        ]);
        $this->assertDatabaseHas('notifications', [
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'type' => 'pos_alerts',
        ]);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/reconciliation")
            ->assertOk()
            ->assertJsonPath('data.cash_sales', 0)
            ->assertJsonPath('data.transaction_count', 0);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/void")
            ->assertStatus(422);
    }

    public function test_cashier_cannot_void_a_sale(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated();

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');

        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/void")
            ->assertForbidden();

        $this->assertDatabaseHas('pos_sales', ['uuid' => $sale['id'], 'status' => 'completed']);
    }

    public function test_checkout_rejects_underpayment_and_records_split_tenders_and_receipt_atomically(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Split Till'])
            ->assertCreated()
            ->json('data');
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => 50,
            ])
            ->assertCreated()
            ->json('data');

        $underpaid = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 239.99,
                'items' => [['variant_id' => $variant, 'quantity' => 2]],
            ])
            ->assertStatus(422);
        $this->assertArrayHasKey('cash_tendered', $underpaid->json('error.details'));
        $this->assertDatabaseCount('pos_sales', 0);
        $this->assertDatabaseCount('inventory_movements', 0);
        $this->assertDatabaseCount('pos_receipts', 0);

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mixed',
                'cash_tendered' => 120,
                'payments' => [
                    ['method' => 'cash', 'amount' => 100],
                    ['method' => 'mpesa', 'amount' => 140, 'reference' => 'MPESA-123'],
                ],
                'items' => [['variant_id' => $variant, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.payment_method', 'mixed')
            ->assertJsonPath('data.cash_tendered', 120)
            ->assertJsonPath('data.cash_change', 20)
            ->assertJsonPath('data.receipt.printed', true)
            ->assertJsonPath('data.payments.0.method', 'cash')
            ->assertJsonPath('data.payments.0.amount', 100)
            ->assertJsonPath('data.payments.1.method', 'mpesa')
            ->assertJsonPath('data.payments.1.reference', 'MPESA-123')
            ->json('data');

        $this->assertDatabaseCount('pos_sale_payments', 2);
        $receipt = PosReceipt::where('sale_id', PosSale::where('uuid', $sale['id'])->value('id'))->firstOrFail();
        $receiptContent = json_decode($receipt->content, true, flags: JSON_THROW_ON_ERROR);
        $this->assertSame('MPESA-123', $receiptContent['payments'][1]['reference']);
        $this->assertEquals(20, $receiptContent['cash_change']);

        $reconciliation = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/reconciliation")
            ->assertOk()
            ->assertJsonPath('data.cash_sales', 100)
            ->assertJsonPath('data.mpesa_sales', 140)
            ->assertJsonPath('data.card_sales', 0);

        $this->assertEquals(150, $reconciliation->json('data.expected_cash'));
    }

    public function test_mixed_payment_must_use_distinct_methods_and_match_the_total(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Invalid Split Till'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mixed',
                'payments' => [
                    ['method' => 'cash', 'amount' => 100],
                    ['method' => 'cash', 'amount' => 140],
                ],
                'items' => [['variant_id' => $variant, 'quantity' => 2]],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.details.payments.0', 'A mixed payment must use at least two different payment methods.');

        $this->assertDatabaseCount('pos_sales', 0);
        $this->assertDatabaseCount('pos_sale_payments', 0);
    }

    public function test_supplier_and_purchase_recording(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Westlands Branch',
            'status' => 'active',
        ]);

        $supplier = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", [
                'name' => 'Nairobi Wholesalers',
                'phone' => '254712345678',
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Nairobi Wholesalers')
            ->json('data');

        $purchase = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'supplier_id' => $supplier['id'],
                'branch_id' => $branch->uuid,
                'status' => 'received',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 10,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.subtotal', 900)
            ->assertJsonPath('data.total_amount', 900)
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases")
            ->assertOk()
            ->assertJsonPath('data.0.reference', $purchase['reference'])
            ->assertJsonPath('data.0.supplier', 'Nairobi Wholesalers');

        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'purchase',
            'source' => 'brathamatu_pos',
            'reference' => $purchase['reference'],
        ]);

        $movement = InventoryMovement::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('reference', $purchase['reference'])
            ->firstOrFail();
        $this->assertNotNull($movement->stock_location_id);

        $location = StockLocation::withoutGlobalScopes()->findOrFail($movement->stock_location_id);
        $this->assertSame($branch->id, $location->branch_id);

        $balance = InventoryBalance::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('stock_location_id', $location->id)
            ->firstOrFail();
        $this->assertSame(10.0, (float) $balance->quantity);
    }

    public function test_ordered_purchase_receives_stock_only_once(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Westlands Branch',
            'status' => 'active',
        ]);

        $supplier = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", ['name' => 'Nairobi Wholesalers'])
            ->json('data');

        $purchase = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'supplier_id' => $supplier['id'],
                'branch_id' => $branch->uuid,
                'status' => 'ordered',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 10,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'ordered')
            ->json('data');

        $this->assertDatabaseMissing('inventory_movements', [
            'tenant_id' => $tenant->id,
            'reference' => $purchase['reference'],
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}/receive")
            ->assertOk()
            ->assertJsonPath('data.status', 'received');

        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'purchase',
            'reference' => $purchase['reference'],
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}/receive")
            ->assertStatus(422);
    }

    public function test_ordered_purchase_can_be_updated_and_deleted(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $purchase = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'status' => 'ordered',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 10,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'ordered')
            ->assertJsonPath('data.items.0.variant_id', $variant)
            ->json('data');

        $updated = $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}", [
                'notes' => 'Updated order',
                'tax_amount' => 100,
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 5,
                    'unit_cost' => 100,
                ]],
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'ordered')
            ->assertJsonPath('data.subtotal', 500)
            ->assertJsonPath('data.total_amount', 600)
            ->assertJsonPath('data.notes', 'Updated order')
            ->json('data');

        $this->assertCount(1, $updated['items']);
        $this->assertEquals(5, $updated['items'][0]['quantity']);
        $this->assertDatabaseMissing('inventory_movements', [
            'tenant_id' => $tenant->id,
            'reference' => $purchase['reference'],
        ]);

        $record = PosPurchase::withoutGlobalScopes()
            ->where('uuid', $purchase['id'])
            ->firstOrFail();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}")
            ->assertOk()
            ->assertJsonPath('data.deleted', true);

        $this->assertDatabaseMissing('pos_purchases', ['id' => $record->id]);
        $this->assertDatabaseMissing('pos_purchase_items', ['purchase_id' => $record->id]);
    }

    public function test_received_purchase_cannot_be_edited_or_deleted(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $purchase = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'status' => 'received',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 10,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}", [
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 1,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertStatus(422);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases/{$purchase['id']}")
            ->assertStatus(422);

        $this->assertDatabaseHas('pos_purchases', ['uuid' => $purchase['id']]);
    }

    public function test_purchase_without_supplier_and_product_purchase_history(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'product' => $productId] = $this->tenantWithProduct();

        $purchase = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'status' => 'received',
                'notes' => 'Cash purchase from open market',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 5,
                    'unit' => 'piece',
                    'unit_cost' => 95,
                ]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.supplier', null)
            ->assertJsonPath('data.total_amount', 475)
            ->json('data');

        $this->assertDatabaseHas('pos_purchases', [
            'tenant_id' => $tenant->id,
            'reference' => $purchase['reference'],
            'supplier_id' => null,
        ]);

        $history = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products/{$productId}/purchase-history")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->json('data.0');

        $this->assertSame($purchase['reference'], $history['reference']);
        $this->assertSame('received', $history['status']);
        $this->assertNull($history['supplier']);
        $this->assertEquals(5.0, $history['quantity']);
        $this->assertEquals(95.0, $history['unit_cost']);
        $this->assertEquals(475.0, $history['line_total']);
        $this->assertSame('piece', $history['unit']);
        $this->assertSame($owner->name, $history['recorded_by']);
        $this->assertSame('Cash purchase from open market', $history['notes']);
    }

    public function test_customers_can_be_created_and_listed(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Jane Wanjiku',
                'phone' => '254711000111',
                'loyalty_id' => 'LOY-001',
            ])
            ->assertCreated()
            ->assertJsonPath('data.name', 'Jane Wanjiku')
            ->assertJsonPath('data.loyalty_id', 'LOY-001')
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?search=Jane")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $customer['id']);
    }

    public function test_reward_scheme_membership_can_be_granted_and_removed(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Reward Member',
                'loyalty_id' => 'RWD-001',
                'reward_member' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.reward_member', true)
            ->json('data');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                'reward_member' => false,
            ])
            ->assertOk()
            ->assertJsonPath('data.reward_member', false);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}")
            ->assertOk()
            ->assertJsonPath('data.customer.reward_member', false);
    }

    public function test_customers_receive_a_permanent_customer_number(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Jane Wanjiku',
                'phone' => '254711000111',
            ])
            ->assertCreated()
            ->json('data');

        $this->assertMatchesRegularExpression('/^C-\d{5,}$/', $customer['customer_number']);

        // The number survives contact-detail edits and stays searchable.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                'name' => 'Jane W. Njeri',
                'phone' => '254722000222',
                'email' => 'jane@example.com',
            ])
            ->assertOk()
            ->assertJsonPath('data.customer_number', $customer['customer_number']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?search={$customer['customer_number']}")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $customer['id']);

        // The number is not client-editable.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                'customer_number' => 'C-999999',
            ])
            ->assertOk()
            ->assertJsonPath('data.customer_number', $customer['customer_number']);
    }

    public function test_customer_directory_is_paginated_with_stats_and_filters(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        for ($i = 1; $i <= 60; $i++) {
            PosCustomer::create([
                'tenant_id' => $tenant->id,
                'name' => sprintf('Customer %02d', $i),
                'phone' => "254700000{$i}",
                'active' => $i % 2 === 0,
                'reward_member' => $i <= 5,
            ]);
        }

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?per_page=50")
            ->assertOk()
            ->assertJsonCount(50, 'data')
            ->assertJsonPath('meta.total', 60)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonPath('meta.current_page', 1)
            ->assertJsonPath('meta.stats.total', 60)
            ->assertJsonPath('meta.stats.active', 30)
            ->assertJsonPath('meta.stats.reward', 5);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?per_page=50&page=2")
            ->assertOk()
            ->assertJsonCount(10, 'data')
            ->assertJsonPath('meta.current_page', 2);

        // "Customer 1" matches 10–19 (zero-padded names).
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?search=Customer%201")
            ->assertOk()
            ->assertJsonCount(10, 'data')
            ->assertJsonPath('meta.total', 10);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?filter=active&per_page=100")
            ->assertOk()
            ->assertJsonCount(30, 'data')
            ->assertJsonPath('meta.stats.total', 60);
    }

    public function test_cashiers_can_add_customers_but_only_tenant_admins_can_edit_them(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $posManager = $this->memberOf($tenant, 'pos-manager');
        $admin = $this->memberOf($tenant, 'business-admin');

        $customer = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Cashier Added',
                'reward_member' => true,
            ])
            ->assertCreated()
            ->json('data');

        // Neither cashiers nor POS managers may edit customer records.
        foreach ([$cashier, $posManager] as $user) {
            $this->as($user, $tenant)
                ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                    'name' => 'Edited By Staff',
                    'credit_limit' => 5000,
                ])
                ->assertForbidden();
        }

        // The tenant admin (business owner or delegate) can.
        foreach ([$owner, $admin] as $user) {
            $this->as($user, $tenant)
                ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                    'name' => 'Edited By Admin',
                    'credit_limit' => 5000,
                ])
                ->assertOk()
                ->assertJsonPath('data.name', 'Edited By Admin')
                ->assertJsonPath('data.credit_limit', 5000);
        }
    }

    public function test_sale_return_restores_stock_and_adjusts_cash_reconciliation(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->json('data');

        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", ['opening_float' => 500])
            ->assertCreated()
            ->json('data');

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 240,
                'items' => [[
                    'variant_id' => $variant,
                    'quantity' => 2,
                ]],
            ])
            ->assertCreated()
            ->json('data');

        $return = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/returns", [
                'sale_id' => $sale['id'],
                'refund_method' => 'cash',
                'reason' => 'Damaged packaging',
                'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.total_amount', 120)
            ->assertJsonPath('data.refund_method', 'cash')
            ->json('data');

        $this->assertDatabaseHas('pos_receipts', [
            'tenant_id' => $tenant->id,
            'type' => 'refund',
            'amount' => 120,
        ]);
        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'return',
            'source' => 'brathamatu_pos',
            'reference' => $return['reference'],
        ]);

        $this->assertSame('partially_returned', PosSale::where('uuid', $sale['id'])->value('status'));
        $this->assertSame(-1.0, (float) InventoryBalance::where('tenant_id', $tenant->id)->first()->quantity);

        $closed = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift['id']}/close", ['actual_cash' => 620])
            ->assertOk()
            ->assertJsonPath('data.expected_cash', 620)
            ->assertJsonPath('data.cash_variance', 0)
            ->json('data');

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$closed['id']}/reconciliation")
            ->assertOk()
            ->assertJsonPath('data.cash_refunds', 120)
            ->assertJsonPath('data.return_count', 1);
    }

    public function test_branch_transfer_moves_stock_between_locations(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $branchA = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main', 'code' => 'BR-A']);
        $branchB = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Westlands', 'code' => 'BR-B']);
        StockLocation::create(['tenant_id' => $tenant->id, 'branch_id' => $branchA->id, 'name' => 'Main store']);
        StockLocation::create(['tenant_id' => $tenant->id, 'branch_id' => $branchB->id, 'name' => 'Westlands store']);

        $supplier = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", ['name' => 'Nairobi Wholesalers'])
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'supplier_id' => $supplier['id'],
                'branch_id' => $branchA->uuid,
                'status' => 'received',
                'items' => [[
                    'variant_id' => $variant,
                    'product_name' => 'Sugar 1kg',
                    'quantity' => 10,
                    'unit_cost' => 90,
                ]],
            ])
            ->assertCreated();

        $transfer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/transfers", [
                'from_branch_id' => $branchA->uuid,
                'to_branch_id' => $branchB->uuid,
                'status' => 'received',
                'items' => [['variant_id' => $variant, 'quantity' => 4]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'received')
            ->json('data');

        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'transfer_out',
            'reference' => $transfer['reference'],
        ]);
        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'transfer_in',
            'reference' => $transfer['reference'],
        ]);

        $balances = InventoryBalance::where('tenant_id', $tenant->id)->pluck('quantity', 'branch_id');
        $this->assertSame(6.0, (float) $balances[$branchA->id]);
        $this->assertSame(4.0, (float) $balances[$branchB->id]);
    }

    public function test_phase_five_industry_profiles_validate_profile_specific_context(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $profiles = [
            ['profile_key' => 'retail', 'cart_mode' => 'retail', 'context' => []],
            ['profile_key' => 'restaurant', 'cart_mode' => 'table', 'context' => ['table_reference' => 'Table 12']],
            ['profile_key' => 'wholesale', 'cart_mode' => 'sales_invoice', 'context' => ['customer_reference' => 'Buyer 42', 'delivery_mode' => 'delivery']],
            ['profile_key' => 'salon', 'cart_mode' => 'appointment', 'context' => ['customer_reference' => 'Client 7', 'service_type' => 'haircut']],
            ['profile_key' => 'hardware', 'cart_mode' => 'retail', 'context' => ['measurement_unit' => 'metres']],
        ];

        foreach ($profiles as $index => $profile) {
            $terminal = $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                    'name' => "Phase 5 terminal {$index}",
                    'profile_key' => $profile['profile_key'],
                    'cart_mode' => $profile['cart_mode'],
                ])
                ->assertCreated()
                ->assertJsonPath('data.profile_key', $profile['profile_key'])
                ->assertJsonPath('data.cart_mode', $profile['cart_mode'])
                ->json('data');

            $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
                ->assertCreated();

            $sale = $this->as($owner, $tenant)
                ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                    'terminal_id' => $terminal['id'],
                    'profile_context' => $profile['context'],
                    'items' => [['variant_id' => $variant, 'quantity' => 1]],
                ])
                ->assertCreated()
                ->assertJsonPath('data.profile_context.profile_key', $profile['profile_key'])
                ->json('data');
            $this->assertNotNull($sale['id']);
        }

        $restaurant = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Restaurant missing context',
                'profile_key' => 'restaurant',
                'cart_mode' => 'table',
            ])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$restaurant['id']}/shifts/open", [])
            ->assertCreated();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $restaurant['id'],
                'profile_context' => [],
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['profile_context']]]);

        $takeaway = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Takeaway terminal',
                'profile_key' => 'restaurant',
                'cart_mode' => 'table',
            ])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$takeaway['id']}/shifts/open", [])
            ->assertCreated();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $takeaway['id'],
                'profile_context' => ['order_type' => 'Takeaway'],
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.profile_context.values.order_type', 'Takeaway');
    }

    public function test_terminal_category_selects_a_server_resolved_pos_profile_and_feature_pack(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();
        $category = IndustryCategory::query()
            ->where('slug', 'restaurants-food-service-full-service-restaurants')
            ->firstOrFail();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Food Service Till',
                'industry_category_slug' => $category->slug,
                'profile_key' => 'retail',
                'cart_mode' => 'retail',
            ])
            ->assertCreated()
            ->assertJsonPath('data.profile_key', 'restaurant')
            ->assertJsonPath('data.cart_mode', 'table')
            ->assertJsonPath('data.profile_settings.industry_category_slug', $category->slug)
            ->assertJsonPath('data.profile_settings.industry_category_name', $category->name)
            ->assertJsonPath('data.profile_settings.suggested_capabilities', $category->suggested_capabilities)
            ->json('data');

        $this->assertNotEmpty($terminal['profile_settings']['configuration_pack_refs']);
    }

    public function test_terminal_rejects_an_industry_category_outside_the_active_directory(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Invalid Category Till',
                'industry_category_slug' => 'not-in-the-directory',
            ])
            ->assertStatus(422)
            ->assertJsonStructure(['error' => ['details' => ['industry_category_slug']]]);
    }

    public function test_terminal_category_metadata_cannot_be_set_through_untrusted_profile_settings(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProduct();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", [
                'name' => 'Uncategorized Till',
                'profile_key' => 'retail',
                'profile_settings' => [
                    'industry_category_slug' => 'restaurants-food-service-full-service-restaurants',
                    'industry_category_name' => 'Forged category',
                    'suggested_capabilities' => ['forged.capability'],
                    'configuration_pack_refs' => ['forged-pack'],
                    'receipt_layout' => 'compact',
                ],
            ])
            ->assertCreated()
            ->assertJsonPath('data.profile_key', 'retail')
            ->assertJsonPath('data.profile_settings.receipt_layout', 'compact')
            ->assertJsonMissingPath('data.profile_settings.industry_category_slug')
            ->assertJsonMissingPath('data.profile_settings.suggested_capabilities');
    }

    public function test_pos_sales_are_isolated_per_tenant(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $otherTenant = Tenant::create(['name' => 'Other Co', 'status' => 'active']);
        $otherOwner = $this->memberOf($otherTenant);

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", ['opening_float' => 0])
            ->assertCreated();

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [[
                    'variant_id' => $variant,
                    'quantity' => 1,
                ]],
            ])
            ->assertCreated()
            ->json('data');

        $this->as($otherOwner, $otherTenant)
            ->getJson("/api/v1/tenants/{$otherTenant->uuid}/pos/sales/{$sale['id']}")
            ->assertStatus(404);
    }

    public function test_external_sale_price_override_requires_pos_manage(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $manager = $this->memberOf($tenant, 'pos-manager');

        $payload = fn (float $price): array => [
            'payment_method' => 'cash',
            'items' => [['variant_id' => $variant, 'quantity' => 1, 'unit_price' => $price]],
        ];

        // Cashier recording the catalogue price is allowed.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", $payload(120))
            ->assertCreated()
            ->assertJsonPath('data.total_amount', 120);

        // Cashier cannot under-record the price to skim revenue.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", $payload(1))
            ->assertStatus(422);

        // A POS manager may record the actual street price.
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", $payload(90))
            ->assertCreated()
            ->assertJsonPath('data.total_amount', 90);
    }

    public function test_sale_tax_amounts_cannot_exceed_line_or_subtotal(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", ['opening_float' => 0])
            ->assertCreated();

        // Per-line tax cannot exceed the line total (120).
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variant, 'quantity' => 1, 'tax_amount' => 500]],
            ])
            ->assertStatus(422);

        // Sale-level tax on an external sale cannot exceed the subtotal.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'payment_method' => 'cash',
                'tax_amount' => 9999,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertStatus(422);
    }

    public function test_terminal_scopes_limit_where_a_cashier_can_trade(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant] = $this->tenantWithProduct();
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $terminalA = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till A'])
            ->assertCreated()
            ->json('data');
        $terminalB = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till B'])
            ->assertCreated()
            ->json('data');

        // Restrict the cashier to Till A only.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'terminal_ids' => [$terminalA['id']],
            ])
            ->assertOk()
            ->assertJsonPath('data.terminal_scopes.0.id', $terminalA['id']);

        // The terminal list only shows the allowed till.
        $visible = $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk()
            ->json('data');
        $this->assertSame([$terminalA['id']], array_column($visible, 'id'));

        // Opening a shift on the other till is rejected.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalB['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.terminal_id.0', 'You do not have access to this terminal. Ask a manager to update your terminal access.');

        // Selling directly on the other till is rejected too.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminalB['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.terminal_id.0', 'You do not have access to this terminal. Ask a manager to update your terminal access.');

        // The allowed till works end to end.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminalA['id']}/shifts/open", [
                'opening_float' => 500,
            ])
            ->assertCreated();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminalA['id'],
                'payment_method' => 'cash',
                'cash_tendered' => 500,
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        // Clearing the scope restores access to every terminal.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'terminal_ids' => [],
            ])
            ->assertOk()
            ->assertJsonCount(0, 'data.terminal_scopes');

        $visible = $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk()
            ->json('data');
        $this->assertCount(2, $visible);
    }
}
