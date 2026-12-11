<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\BusinessCapability;
use App\Models\InventoryMovement;
use App\Models\PosCustomer;
use App\Models\PosSale;
use App\Models\PosSalePayment;
use App\Models\PosShift;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosCreditExternalSalesTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, variant: string, customer: string}
     */
    private function tenantWithProductAndCustomer(): array
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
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

        $product = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Sugar 1kg',
                'sku' => 'SUG-1KG',
                'base_unit' => 'piece',
                'cost_price' => 100,
            ])
            ->assertCreated()
            ->json('data');
        $variantId = $product['variants'][0]['id'];
        ProductVariant::where('uuid', $variantId)->firstOrFail()
            ->update(['attributes' => ['retail_price' => 120]]);

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Wanjiru Customer',
                'phone' => '0712345678',
            ])
            ->assertCreated()
            ->json('data');

        return ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customer['id']];
    }

    private function openTill(Tenant $tenant, User $owner): array
    {
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        return $terminal;
    }

    public function test_pos_terminal_rejects_credit_sales(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $terminal = $this->openTill($tenant, $owner);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'customer_id' => $customerId,
                'payment_method' => 'mixed',
                'payments' => [
                    ['method' => 'cash', 'amount' => 60],
                    ['method' => 'credit', 'amount' => 60],
                ],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);
    }

    public function test_external_credit_sale_requires_customer_and_tracks_balance(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProductAndCustomer();

        $rejected = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'channel' => 'WhatsApp',
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertStatus(422);
        $this->assertArrayHasKey('customer_id', $rejected->json('error.details'));

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'channel' => 'WhatsApp',
                'external_reference' => 'WA-ORDER-42',
                'customer_id' => PosCustomer::where('tenant_id', $tenant->id)->value('uuid'),
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.source', 'external')
            ->assertJsonPath('data.channel', 'WhatsApp')
            ->assertJsonPath('data.external_reference', 'WA-ORDER-42')
            ->assertJsonPath('data.total_amount', 240)
            ->assertJsonPath('data.balance_due', 240)
            ->assertJsonPath('data.payment_status', 'unpaid')
            ->json('data');

        $this->assertSame('credit', PosSalePayment::where('sale_id', PosSale::where('uuid', $sale['id'])->value('id'))->value('method'));

        $customers = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers")
            ->assertOk()
            ->json('data');
        $this->assertEquals(240.0, $customers[0]['credit_balance']);
    }

    public function test_external_sale_supports_part_payment_and_credit_limit(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}", ['credit_limit' => 200])
            ->assertOk();

        // 20 cash + 220 credit = 240; the 220 credit portion exceeds the 200 limit.
        $rejected = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'mixed',
                'payments' => [
                    ['method' => 'cash', 'amount' => 20],
                    ['method' => 'credit', 'amount' => 220],
                ],
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertStatus(422);
        $this->assertArrayHasKey('customer_id', $rejected->json('error.details'));

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'mixed',
                'payments' => [
                    ['method' => 'cash', 'amount' => 140],
                    ['method' => 'credit', 'amount' => 100],
                ],
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.payment_method', 'mixed')
            ->assertJsonPath('data.amount_paid', 140)
            ->assertJsonPath('data.balance_due', 100)
            ->assertJsonPath('data.payment_status', 'partial')
            ->json('data');

        $this->assertSame('external', $sale['source']);
    }

    public function test_collecting_credit_payment_reduces_balance_and_hits_open_shift(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $terminal = $this->openTill($tenant, $owner);

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');

        // Cash collection without any open shift is rejected.
        PosShift::query()->where('status', 'open')->update(['status' => 'closed']);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'cash',
                'amount' => 240,
            ])
            ->assertStatus(422);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        // Over-collection is rejected.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'cash',
                'amount' => 300,
            ])
            ->assertStatus(422);

        $updated = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'cash',
                'amount' => 100,
                'reference' => 'COLL-1',
            ])
            ->assertOk()
            ->assertJsonPath('data.balance_due', 140)
            ->assertJsonPath('data.payment_status', 'partial')
            ->json('data');

        $this->assertCount(2, $updated['payments']);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 140,
            ])
            ->assertOk()
            ->assertJsonPath('data.balance_due', 0)
            ->assertJsonPath('data.payment_status', 'paid');

        // The cash collection must appear in the open shift's expected cash.
        $shift = PosShift::where('tenant_id', $tenant->id)->where('status', 'open')->firstOrFail();
        $recon = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift->uuid}/reconciliation")
            ->assertOk()
            ->json('data');
        $this->assertSame(100.0, (float) $recon['cash_sales']);
    }

    public function test_external_sale_deducts_stock_only_when_branch_is_set(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProductAndCustomer();
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $branch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main branch']);

        $before = InventoryMovement::where('tenant_id', $tenant->id)->count();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();
        $this->assertSame($before, InventoryMovement::where('tenant_id', $tenant->id)->count());

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'branch_id' => $branch->uuid,
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();
        $this->assertSame($before + 1, InventoryMovement::where('tenant_id', $tenant->id)->count());
    }

    public function test_sales_list_filters_by_source_channel_and_payment_status(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $terminal = $this->openTill($tenant, $owner);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'channel' => 'Instagram',
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();

        $external = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?source=external&channel=Instagram")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $external);
        $this->assertSame('external', $external[0]['source']);

        $unpaid = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?payment_status=unpaid")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $unpaid);
        $this->assertSame('unpaid', $unpaid[0]['payment_status']);

        $paid = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales?payment_status=paid")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $paid);
        $this->assertSame('cash', $paid[0]['payment_method']);
    }
}
