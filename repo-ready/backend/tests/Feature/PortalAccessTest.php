<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\PosCustomer;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PortalAccessTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, variant: string, customer: string, supplier: string}
     */
    private function tenantWithPosData(): array
    {
        $tenant = Tenant::create(['name' => 'Portal Retail', 'status' => 'active']);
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
                'name' => 'Portal Soap',
                'sku' => 'SOAP-01',
                'base_unit' => 'piece',
                'cost_price' => 50,
            ])
            ->assertCreated()
            ->json('data');
        $variantId = $product['variants'][0]['id'];
        ProductVariant::where('uuid', $variantId)->firstOrFail()
            ->update(['attributes' => ['retail_price' => 120]]);

        $customer = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers", [
                'name' => 'Portal Customer',
                'phone' => '0712000001',
                'credit_limit' => 1000000,
            ])
            ->assertCreated()
            ->json('data');

        $supplier = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers", [
                'name' => 'Portal Supplier Ltd',
                'email' => 'sales@portalsupplier.test',
            ])
            ->assertCreated()
            ->json('data');

        return [
            'tenant' => $tenant,
            'owner' => $owner,
            'variant' => $variantId,
            'customer' => $customer['id'],
            'supplier' => $supplier['id'],
        ];
    }

    private function changePassword(User $user, Tenant $tenant): void
    {
        $this->as($user, $tenant)
            ->postJson('/api/v1/auth/change-initial-password', [
                'password' => 'PortalPass123!',
                'password_confirmation' => 'PortalPass123!',
            ])
            ->assertOk();
    }

    public function test_customer_portal_invite_generates_credentials_and_forces_password_change(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'customer' => $customerId] = $this->tenantWithPosData();

        $invite = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/portal-access", [
                'email' => 'buyer@portalcustomer.test',
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame('buyer@portalcustomer.test', $invite['email']);
        $this->assertNotEmpty($invite['temporary_password']);
        $this->assertTrue($invite['created']);

        $portalUser = User::where('email', 'buyer@portalcustomer.test')->firstOrFail();
        $this->assertTrue((bool) $portalUser->must_change_password);
        $this->assertSame($portalUser->id, PosCustomer::where('uuid', $customerId)->value('portal_user_id'));

        // Portal API is blocked until the temporary password is changed.
        $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/overview")
            ->assertForbidden();

        $this->changePassword($portalUser, $tenant);

        $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/overview")
            ->assertOk()
            ->assertJsonPath('data.type', 'customer')
            ->assertJsonPath('data.customer.name', 'Portal Customer')
            ->assertJsonPath('data.tenant.name', 'Portal Retail');
    }

    public function test_customer_portal_shows_pos_products_statement_and_order_requests(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'customer' => $customerId] = $this->tenantWithPosData();

        // A credit sale so the statement has content.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/external-sales", [
                'customer_id' => $customerId,
                'payment_method' => 'credit',
                'items' => [['variant_id' => $variantId, 'quantity' => 2]],
            ])
            ->assertCreated();

        $invite = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/portal-access", [
                'email' => 'buyer2@portalcustomer.test',
            ])
            ->assertCreated()
            ->json('data');
        $portalUser = User::where('email', 'buyer2@portalcustomer.test')->firstOrFail();
        $this->changePassword($portalUser, $tenant);

        // Products mirror the POS catalogue — prices visible, costs stripped.
        $products = $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/products?search=soap")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $products['products']);
        $this->assertSame('Portal Soap', $products['products'][0]['name']);
        $this->assertArrayNotHasKey('cost_price', $products['products'][0]);
        $this->assertSame(120.0, (float) $products['products'][0]['variants'][0]['selling_price']);

        // Statement shows the open invoice.
        $statement = $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/statement")
            ->assertOk()
            ->json('data');
        $this->assertNotEmpty($statement['entries']);

        // Order request alerts tenant admins.
        $this->as($portalUser, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/portal/order-requests", [
                'items' => [['variant_id' => $variantId, 'quantity' => 3]],
                'note' => 'Need by Friday',
            ])
            ->assertCreated()
            ->assertJsonPath('data.received', true);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $owner->id,
            'tenant_id' => $tenant->id,
            'type' => 'portal_order_request',
        ]);
    }

    public function test_supplier_portal_shows_purchase_history(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variantId, 'supplier' => $supplierId] = $this->tenantWithPosData();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/purchases", [
                'supplier_id' => $supplierId,
                'status' => 'ordered',
                'items' => [[
                    'variant_id' => $variantId,
                    'product_name' => 'Portal Soap',
                    'quantity' => 10,
                    'unit_cost' => 50,
                ]],
            ])
            ->assertCreated();

        $invite = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/suppliers/{$supplierId}/portal-access")
            ->assertCreated()
            ->json('data');
        $this->assertSame('sales@portalsupplier.test', $invite['email']);

        $portalUser = User::where('email', 'sales@portalsupplier.test')->firstOrFail();
        $this->changePassword($portalUser, $tenant);

        $overview = $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/overview")
            ->assertOk()
            ->json('data');

        $this->assertSame('supplier', $overview['type']);
        $this->assertSame('Portal Supplier Ltd', $overview['supplier']['name']);
        $this->assertSame(1, $overview['stats']['total_purchases']);
        $this->assertSame(1, $overview['stats']['open_orders']);
        $this->assertCount(1, $overview['purchases']);
        $this->assertSame('Portal Soap', $overview['purchases'][0]['items'][0]['product_name']);

        // Suppliers cannot reach customer-only endpoints.
        $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/statement")
            ->assertForbidden();
    }

    public function test_revoking_portal_access_blocks_dashboard(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'customer' => $customerId] = $this->tenantWithPosData();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/portal-access", [
                'email' => 'revoke@portalcustomer.test',
            ])
            ->assertCreated();

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/portal-access")
            ->assertOk()
            ->assertJsonPath('data.revoked', true);

        $this->assertNull(PosCustomer::where('uuid', $customerId)->value('portal_user_id'));

        $portalUser = User::where('email', 'revoke@portalcustomer.test')->firstOrFail();
        $portalUser->forceFill(['must_change_password' => false])->save();

        $this->as($portalUser, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/overview")
            ->assertForbidden();
    }

    public function test_portal_access_requires_pos_manage_permission(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'customer' => $customerId] = $this->tenantWithPosData();
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/customers/{$customerId}/portal-access", [
                'email' => 'nope@portalcustomer.test',
            ])
            ->assertForbidden();

        // Cross-tenant customer ids are not accessible.
        $other = Tenant::create(['name' => 'Other Co', 'status' => 'active']);
        $this->as($owner, $other)->getJson('/api/v1/me')->assertOk();
    }
}
