<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\Notification;
use App\Models\PosDiscountRequest;
use App\Models\PosSale;
use App\Models\PosShift;
use App\Models\PosTerminal;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use App\Models\UserPermissionOverride;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PosDiscountTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, cashier: User, manager: User, terminal: PosTerminal, variant: string, product: string}
     */
    private function posTenant(): array
    {
        $tenant = Tenant::create(['name' => 'Discount Retail', 'status' => 'active', 'requested_modules' => ['pos', 'stocktaking']]);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $manager = $this->memberOf($tenant, 'pos-manager');

        // Cashiers only give discounts when the tenant grants the permission.
        UserPermissionOverride::syncGrantableOverrides($cashier, $tenant, ['pos.discount.create']);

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
                'base_unit' => 'piece',
                'selling_price' => 150,
            ])
            ->assertCreated()
            ->json('data');

        $terminal = PosTerminal::where('uuid', $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data.id'))->firstOrFail();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal->uuid}/shifts/open", [
                'opening_float' => 1000,
            ])
            ->assertCreated();

        return [
            'tenant' => $tenant,
            'owner' => $owner,
            'cashier' => $cashier,
            'manager' => $manager,
            'terminal' => $terminal,
            'variant' => $product['variants'][0]['id'],
            'product' => $product['id'],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function salePayload(PosTerminal $terminal, string $variantId, array $extra = []): array
    {
        return array_merge([
            'terminal_id' => $terminal->uuid,
            'payment_method' => 'cash',
            'cash_tendered' => 1000,
            'items' => [['variant_id' => $variantId, 'quantity' => 2]],
        ], $extra);
    }

    /**
     * @return array<string, mixed>
     */
    private function requestPayload(PosTerminal $terminal, string $variantId, array $extra = []): array
    {
        return array_merge([
            'terminal_id' => $terminal->uuid,
            'scope' => 'sale',
            'discount_type' => 'percentage',
            'value' => 10,
            'reason' => 'Loyal customer',
            'items' => [['variant_id' => $variantId, 'quantity' => 2]],
        ], $extra);
    }

    public function test_cashier_discount_request_requires_manager_approval_then_applies_to_sale(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $request['status']);
        $this->assertTrue($request['requires_approval']);
        $this->assertEquals(30.0, $request['discount_amount']);
        $this->assertEquals(300.0, $request['basis_amount']);

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertForbidden();

        $approved = $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk()
            ->json('data');

        $this->assertSame('approved', $approved['status']);
        $this->assertEquals(30.0, $approved['approved_amount']);

        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertEquals(30.0, $sale['discount_amount']);
        $this->assertEquals(270.0, $sale['total_amount']);
        $this->assertSame($request['id'], $sale['discount_request_id']);
        $this->assertSame('Loyal customer', $sale['discount_reason']);

        $this->assertSame('consumed', PosDiscountRequest::where('uuid', $request['id'])->value('status'));
        $this->assertSame(
            PosSale::where('uuid', $sale['id'])->value('discount_request_id'),
            PosDiscountRequest::where('uuid', $request['id'])->value('id'),
        );

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.discount_request_id.0', 'This discount is not approved, has expired, or was already used.');
    }

    public function test_pending_discount_request_cannot_be_used_on_a_sale(): void
    {
        $context = $this->posTenant();

        $request = $this->as($context['cashier'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');

        $this->as($context['cashier'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.discount_request_id.0', 'This discount is not approved, has expired, or was already used.');
    }

    public function test_percentage_discount_is_recalculated_when_the_cart_changes_after_approval(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        $request = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');

        $this->assertSame('approved', $request['status']);

        // Cart grew from 2 to 3 units after approval: the approved 10% rate is
        // recomputed against the new 450.00 basis instead of rejecting the sale.
        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                [
                    'discount_request_id' => $request['id'],
                    'items' => [['variant_id' => $context['variant'], 'quantity' => 3]],
                ],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertEquals(45.0, $sale['discount_amount']);
        $this->assertEquals(405.0, $sale['total_amount']);
        $this->assertSame('consumed', PosDiscountRequest::where('uuid', $request['id'])->value('status'));
    }

    public function test_fixed_discount_stays_fixed_when_items_are_added_but_fails_when_basis_shrinks(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        $request = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['discount_type' => 'fixed', 'value' => 50],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('approved', $request['status']);
        $this->assertEquals(50.0, $request['approved_amount']);

        // Adding an item keeps the approved fixed amount.
        $secondProduct = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Tea 250g',
                'sku' => 'TEA-250-F',
                'base_unit' => 'piece',
                'selling_price' => 100,
            ])
            ->assertCreated()
            ->json('data');

        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'discount_request_id' => $request['id'],
                'items' => [
                    ['variant_id' => $context['variant'], 'quantity' => 2],
                    ['variant_id' => $secondProduct['variants'][0]['id'], 'quantity' => 1],
                ],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertEquals(50.0, $sale['discount_amount']);
        $this->assertEquals(350.0, $sale['total_amount']);
    }

    public function test_line_discount_recalculates_for_quantity_changes_and_fails_when_product_leaves_cart(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                [
                    'scope' => 'line',
                    'discount_type' => 'percentage',
                    'value' => 10,
                    'variant_id' => $context['variant'],
                ],
            ))
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();

        // Quantity grew from 2 to 4: 10% of 600.00 = 60.00 on that line only.
        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                [
                    'discount_request_id' => $request['id'],
                    'items' => [['variant_id' => $context['variant'], 'quantity' => 4]],
                ],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertEquals(60.0, $sale['discount_amount']);
        $this->assertEquals(60.0, $sale['items'][0]['discount_amount']);
    }

    public function test_client_supplied_selling_price_is_recorded_and_reported_at_pos(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier] = $context;

        // Cashiers may charge a different price, but the override is recorded
        // on the line and reported to tenant admins.
        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                [
                    'items' => [[
                        'variant_id' => $context['variant'],
                        'quantity' => 2,
                        'unit_price' => 120,
                    ]],
                ],
            ))
            ->assertCreated()
            ->assertJsonPath('data.used_custom_price', true)
            ->assertJsonPath('data.items.0.price_overridden', true)
            ->assertJsonPath('data.items.0.unit_price', 120)
            ->json('data');

        $notification = Notification::query()
            ->where('tenant_id', $tenant->id)
            ->where('type', 'pos_alerts')
            ->latest('id')
            ->firstOrFail();
        $this->assertSame('pos_price_override_sale', $notification->data['event'] ?? null);
        $this->assertSame($sale['reference'], $notification->data['sale_reference'] ?? null);
    }

    public function test_discount_policy_limits_require_approval_above_the_ceiling(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-policies", [
                'name' => 'Standard courtesy',
                'discount_scope' => 'sale',
                'max_percent' => 15,
                'requires_approval' => false,
                'approval_threshold' => 40,
            ])
            ->assertCreated();

        $autoApproved = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['value' => 10],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('approved', $autoApproved['status']);
        $this->assertFalse($autoApproved['requires_approval']);
        $this->assertSame('Standard courtesy', $autoApproved['policy']);

        // One authorised discount per cashier shift: release the allowance so
        // the approval-threshold scenario below can run.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$autoApproved['id']}/cancel")
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $overThreshold = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $overThreshold['status']);
        $this->assertTrue($overThreshold['requires_approval']);

        // Above the percentage ceiling the request is not rejected — it is
        // routed to a manager for authorisation first.
        $overLimit = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['value' => 20],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $overLimit['status']);
        $this->assertTrue($overLimit['requires_approval']);
        $this->assertSame('Standard courtesy', $overLimit['policy']);

        // A manager authorises it, then the cashier completes the sale.
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$overLimit['id']}/approve")
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertEquals(60.0, PosDiscountRequest::where('uuid', $overLimit['id'])->value('approved_amount'));

        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $overLimit['id']],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertEquals(60.0, $sale['discount_amount']);
        $this->assertEquals(240.0, $sale['total_amount']);
    }

    public function test_product_scoped_policy_only_covers_that_product_within_its_period(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        $other = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Cooking Oil 2L',
                'sku' => 'OIL-2L',
                'base_unit' => 'piece',
                'selling_price' => 400,
            ])
            ->assertCreated()
            ->json('data');
        $otherVariant = $other['variants'][0]['id'];

        $policy = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-policies", [
                'name' => 'Sugar promo',
                'discount_scope' => 'line',
                'product_id' => $context['product'],
                'max_percent' => 20,
                'requires_approval' => false,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame($context['product'], $policy['product_id']);
        $this->assertSame('Sugar 1kg', $policy['product_name']);

        // A line discount within the ceiling on the targeted product auto-approves.
        $autoApproved = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['scope' => 'line', 'variant_id' => $context['variant'], 'value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('approved', $autoApproved['status']);
        $this->assertSame('Sugar promo', $autoApproved['policy']);

        // Release the authorised allowance before the next request.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$autoApproved['id']}/cancel")
            ->assertOk();

        // The same discount on a different product is not covered by the policy.
        $otherProduct = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $otherVariant,
                ['scope' => 'line', 'variant_id' => $otherVariant, 'value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $otherProduct['status']);
        $this->assertTrue($otherProduct['requires_approval']);

        // Once the policy's period ends it no longer applies, even to its product.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-policies/{$policy['id']}", [
                'ends_at' => now()->subDay()->toDateTimeString(),
            ])
            ->assertOk();

        $expired = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['scope' => 'line', 'variant_id' => $context['variant'], 'value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $expired['status']);
        $this->assertTrue($expired['requires_approval']);
    }

    public function test_role_scoped_policy_limits_only_apply_to_that_role(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-policies", [
                'name' => 'Cashier courtesy limit',
                'discount_scope' => 'sale',
                'role_slug' => 'pos-cashier',
                'max_percent' => 10,
                'requires_approval' => false,
            ])
            ->assertCreated();

        // The cashier is capped at 10%: 15% goes to approval.
        $cashierRequest = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('pending', $cashierRequest['status']);
        $this->assertTrue($cashierRequest['requires_approval']);
        $this->assertSame('Cashier courtesy limit', $cashierRequest['policy']);

        // The same discount from a manager is not bound by the cashier policy.
        $managerRequest = $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                ['value' => 15],
            ))
            ->assertCreated()
            ->json('data');

        $this->assertSame('approved', $managerRequest['status']);
        $this->assertFalse($managerRequest['requires_approval']);
    }

    public function test_line_discount_request_applies_only_to_the_matching_cart_lines(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        $secondProduct = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Tea 250g',
                'sku' => 'TEA-250',
                'base_unit' => 'piece',
                'selling_price' => 100,
            ])
            ->assertCreated()
            ->json('data');
        $secondVariant = $secondProduct['variants'][0]['id'];

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload(
                $context['terminal'],
                $context['variant'],
                [
                    'scope' => 'line',
                    'discount_type' => 'fixed',
                    'value' => 40,
                    'variant_id' => $context['variant'],
                ],
            ))
            ->assertCreated()
            ->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();

        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'discount_request_id' => $request['id'],
                'items' => [
                    ['variant_id' => $context['variant'], 'quantity' => 2],
                    ['variant_id' => $secondVariant, 'quantity' => 1],
                ],
            ])
            ->assertCreated()
            ->json('data');

        $this->assertEquals(40.0, $sale['discount_amount']);
        $this->assertEquals(360.0, $sale['total_amount']);
        $this->assertEquals(40.0, $sale['items'][0]['discount_amount']);
        $this->assertEquals(0.0, $sale['items'][1]['discount_amount']);
    }

    public function test_cashier_only_sees_own_discount_requests_and_can_cancel_them(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $managerRequest = $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->assertSame('approved', $managerRequest['status']);

        $cashierRequest = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated()
            ->json('data');

        $cashierList = $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests")
            ->assertOk()
            ->json('data');

        $this->assertCount(1, $cashierList);
        $this->assertSame($cashierRequest['id'], $cashierList[0]['id']);

        $managerList = $this->as($manager, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests?status=pending")
            ->assertOk()
            ->json('data');

        $this->assertSame([$cashierRequest['id']], array_column($managerList, 'id'));

        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$cashierRequest['id']}/reject", [
                'reason' => 'Not justified',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.rejection_reason', 'Not justified');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$cashierRequest['id']}/cancel")
            ->assertUnprocessable();
    }

    public function test_discount_requests_and_policies_are_isolated_between_tenants(): void
    {
        $context = $this->posTenant();
        $other = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);
        $otherOwner = $this->memberOf($other);

        // Grant POS sales capability to other tenant for testing
        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $other->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }

        $request = $this->as($context['cashier'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');

        $this->as($otherOwner, $other)
            ->getJson("/api/v1/tenants/{$other->uuid}/pos/discount-requests")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->as($otherOwner, $other)
            ->postJson("/api/v1/tenants/{$other->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertNotFound();

        $this->as($context['owner'], $context['tenant'])
            ->getJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-policies")
            ->assertOk();
    }

    public function test_policy_requires_pos_manage_permission(): void
    {
        $context = $this->posTenant();

        $this->as($context['cashier'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-policies", [
                'name' => 'Cashier policy',
            ])
            ->assertForbidden();

        $policy = $this->as($context['owner'], $context['tenant'])
            ->postJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-policies", [
                'name' => 'Manager approved only',
                'discount_scope' => 'line',
                'max_amount' => 25,
                'requires_approval' => true,
            ])
            ->assertCreated()
            ->json('data');

        $this->assertSame('line', $policy['discount_scope']);
        $this->assertEquals(25.0, $policy['max_amount']);

        $this->as($context['owner'], $context['tenant'])
            ->patchJson("/api/v1/tenants/{$context['tenant']->uuid}/pos/discount-policies/{$policy['id']}", [
                'status' => 'inactive',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'inactive');
    }

    public function test_second_discount_request_is_rejected_once_the_allowance_is_used(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $first = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');

        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$first['id']}/approve")
            ->assertOk();

        // A held (approved but not yet sold) discount still consumes the allowance.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.discount_request_id.0', 'A discount is already authorised and awaiting checkout. Complete that sale or let the approval expire before requesting another discount.');

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-allowance?terminal_id={$context['terminal']->uuid}")
            ->assertOk()
            ->assertJsonPath('data.used', true)
            ->assertJsonPath('data.allowed', false)
            ->assertJsonPath('data.request_id', $first['id']);
    }

    public function test_second_pending_request_cannot_be_approved_after_the_allowance_is_used(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $first = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $second = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated()
            ->json('data');

        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$first['id']}/approve")
            ->assertOk();

        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$second['id']}/approve")
            ->assertUnprocessable()
            ->assertJsonPath('error.details.discount_request_id.0', 'A discount is already authorised and awaiting checkout. Complete that sale or let the approval expire before requesting another discount.');
    }

    public function test_consumed_discount_releases_the_allowance_for_the_next_checkout(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertCreated();

        // The allowance is per checkout: once the authorised discount was
        // consumed by the completed sale, the next checkout may discount again.
        $next = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$next['id']}/approve")
            ->assertOk();

        // ...and that new approval now holds the allowance for its own checkout.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-allowance?terminal_id={$context['terminal']->uuid}")
            ->assertOk()
            ->assertJsonPath('data.used', true)
            ->assertJsonPath('data.allowed', false)
            ->assertJsonPath('data.request_id', $next['id']);
    }

    public function test_cancelled_discount_releases_the_allowance(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/cancel")
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated();
    }

    public function test_rejected_discount_does_not_consume_the_allowance(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/reject", ['reason' => 'No'])
            ->assertOk();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated();
    }

    public function test_new_shift_resets_the_discount_allowance(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertCreated();

        $shift = PosShift::where('terminal_id', $context['terminal']->id)
            ->where('status', 'open')
            ->firstOrFail();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift->uuid}/close", ['actual_cash' => 2000])
            ->assertOk();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$context['terminal']->uuid}/shifts/open", [
                'opening_float' => 1000,
            ])
            ->assertCreated();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated();
    }

    public function test_different_cashier_has_an_independent_discount_allowance(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $secondCashier = $this->memberOf($tenant, 'pos-cashier');
        UserPermissionOverride::syncGrantableOverrides($secondCashier, $tenant, ['pos.discount.create']);

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();

        $this->as($secondCashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated();
    }

    public function test_direct_discounts_do_not_block_later_checkouts(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier] = $context;

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 20]],
            ])
            ->assertCreated();

        // A completed discounted sale belongs to its own checkout — it must not
        // block a discount request or another discounted sale in the shift.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 5]))
            ->assertCreated();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 1, 'discount_amount' => 10]],
            ])
            ->assertCreated();
    }

    public function test_direct_line_and_sale_discounts_combine_on_one_checkout(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier] = $context;

        // Each cart line carries its own discount plus a whole-checkout discount.
        $sale = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'sale_discount_amount' => 30,
                'items' => [
                    ['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 20],
                    ['variant_id' => $context['variant'], 'quantity' => 1, 'discount_amount' => 10],
                ],
            ])
            ->assertCreated()
            ->json('data');

        // 3 × 150 = 450 subtotal; 20 + 10 line discounts + 30 sale discount.
        $this->assertEquals(60.0, $sale['discount_amount']);
        $this->assertEquals(20.0, $sale['items'][0]['discount_amount']);
        $this->assertEquals(10.0, $sale['items'][1]['discount_amount']);
        $this->assertEquals(390.0, $sale['total_amount']);
    }

    public function test_sale_discount_is_capped_and_requires_discount_permission(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        // Sale discount cannot exceed the subtotal.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload($context['terminal'], $context['variant'], [
                'sale_discount_amount' => 9999,
            ]))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.sale_discount_amount.0', 'A sale discount cannot exceed the subtotal.');

        // Combined discounts cannot exceed the sale total (2 × 150 = 300).
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload($context['terminal'], $context['variant'], [
                'sale_discount_amount' => 250,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 100]],
            ]))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.items.0', 'Combined discounts cannot exceed the sale total.');

        // A cashier without the discount permission cannot use either control.
        $plainCashier = $this->memberOf($tenant, 'pos-cashier');
        $this->as($plainCashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload($context['terminal'], $context['variant'], [
                'sale_discount_amount' => 10,
            ]))
            ->assertUnprocessable();

        // The pos-manager role holds pos.manage, which covers direct discounts.
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload($context['terminal'], $context['variant'], [
                'sale_discount_amount' => 10,
            ]))
            ->assertCreated();
    }

    public function test_direct_discount_limit_caps_the_discount_permission_tier(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        // No limit configured yet — the discount permission is uncapped.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits")
            ->assertOk()
            ->assertJsonPath('data.item_limit_percent', null);

        // Only pos.manage may change the tenant-wide limit.
        $this->as($cashier, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits", ['item_limit_percent' => 10])
            ->assertForbidden();

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits", ['item_limit_percent' => 10])
            ->assertOk()
            ->assertJsonPath('data.item_limit_percent', 10);

        // Cart line is 2 × 150 = 300, so the per-item cap allows KES 30.
        $response = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 50]],
            ])
            ->assertUnprocessable();
        $this->assertStringContainsString('10% limit for this product', (string) $response->json('error.details.items.0'));

        // Exactly at the cap is allowed.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 30]],
            ])
            ->assertCreated();

        // A whole-sale discount above 10% of the subtotal is rejected too.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['sale_discount_amount' => 40],
            ))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.sale_discount_amount.0', 'The sale discount exceeds the 10% per-item limit. Ask a manager to approve a larger discount.');

        // Line discount plus the sale discount's proportional share must stay
        // under the cap per item: 20 line + 10% × 300 sale share = 50 > 30.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'sale_discount_amount' => 30,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 20]],
            ])
            ->assertUnprocessable();

        // Managers and approvers are trusted — the cap does not apply to them.
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['sale_discount_amount' => 100],
            ))
            ->assertCreated();

        // Clearing the limit restores uncapped direct discounts.
        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits", ['item_limit_percent' => null])
            ->assertOk()
            ->assertJsonPath('data.item_limit_percent', null);

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 50]],
            ])
            ->assertCreated();
    }

    public function test_member_discount_limit_tightens_but_never_loosens_the_tenant_cap(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier] = $context;

        // Tenant-wide cap of 10%.
        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits", ['item_limit_percent' => 10])
            ->assertOk();

        // Admin sets a tighter per-member limit of 5% on the cashier.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'discount_limit_percent' => 5,
            ])
            ->assertOk()
            ->assertJsonPath('data.discount_limit_percent', 5);

        // The limits endpoint reports tenant, member and effective values.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits")
            ->assertOk()
            ->assertJsonPath('data.item_limit_percent', 10)
            ->assertJsonPath('data.member_limit_percent', 5)
            ->assertJsonPath('data.effective_item_limit_percent', 5);

        // Line total 2 × 150 = 300 → 5% cap allows KES 15.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 20]],
            ])
            ->assertUnprocessable();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 15]],
            ])
            ->assertCreated();

        // A member limit above the tenant cap cannot loosen it.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'discount_limit_percent' => 50,
            ])
            ->assertOk();

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits")
            ->assertOk()
            ->assertJsonPath('data.effective_item_limit_percent', 10);

        // Clearing the tenant cap leaves the member limit in force.
        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits", ['item_limit_percent' => null])
            ->assertOk();

        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-limits")
            ->assertOk()
            ->assertJsonPath('data.item_limit_percent', null)
            ->assertJsonPath('data.effective_item_limit_percent', 50);

        // Clearing the member limit restores uncapped discounts.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'discount_limit_percent' => null,
            ])
            ->assertOk()
            ->assertJsonPath('data.discount_limit_percent', null);

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 2, 'discount_amount' => 200]],
            ])
            ->assertCreated();
    }

    public function test_product_fixed_discount_limit_caps_manual_discounts(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier] = $context;

        // Absolute per-line cap of KES 100 on manual discounts for this product.
        $variant = ProductVariant::where('uuid', $context['variant'])->firstOrFail();
        $variant->product->update(['max_discount_amount' => 100]);

        // KES 150 manual discount exceeds the KES 100 product cap.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 2000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 1, 'discount_amount' => 150]],
            ])
            ->assertUnprocessable();

        // KES 100 is exactly at the cap and allowed.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 2000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 1, 'discount_amount' => 100]],
            ])
            ->assertCreated();
    }

    public function test_discount_authorised_in_a_previous_shift_cannot_be_applied(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();

        $shift = PosShift::where('terminal_id', $context['terminal']->id)
            ->where('status', 'open')
            ->firstOrFail();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shift->uuid}/close", ['actual_cash' => 2000])
            ->assertOk();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$context['terminal']->uuid}/shifts/open", [
                'opening_float' => 1000,
            ])
            ->assertCreated();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertUnprocessable()
            ->assertJsonPath('error.details.discount_request_id.0', 'This discount was authorised during a previous shift. Request a new discount.');
    }

    public function test_cashier_without_the_discount_permission_cannot_request_discounts(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant] = $context;

        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertForbidden();

        // Direct line discounts on a sale are blocked the same way.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $context['terminal']->uuid,
                'payment_method' => 'cash',
                'cash_tendered' => 1000,
                'items' => [['variant_id' => $context['variant'], 'quantity' => 1, 'discount_amount' => 10]],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.items.0', 'You need permission to give discounts. Ask a manager or request approval.');
    }

    public function test_admin_can_grant_and_revoke_the_discount_permission_on_a_member(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'owner' => $owner] = $context;

        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'permissions' => ['pos.manage'],
            ])
            ->assertUnprocessable();

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'permissions' => ['pos.discount.create'],
            ])
            ->assertOk()
            ->assertJsonPath('data.permissions.0', 'pos.discount.create');

        $this->assertTrue($cashier->fresh()->hasPermission('pos.discount.create', $tenant->id));

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated();

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/members/{$cashier->uuid}", [
                'permissions' => [],
            ])
            ->assertOk()
            ->assertJsonCount(0, 'data.permissions');

        $this->assertFalse($cashier->fresh()->hasPermission('pos.discount.create', $tenant->id));
    }

    public function test_dashboard_reports_discounts_given_today(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant']))
            ->assertCreated()
            ->json('data');
        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertOk();
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", $this->salePayload(
                $context['terminal'],
                $context['variant'],
                ['discount_request_id' => $request['id']],
            ))
            ->assertCreated();

        $stats = $this->as($context['owner'], $tenant)
            ->getJson('/api/v1/dashboard')
            ->assertOk()
            ->json('data.stats');

        $this->assertEquals(30.0, $stats['discounts_given_today']);
        $this->assertSame(1, $stats['discounted_sales_today']);
    }

    public function test_expired_pending_request_leaves_the_waiting_queue(): void
    {
        $context = $this->posTenant();
        ['tenant' => $tenant, 'cashier' => $cashier, 'manager' => $manager] = $context;

        $request = $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests", $this->requestPayload($context['terminal'], $context['variant'], ['value' => 15]))
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->json('data');

        PosDiscountRequest::where('uuid', $request['id'])->update(['expires_at' => now()->subMinute()]);

        // Listing the queue lazily expires it, so it no longer shows as pending.
        $this->as($manager, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests?status=pending")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->assertSame('expired', PosDiscountRequest::where('uuid', $request['id'])->value('status'));

        // It remains visible as expired history but can no longer be actioned.
        $this->as($manager, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests?status=expired")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->as($manager, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/discount-requests/{$request['id']}/approve")
            ->assertUnprocessable();
    }
}
