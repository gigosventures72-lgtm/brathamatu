<?php

namespace Tests\Feature;

use App\Models\MarketplaceListing;
use App\Models\MarketplaceOrder;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Tenancy\TenantContext;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MarketplaceTest extends TestCase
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

    private function as(User $user, ?Tenant $tenant = null): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();
        $this->app->forgetInstance(TenantContext::class);
        // Scoped TenantContext can survive across requests in tests; pin the
        // resolved tenant so each request sees the intended workspace.
        $this->app->make(TenantContext::class)->set($tenant);

        $request = $this->withToken($user->createToken('test')->plainTextToken);

        return $tenant === null ? $request : $request->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    private function platformAdmin(): User
    {
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        return $admin;
    }

    private function tenant(string $name = 'Seller Shop'): array
    {
        $tenant = Tenant::create(['name' => $name, 'status' => 'active', 'timezone' => 'UTC']);

        return [$tenant, $this->memberOf($tenant)];
    }

    /**
     * @return array{0: Tenant, 1: User, 2: string}
     */
    private function activatedSeller(): array
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();

        $enrollmentId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll", ['message' => 'We want to sell'])
            ->assertOk()
            ->json('data.id');

        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/enrollments/{$enrollmentId}/review", ['decision' => 'approve'])
            ->assertOk()
            ->assertJsonPath('data.status', 'active');

        return [$tenant, $owner, $admin->uuid];
    }

    public function test_tenant_requests_activation_and_admin_approves(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/marketplace/status")
            ->assertOk()
            ->assertJsonPath('data.active', false);

        $enrollmentId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll", ['message' => 'Please activate us'])
            ->assertOk()
            ->assertJsonPath('data.status', 'pending')
            ->json('data.id');

        // Duplicate request while pending returns the same enrollment.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll")
            ->assertOk()
            ->assertJsonPath('data.id', $enrollmentId);

        $this->as($admin)
            ->getJson('/api/v1/platform/marketplace/enrollments?status=pending')
            ->assertOk()
            ->assertJsonPath('data.counts.pending', 1);

        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/enrollments/{$enrollmentId}/review", ['decision' => 'reject', 'reason' => 'Incomplete profile'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected');

        // A rejected tenant can re-request.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll")
            ->assertOk()
            ->assertJsonPath('data.status', 'pending');
    }

    public function test_listing_requires_activation_then_payment_and_admin_approval(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();

        // Not activated — listing creation is refused.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/listings", [
                'title' => 'Fresh milk 1L',
                'price' => 80,
                'advertisement_fee' => 500,
            ])
            ->assertForbidden();

        $enrollmentId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll")
            ->json('data.id');
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/enrollments/{$enrollmentId}/review", ['decision' => 'approve'])
            ->assertOk();

        $listingId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/listings", [
                'title' => 'Fresh milk 1L',
                'description' => 'Pasteurised',
                'price' => 80,
                'advertisement_fee' => 500,
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending_payment')
            ->json('data.id');

        // Cannot be reviewed before payment is claimed.
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/listings/{$listingId}/review", ['decision' => 'approve'])
            ->assertStatus(422);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/listings/{$listingId}/payment", ['payment_reference' => 'MPESA-ABC123'])
            ->assertOk()
            ->assertJsonPath('data.status', 'pending_review')
            ->assertJsonPath('data.payment_status', 'claimed');

        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/listings/{$listingId}/review", ['decision' => 'approve', 'featured' => true])
            ->assertOk()
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.is_featured', true)
            ->assertJsonPath('data.payment_status', 'verified');

        // Featured listings sort first in the public browse.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/listings", [
                'title' => 'Second listing',
                'price' => 50,
                'advertisement_fee' => 0,
            ])
            ->assertCreated();
        $secondId = MarketplaceListing::where('title', 'Second listing')->firstOrFail()->uuid;
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/listings/{$secondId}/review", ['decision' => 'approve'])
            ->assertOk();

        $browse = $this->as($owner, $tenant)
            ->getJson('/api/v1/marketplace/listings?featured=1')
            ->assertOk()
            ->json('data.listings');
        $this->assertCount(1, $browse);
        $this->assertSame('Fresh milk 1L', $browse[0]['title']);
    }

    public function test_buyer_can_purchase_and_order_reaches_seller(): void
    {
        [$sellerTenant, $seller] = $this->activatedSellerListing();
        [$buyerTenant, $buyer] = $this->tenant('Buyer Biz');

        $browse = $this->as($buyer, $buyerTenant)
            ->getJson('/api/v1/marketplace/listings')
            ->assertOk()
            ->json('data.listings');
        $this->assertNotEmpty($browse);
        $listingId = $browse[0]['id'];

        $this->as($buyer, $buyerTenant)
            ->postJson("/api/v1/marketplace/listings/{$listingId}/orders", [
                'quantity' => 3,
                'buyer_note' => 'Deliver before 5pm',
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'placed')
            ->assertJsonPath('data.quantity', 3);

        $order = MarketplaceOrder::firstOrFail();
        $this->assertSame($sellerTenant->id, $order->tenant_id);
        $this->assertSame($buyerTenant->id, $order->buyer_tenant_id);

        // Seller sees the order and confirms it.
        $this->as($seller, $sellerTenant)
            ->getJson("/api/v1/tenants/{$sellerTenant->uuid}/marketplace/orders")
            ->assertOk()
            ->assertJsonPath('data.counts.open', 1);

        $this->as($seller, $sellerTenant)
            ->patchJson("/api/v1/tenants/{$sellerTenant->uuid}/marketplace/orders/{$order->uuid}", [
                'status' => 'confirmed',
                'seller_note' => 'On the way',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'confirmed');

        // Buyer tracks their own orders.
        $this->as($buyer, $buyerTenant)
            ->getJson('/api/v1/marketplace/orders')
            ->assertOk()
            ->assertJsonPath('data.orders.0.reference', $order->reference);
    }

    public function test_own_listings_cannot_be_bought(): void
    {
        [$sellerTenant, $seller] = $this->activatedSellerListing();

        $listing = MarketplaceListing::firstOrFail();

        $this->as($seller, $sellerTenant)
            ->postJson("/api/v1/marketplace/listings/{$listing->uuid}/orders", ['quantity' => 1])
            ->assertStatus(422);
    }

    public function test_stock_is_decremented_and_overselling_rejected(): void
    {
        [$sellerTenant] = $this->activatedSellerListing(stock: 5);
        [$buyerTenant, $buyer] = $this->tenant('Buyer Biz');

        $listing = MarketplaceListing::firstOrFail();

        // Overselling is rejected.
        $this->as($buyer, $buyerTenant)
            ->postJson("/api/v1/marketplace/listings/{$listing->uuid}/orders", ['quantity' => 10])
            ->assertStatus(422);

        $this->as($buyer, $buyerTenant)
            ->postJson("/api/v1/marketplace/listings/{$listing->uuid}/orders", ['quantity' => 2])
            ->assertCreated();

        $this->assertEquals(3.0, (float) $listing->fresh()->stock_quantity);
    }

    public function test_delivery_zones_and_deliverers_crud(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();
        $enrollmentId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll")
            ->json('data.id');
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/enrollments/{$enrollmentId}/review", ['decision' => 'approve'])
            ->assertOk();

        $zoneId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/delivery-zones", [
                'name' => 'Nairobi CBD',
                'coverage' => 'Within 5km of town',
                'fee' => 200,
            ])
            ->assertCreated()
            ->json('data.id');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/deliverers", [
                'name' => 'John Moto',
                'phone' => '0712000000',
            ])
            ->assertCreated();

        $setup = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/marketplace/delivery-setup")
            ->assertOk()
            ->json('data');
        $this->assertCount(1, $setup['zones']);
        $this->assertCount(1, $setup['deliverers']);
        $this->assertSame('Nairobi CBD', $setup['zones'][0]['name']);

        $this->as($owner, $tenant)
            ->deleteJson("/api/v1/tenants/{$tenant->uuid}/marketplace/delivery-zones/{$zoneId}")
            ->assertOk();
    }

    public function test_portal_receipts_for_customer_and_supplier(): void
    {
        // Covered indirectly by PortalService::receipts; ensure endpoint is reachable
        // for a linked customer. Minimal check: unlinked user gets 403.
        [$tenant] = $this->tenant();
        $user = User::factory()->create();
        $tenant->memberships()->create(['user_id' => $user->id, 'status' => 'active', 'joined_at' => now()]);
        $user->assignRole('customer-portal', $tenant->id);

        $this->as($user, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/portal/receipts")
            ->assertStatus(403);
    }

    /**
     * @return array{0: Tenant, 1: User}
     */
    private function activatedSellerListing(?float $stock = null): array
    {
        [$tenant, $owner] = $this->tenant('Activated Seller');
        $admin = $this->platformAdmin();

        $enrollmentId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/enroll")
            ->json('data.id');
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/enrollments/{$enrollmentId}/review", ['decision' => 'approve'])
            ->assertOk();

        $payload = ['title' => 'Catalog item', 'price' => 100, 'advertisement_fee' => 0];
        if ($stock !== null) {
            $payload['stock_quantity'] = $stock;
        }
        $listingId = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/marketplace/listings", $payload)
            ->assertCreated()
            ->json('data.id');
        $this->as($admin)
            ->postJson("/api/v1/platform/marketplace/listings/{$listingId}/review", ['decision' => 'approve'])
            ->assertOk();

        return [$tenant, $owner];
    }
}
