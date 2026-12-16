<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\PosCustomer;
use App\Models\PosLoyaltyEntry;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosLoyaltyTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, variant: string}
     */
    private function tenantWithTill(): array
    {
        $tenant = Tenant::create(['name' => 'Loyalty Retail', 'status' => 'active']);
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

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();

        return ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'terminal' => $terminal['id']];
    }

    private function enableProgramme(Tenant $tenant, User $owner, float $pointValue = 1.0): void
    {
        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/loyalty/config", [
                'enabled' => true,
                'earn_amount' => 100,
                'point_value' => $pointValue,
                'min_redeem_points' => 10,
            ])
            ->assertOk();
    }

    private function memberCustomer(Tenant $tenant, User $owner): array
    {
        return $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Wanjiku Member',
                'phone' => '0712345678',
                'reward_member' => true,
            ])
            ->assertCreated()
            ->json('data');
    }

    /** @param array{variant: string, terminal: string} $ctx */
    private function sell(Tenant $tenant, User $owner, array $ctx, array $extra = []): array
    {
        return $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", array_merge([
                'terminal_id' => $ctx['terminal'],
                'items' => [['variant_id' => $ctx['variant'], 'quantity' => 2]],
            ], $extra))
            ->assertCreated()
            ->json('data');
    }

    public function test_reward_member_earns_points_on_completed_sale(): void
    {
        $ctx = $this->tenantWithTill();
        $this->enableProgramme($ctx['tenant'], $ctx['owner']);
        $customer = $this->memberCustomer($ctx['tenant'], $ctx['owner']);

        $sale = $this->sell($ctx['tenant'], $ctx['owner'], $ctx, ['customer_id' => $customer['id']]);

        // 2 × KES 120 = 240 → floor(240/100) = 2 points
        $this->assertSame(2, $sale['loyalty_points_earned']);
        $this->assertSame(0, $sale['loyalty_points_redeemed']);
        $this->assertEquals(0.0, $sale['loyalty_discount_amount']);

        $this->as($ctx['owner'], $ctx['tenant'])
            ->getJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/customers/{$customer['id']}")
            ->assertOk()
            ->assertJsonPath('data.customer.points_balance', 2)
            ->assertJsonPath('data.loyalty.entries.0.type', 'earn')
            ->assertJsonPath('data.loyalty.entries.0.points', 2);
    }

    public function test_points_redeem_as_discount_and_reduce_balance(): void
    {
        $ctx = $this->tenantWithTill();
        $this->enableProgramme($ctx['tenant'], $ctx['owner'], pointValue: 5.0);
        $customer = $this->memberCustomer($ctx['tenant'], $ctx['owner']);

        // First sale earns points: 240 → 2 points only. Boost balance via adjust.
        $this->sell($ctx['tenant'], $ctx['owner'], $ctx, ['customer_id' => $customer['id']]);
        $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/customers/{$customer['id']}/loyalty-adjustments", [
                'points' => 50,
                'note' => 'Welcome bonus',
            ])
            ->assertCreated();

        // Second sale: 240 total, redeem 20 points × KES 5 = KES 100 off.
        $sale = $this->sell($ctx['tenant'], $ctx['owner'], $ctx, [
            'customer_id' => $customer['id'],
            'loyalty_redeem_points' => 20,
        ]);

        $this->assertEquals(100.0, $sale['loyalty_discount_amount']);
        $this->assertSame(20, $sale['loyalty_points_redeemed']);
        $this->assertEquals(140.0, $sale['total_amount']);
        // Earn on the reduced total: floor(140/100) = 1
        $this->assertSame(1, $sale['loyalty_points_earned']);

        $balance = PosCustomer::where('uuid', $customer['id'])->firstOrFail()->points_balance;
        // 52 earned/adjusted − 20 redeemed + 1 earned = 33
        $this->assertSame(33, $balance);

        $this->assertSame(1, PosLoyaltyEntry::where('type', 'redeem')->count());
        $this->assertSame(-20, (int) PosLoyaltyEntry::where('type', 'redeem')->firstOrFail()->points);
    }

    public function test_redemption_is_blocked_for_non_members_and_insufficient_balance(): void
    {
        $ctx = $this->tenantWithTill();
        $this->enableProgramme($ctx['tenant'], $ctx['owner']);

        $plain = $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/customers", ['name' => 'Walk In'])
            ->assertCreated()
            ->json('data');

        $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/sales", [
                'terminal_id' => $ctx['terminal'],
                'customer_id' => $plain['id'],
                'loyalty_redeem_points' => 10,
                'items' => [['variant_id' => $ctx['variant'], 'quantity' => 1]],
            ])
            ->assertStatus(422);

        $member = $this->memberCustomer($ctx['tenant'], $ctx['owner']);
        $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/sales", [
                'terminal_id' => $ctx['terminal'],
                'customer_id' => $member['id'],
                'loyalty_redeem_points' => 500,
                'items' => [['variant_id' => $ctx['variant'], 'quantity' => 1]],
            ])
            ->assertStatus(422);
    }

    public function test_voided_sale_reverses_loyalty_movements(): void
    {
        $ctx = $this->tenantWithTill();
        $this->enableProgramme($ctx['tenant'], $ctx['owner']);
        $customer = $this->memberCustomer($ctx['tenant'], $ctx['owner']);

        $sale = $this->sell($ctx['tenant'], $ctx['owner'], $ctx, ['customer_id' => $customer['id']]);
        $this->assertSame(2, PosCustomer::where('uuid', $customer['id'])->firstOrFail()->points_balance);

        $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/sales/{$sale['id']}/void", ['reason' => 'Customer changed mind'])
            ->assertOk();

        $this->assertSame(0, PosCustomer::where('uuid', $customer['id'])->firstOrFail()->points_balance);
        $this->assertSame(1, PosLoyaltyEntry::where('type', 'reversal')->count());
        $this->assertSame(-2, (int) PosLoyaltyEntry::where('type', 'reversal')->firstOrFail()->points);
    }

    public function test_loyalty_config_update_requires_pos_manage(): void
    {
        $ctx = $this->tenantWithTill();
        $cashier = $this->memberOf($ctx['tenant'], 'pos-cashier');

        $this->as($cashier, $ctx['tenant'])
            ->putJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/loyalty/config", [
                'enabled' => true,
                'earn_amount' => 100,
                'point_value' => 1,
                'min_redeem_points' => 10,
            ])
            ->assertStatus(403);

        // Cashiers can still read the programme overview for the terminal UI.
        $this->as($cashier, $ctx['tenant'])
            ->getJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/loyalty")
            ->assertOk()
            ->assertJsonPath('data.config.enabled', false);
    }

    public function test_external_sale_earns_points_for_reward_member(): void
    {
        $ctx = $this->tenantWithTill();
        $this->enableProgramme($ctx['tenant'], $ctx['owner']);
        $customer = $this->memberCustomer($ctx['tenant'], $ctx['owner']);

        $sale = $this->as($ctx['owner'], $ctx['tenant'])
            ->postJson("/api/v1/tenants/{$ctx['tenant']->uuid}/pos/external-sales", [
                'customer_id' => $customer['id'],
                'payment_method' => 'cash',
                'items' => [['variant_id' => $ctx['variant'], 'quantity' => 5]],
            ])
            ->assertCreated()
            ->json('data');

        // 5 × KES 120 = 600 → floor(600/100) = 6 points
        $this->assertSame(6, $sale['loyalty_points_earned']);
        $this->assertSame(6, PosCustomer::where('uuid', $customer['id'])->firstOrFail()->points_balance);
    }
}
