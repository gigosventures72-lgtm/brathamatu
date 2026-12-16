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
                'credit_limit' => 1000000,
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

    public function test_debtors_filter_returns_only_customers_with_outstanding_balance(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $paid = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", ['name' => 'Paid Customer'])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $paid['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?filter=debtors")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $customerId)
            ->assertJsonPath('meta.stats.debtors', 1)
            ->assertJsonPath('meta.stats.outstanding', 240)
            ->assertJsonPath('meta.stats.total', 2);

        // Search narrows the debtor set; stats stay global.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers?filter=debtors&search=Nobody")
            ->assertOk()
            ->assertJsonCount(0, 'data')
            ->assertJsonPath('meta.stats.debtors', 1);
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
        $this->assertSame('credit_collection', $updated['payments'][1]['collection_type']);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 140,
            ])
            ->assertOk()
            ->assertJsonPath('data.balance_due', 0)
            ->assertJsonPath('data.payment_status', 'paid')
            ->assertJsonPath('data.payments.2.collection_type', 'credit_collection');

        // The cash collection must appear in the open shift's expected cash,
        // reported separately from cash sales.
        $shift = PosShift::where('tenant_id', $tenant->id)->where('status', 'open')->firstOrFail();
        $recon = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift->uuid}/reconciliation")
            ->assertOk()
            ->json('data');
        $this->assertSame(0.0, (float) $recon['cash_sales']);
        $this->assertSame(100.0, (float) $recon['cash_collections']);
        $this->assertSame(100.0, (float) $recon['expected_cash']);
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

    public function test_overpayment_is_accepted_and_becomes_customer_credit(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');
        $this->assertEquals(240.0, $sale['balance_due']);

        // Customer owes 240 but pays 300 — the extra 60 becomes account credit.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 300,
            ])
            ->assertOk()
            ->assertJsonPath('data.balance_due', 0)
            ->assertJsonPath('data.payment_status', 'paid');

        $customers = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers")
            ->assertOk()
            ->json('data');
        $this->assertEquals(-60.0, $customers[0]['credit_balance']);
    }

    public function test_credit_sale_notifies_tenant_admins(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'channel' => 'WhatsApp',
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated();

        $this->assertDatabaseHas('notifications', [
            'user_id' => $owner->id,
            'tenant_id' => $tenant->id,
            'type' => 'pos_credit_sale',
        ]);
    }

    public function test_sale_due_date_and_overdue_tracking(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        // Due dates must be in the future — today and past dates are rejected.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'credit_due_date' => now()->subDays(10)->toDateString(),
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'credit_due_date' => now()->toDateString(),
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);

        $dueDate = now()->addDays(30)->toDateString();
        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'credit_due_date' => $dueDate,
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.is_overdue', false)
            ->assertJsonPath('data.due_date', $dueDate)
            ->json('data');

        // Age the invoice directly to verify overdue tracking still works.
        PosSale::where('uuid', $sale['id'])->update(['credit_due_date' => now()->subDays(10)->toDateString()]);
        $aged = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->json('data');
        $this->assertTrue($aged['is_overdue']);
        $this->assertSame(10, $aged['overdue_days']);
        $this->assertSame(now()->subDays(10)->toDateString(), $aged['due_date']);
    }

    public function test_customer_profile_returns_stats_sales_and_payments(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 100,
            ])
            ->assertOk();

        $profile = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}")
            ->assertOk()
            ->json('data');

        $this->assertSame('Wanjiru Customer', $profile['customer']['name']);
        $this->assertEquals(140.0, $profile['stats']['balance']);
        $this->assertSame(1, $profile['stats']['total_sales']);
        $this->assertSame(1, $profile['stats']['open_sales']);
        $this->assertEquals(240.0, $profile['stats']['lifetime_total']);
        $this->assertEquals(100.0, $profile['stats']['amount_collected']);
        $this->assertCount(1, $profile['sales']);
        $this->assertCount(2, $profile['payments']);
        $mpesaPayment = collect($profile['payments'])->firstWhere('method', 'mpesa');
        $this->assertNotNull($mpesaPayment);
        $this->assertSame($owner->name, $mpesaPayment['collected_by']);
    }

    public function test_customer_address_is_stored_and_updated(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->tenantWithProductAndCustomer();

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Address Customer',
                'address' => 'Kimathi Street, Nairobi',
            ])
            ->assertCreated()
            ->assertJsonPath('data.address', 'Kimathi Street, Nairobi')
            ->json('data');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customer['id']}", [
                'address' => 'Moi Avenue, Nairobi',
            ])
            ->assertOk()
            ->assertJsonPath('data.address', 'Moi Avenue, Nairobi');
    }

    public function test_sale_receipts_are_numbered_sequentially_in_sale_order(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $terminal = $this->openTill($tenant, $owner);

        $first = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');
        $second = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame('RCPT-000001', $first['receipt_number']);
        $this->assertSame('RCPT-000002', $second['receipt_number']);

        $external = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'channel' => 'whatsapp',
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame('RCPT-000003', $external['receipt_number']);
    }

    public function test_new_customers_default_to_zero_credit_limit(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId] = $this->tenantWithProductAndCustomer();

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'No Credit Customer',
            ])
            ->assertCreated()
            ->assertJsonPath('data.credit_limit', 0)
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customer['id'],
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);
    }

    public function test_sale_payment_overflow_cascades_to_oldest_invoices(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $older = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');
        $newer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');

        // Force deterministic invoice ages: older = 240, newer = 120.
        PosSale::where('uuid', $older['id'])->update(['created_at' => now()->subDays(2)]);
        PosSale::where('uuid', $newer['id'])->update(['created_at' => now()->subDay()]);

        // Paying the newer invoice with 300 settles it (120) then cascades
        // 180 to the oldest invoice, leaving 60 due there.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$newer['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 300,
            ])
            ->assertOk()
            ->assertJsonPath('data.balance_due', 0);

        $olderAfter = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$older['id']}")
            ->assertOk()
            ->json('data');
        $this->assertEquals(60.0, $olderAfter['balance_due']);

        // A further 100 pays the remaining 60 on the oldest invoice; the
        // surplus 40 becomes unallocated account credit.
        $result = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 100,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertCount(1, $result['allocated']);
        $this->assertSame($older['id'], $result['allocated'][0]['sale_id']);
        $this->assertEquals(60.0, $result['allocated'][0]['amount']);
        $this->assertEquals(40.0, $result['unallocated']);
        $this->assertEquals(-40.0, $result['balance']);

        $olderAfter = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$older['id']}")
            ->assertOk()
            ->json('data');
        $this->assertEquals(0.0, $olderAfter['balance_due']);
        $this->assertSame('paid', $olderAfter['payment_status']);
    }

    public function test_standalone_customer_payment_with_no_open_debt(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $result = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'cash',
                'amount' => 500,
                'reference' => 'ADV-1',
            ])
            ->assertStatus(422); // no open shift for cash

        $result = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 500,
                'reference' => 'ADV-1',
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame([], $result['allocated']);
        $this->assertEquals(500.0, $result['unallocated']);
        $this->assertEquals(-500.0, $result['balance']);

        $payment = PosSalePayment::whereNull('sale_id')
            ->where('customer_id', PosCustomer::where('uuid', $customerId)->value('id'))
            ->firstOrFail();
        $this->assertSame('mpesa', $payment->method);
        $this->assertEquals(500.0, (float) $payment->amount);
    }

    public function test_mixed_customer_payment_splits_tenders_and_keeps_method_details(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $this->openTill($tenant, $owner);

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');
        $this->assertEquals(240.0, $sale['balance_due']);

        // Mixed tender: 100 cash + 140 M-Pesa settles the 240 invoice.
        $result = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'payments' => [
                    ['method' => 'cash', 'amount' => 100, 'reference' => 'CASH-1'],
                    ['method' => 'mpesa', 'amount' => 140, 'reference' => 'QGH7X2', 'phone' => '0712345678'],
                ],
            ])
            ->assertCreated()
            ->json('data');

        // Each tender allocates separately: cash 100 + M-Pesa 140 on the sale.
        $this->assertCount(2, $result['allocated']);
        $this->assertSame($sale['id'], $result['allocated'][0]['sale_id']);
        $this->assertEquals(100.0, $result['allocated'][0]['amount']);
        $this->assertSame($sale['id'], $result['allocated'][1]['sale_id']);
        $this->assertEquals(140.0, $result['allocated'][1]['amount']);
        $this->assertEquals(0.0, $result['unallocated']);
        $this->assertEquals(0.0, $result['balance']);

        $payments = PosSalePayment::where('sale_id', PosSale::where('uuid', $sale['id'])->value('id'))
            ->where('collection_type', 'credit_collection')
            ->orderBy('amount')
            ->get();
        $this->assertCount(2, $payments);
        $cash = $payments->firstWhere('method', 'cash');
        $mpesa = $payments->firstWhere('method', 'mpesa');
        $this->assertEquals(100.0, (float) $cash->amount);
        $this->assertSame('CASH-1', $cash->reference);
        $this->assertNotNull($cash->shift_id);
        $this->assertEquals(140.0, (float) $mpesa->amount);
        $this->assertSame('QGH7X2', $mpesa->reference);
        $this->assertSame('0712345678', $mpesa->phone);

        $saleAfter = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$sale['id']}")
            ->assertOk()
            ->json('data');
        $this->assertSame('paid', $saleAfter['payment_status']);

        // Validation: mixed list needs 2+ tenders with distinct methods.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'payments' => [['method' => 'cash', 'amount' => 50]],
            ])
            ->assertStatus(422);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'payments' => [
                    ['method' => 'cash', 'amount' => 30],
                    ['method' => 'cash', 'amount' => 20],
                ],
            ])
            ->assertStatus(422);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'payments' => [
                    ['method' => 'cash', 'amount' => 30],
                    ['method' => 'mpesa', 'amount' => 0],
                ],
            ])
            ->assertStatus(422);
    }

    public function test_mixed_customer_payment_surplus_becomes_unallocated_credit(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $this->openTill($tenant, $owner);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();

        // 200 collected against a 120 invoice: 120 allocated, 80 surplus as
        // unallocated credit — split across two tenders with no shift needed
        // for the M-Pesa portion but required for cash.
        $result = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'payments' => [
                    ['method' => 'card', 'amount' => 120, 'reference' => 'CARD-9'],
                    ['method' => 'mpesa', 'amount' => 80, 'phone' => '0722000111'],
                ],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertEquals(120.0, array_sum(array_column($result['allocated'], 'amount')));
        $this->assertEquals(80.0, $result['unallocated']);
        $this->assertEquals(-80.0, $result['balance']);

        $surplus = PosSalePayment::whereNull('sale_id')
            ->where('customer_id', PosCustomer::where('uuid', $customerId)->value('id'))
            ->firstOrFail();
        $this->assertSame('mpesa', $surplus->method);
        $this->assertEquals(80.0, (float) $surplus->amount);
        $this->assertSame('0722000111', $surplus->phone);
    }

    public function test_customer_statement_is_date_ordered_with_running_balance(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $first = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');
        $second = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');

        PosSale::where('uuid', $first['id'])->update(['created_at' => now()->subDays(3)]);
        PosSale::where('uuid', $second['id'])->update(['created_at' => now()->subDays(2)]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 200,
            ])
            ->assertCreated();

        $statement = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/statement")
            ->assertOk()
            ->json('data');

        // 120 invoice, 240 invoice, then a 200 payment split across invoices
        // oldest-first (120 + 80) → closing balance 160.
        $this->assertCount(4, $statement['entries']);
        $this->assertSame('sale', $statement['entries'][0]['type']);
        $this->assertSame($first['reference'], $statement['entries'][0]['reference']);
        $this->assertEquals(120.0, $statement['entries'][0]['balance']);
        $this->assertSame('sale', $statement['entries'][1]['type']);
        $this->assertSame($second['reference'], $statement['entries'][1]['reference']);
        $this->assertEquals(360.0, $statement['entries'][1]['balance']);
        $this->assertSame('payment', $statement['entries'][2]['type']);
        $this->assertStringContainsString('credit collection', $statement['entries'][2]['description']);
        $this->assertEquals(120.0, $statement['entries'][2]['credit']);
        $this->assertEquals(240.0, $statement['entries'][2]['balance']);
        $this->assertSame('payment', $statement['entries'][3]['type']);
        $this->assertEquals(80.0, $statement['entries'][3]['credit']);
        $this->assertEquals(160.0, $statement['entries'][3]['balance']);
        $this->assertEquals(160.0, $statement['totals']['closing_balance']);
        $this->assertEquals(360.0, $statement['totals']['billed']);
        $this->assertEquals(200.0, $statement['totals']['paid']);
    }

    public function test_customer_statement_date_range_folds_prior_activity_into_opening_balance(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->json('data');

        // First invoice is 5 days old; second + payment are today.
        $oldestSaleId = PosSale::where('customer_id', PosCustomer::where('uuid', $customerId)->value('id'))
            ->orderBy('id')
            ->value('id');
        PosSale::where('id', $oldestSaleId)->update(['created_at' => now()->subDays(5)]);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 200,
            ])
            ->assertCreated();

        $from = now()->subDay()->toDateString();
        $to = now()->toDateString();

        // Invalid range rejected.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/statement?from={$to}&to={$from}")
            ->assertStatus(422);

        $statement = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/statement?from={$from}&to={$to}")
            ->assertOk()
            ->json('data');

        // The 5-day-old invoice is excluded from entries but folded into the
        // opening balance (120). In-period: second invoice (240) + two payment
        // portions (120 + 80) → closing balance 160, same as full statement.
        $this->assertEquals($from, $statement['period']['from']);
        $this->assertEquals(120.0, $statement['period']['opening_balance']);
        $this->assertCount(3, $statement['entries']);
        $this->assertSame('sale', $statement['entries'][0]['type']);
        $this->assertEquals(360.0, $statement['entries'][0]['balance']);
        $this->assertSame('payment', $statement['entries'][1]['type']);
        $this->assertEquals(240.0, $statement['entries'][1]['balance']);
        $this->assertSame('payment', $statement['entries'][2]['type']);
        $this->assertEquals(160.0, $statement['entries'][2]['balance']);
        $this->assertEquals(160.0, $statement['totals']['closing_balance']);
        $this->assertEquals(240.0, $statement['totals']['billed']);
        $this->assertEquals(200.0, $statement['totals']['paid']);
    }

    public function test_pos_summary_reports_today_sales_receivables_and_pending(): void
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
                'channel' => 'WhatsApp',
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 100,
            ])
            ->assertCreated();

        $summary = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/summary")
            ->assertOk()
            ->json('data');

        $this->assertSame(now()->toDateString(), $summary['today']['date']);
        $this->assertEquals(360.0, $summary['today']['sales_total']);
        $this->assertEquals(2, $summary['today']['transaction_count']);
        $this->assertEquals(120.0, $summary['today']['cash_sales']);
        $this->assertEquals(240.0, $summary['today']['credit_sales']);
        $this->assertEquals(100.0, $summary['today']['mpesa_collections']);
        $this->assertEquals(0.0, $summary['today']['mpesa_sales']);

        $this->assertSame(1, $summary['receivables']['debtor_count']);
        $this->assertEquals(140.0, $summary['receivables']['total_outstanding']);
        $this->assertCount(1, $summary['receivables']['top_debtors']);
        $this->assertSame('Wanjiru Customer', $summary['receivables']['top_debtors'][0]['name']);
        $this->assertEquals(140.0, $summary['receivables']['top_debtors'][0]['balance']);

        $this->assertArrayHasKey('purchase_orders', $summary['pending']);
        $this->assertArrayHasKey('discount_requests', $summary['pending']);
        $this->assertArrayHasKey('cash_differences', $summary['pending']);
        $this->assertSame(1, $summary['pending']['open_shifts']);

        $this->assertCount(7, $summary['analytics']['trend_7d']);
        $this->assertSame(now()->toDateString(), $summary['analytics']['trend_7d'][6]['date']);
        $this->assertEquals(360.0, $summary['analytics']['trend_7d'][6]['sales_total']);
        $this->assertEquals(2, $summary['analytics']['trend_7d'][6]['transaction_count']);
        $this->assertEquals(0.0, $summary['analytics']['trend_7d'][0]['sales_total']);
        $this->assertCount(1, $summary['analytics']['top_products']);
        $this->assertSame('Sugar 1kg', $summary['analytics']['top_products'][0]['product_name']);
        $this->assertEquals(360.0, $summary['analytics']['top_products'][0]['total_amount']);
    }

    public function test_mpesa_channel_is_recorded_on_tenders_across_sale_and_collection_endpoints(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithProductAndCustomer();
        $terminal = $this->openTill($tenant, $owner);

        // Till sale — single M-Pesa tender via Paybill with a confirmation code.
        $paybillSale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_channel' => 'paybill',
                'mpesa_reference' => 'QGH123ABC',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');
        $this->assertSame('paybill', $paybillSale['payments'][0]['mpesa_channel']);
        $this->assertSame('QGH123ABC', $paybillSale['payments'][0]['reference']);

        // Till sale — split tender where the M-Pesa leg uses the Till channel.
        $mixedSale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mixed',
                'cash_tendered' => 70,
                'payments' => [
                    ['method' => 'cash', 'amount' => 70],
                    ['method' => 'mpesa', 'amount' => 50, 'mpesa_channel' => 'till', 'reference' => 'TILL9'],
                ],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');
        $mpesaLeg = collect($mixedSale['payments'])->firstWhere('method', 'mpesa');
        $this->assertSame('till', $mpesaLeg['mpesa_channel']);
        $this->assertSame('TILL9', $mpesaLeg['reference']);

        // Collection against a credit sale keeps the chosen channel.
        $creditSale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->json('data');

        $collected = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales/{$creditSale['id']}/payments", [
                'method' => 'mpesa',
                'amount' => 120,
                'mpesa_channel' => 'till',
                'reference' => 'COLL-TILL',
            ])
            ->assertOk()
            ->json('data');
        $collection = collect($collected['payments'])->firstWhere('collection_type', 'credit_collection');
        $this->assertSame('till', $collection['mpesa_channel']);

        // Standalone customer payment accepts a channel on single and split tenders.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/payments", [
                'method' => 'mpesa',
                'amount' => 50,
                'mpesa_channel' => 'paybill',
            ])
            ->assertCreated();
        $this->assertDatabaseHas('pos_sale_payments', [
            'tenant_id' => $tenant->id,
            'customer_id' => PosCustomer::where('uuid', $customerId)->value('id'),
            'method' => 'mpesa',
            'mpesa_channel' => 'paybill',
        ]);
    }
}
