<?php

namespace Tests\Feature;

use App\Models\CatalogueSetupRequest;
use App\Models\Notification;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class CatalogueSetupRequestTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
        Storage::fake('local');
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

    private function platformAs(User $user): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();

        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function tenant(): array
    {
        $tenant = Tenant::create(['name' => 'Setup Shop', 'status' => 'active', 'timezone' => 'UTC']);

        return [$tenant, $this->memberOf($tenant)];
    }

    private function platformAdmin(): User
    {
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        return $admin;
    }

    private function submitRequest(Tenant $tenant, User $owner): string
    {
        return $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests", [
                'estimated_items' => 250,
                'notes' => 'Items list in the attached Excel sheet',
            ])
            ->assertCreated()
            ->json('data.id');
    }

    public function test_tenant_can_submit_request_with_documents(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();

        $response = $this->as($owner, $tenant)
            ->post("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests", [
                'estimated_items' => 120,
                'notes' => 'Price list attached',
                'files' => [
                    UploadedFile::fake()->create('items.xlsx', 80, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
                    UploadedFile::fake()->image('shelf.jpg'),
                ],
            ])
            ->assertCreated();

        $id = $response->json('data.id');
        $this->assertSame('submitted', $response->json('data.status'));
        $this->assertCount(2, $response->json('data.documents'));

        $request = CatalogueSetupRequest::where('uuid', $id)->firstOrFail();
        $this->assertSame($tenant->id, $request->tenant_id);
        $this->assertSame(120, $request->estimated_items);
        $this->assertSame(2, $request->documents()->count());

        // Platform admins are notified.
        $this->assertSame(1, Notification::where('user_id', $admin->id)->where('type', 'catalogue_setup_request')->count());

        // Tenant can list and see their own request.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests")
            ->assertOk()
            ->assertJsonCount(1, 'data');
    }

    public function test_submit_requires_catalogue_import_permission(): void
    {
        [$tenant] = $this->tenant();
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests", [])
            ->assertForbidden();
    }

    public function test_full_quote_payment_lifecycle(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();
        $id = $this->submitRequest($tenant, $owner);
        $uuid = CatalogueSetupRequest::where('uuid', $id)->firstOrFail()->uuid;

        // Invalid transition: cannot accept a quote that was never issued.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests/{$uuid}/accept-quote")
            ->assertUnprocessable();

        // Admin issues a quote with price + estimated setup hours.
        $this->platformAs($admin)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$uuid}/quote", [
                'price' => 15000,
                'setup_hours' => 8,
                'note' => 'Based on ~250 items',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'quoted')
            ->assertJsonPath('data.quoted_price', 15000)
            ->assertJsonPath('data.quoted_setup_hours', 8);

        // Tenant sees the quote and accepts it.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests/{$uuid}/accept-quote")
            ->assertOk()
            ->assertJsonPath('data.status', 'awaiting_payment');

        // Tenant submits payment details.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests/{$uuid}/payment", [
                'method' => 'mpesa',
                'reference' => 'QGH7X2KLMN',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'payment_submitted')
            ->assertJsonPath('data.payment_reference', 'QGH7X2KLMN');

        // Admin confirms payment, then works the request through.
        $this->platformAs($admin)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$uuid}/mark-paid")
            ->assertOk()
            ->assertJsonPath('data.status', 'paid');
        $this->platformAs($admin)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$uuid}/start")
            ->assertOk()
            ->assertJsonPath('data.status', 'in_progress');
        $this->platformAs($admin)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$uuid}/complete")
            ->assertOk()
            ->assertJsonPath('data.status', 'completed');

        $this->assertNotNull(CatalogueSetupRequest::where('uuid', $uuid)->firstOrFail()->completed_at);

        // Tenant was notified at each stage.
        $types = Notification::where('user_id', $owner->id)->pluck('type')->all();
        $this->assertContains('catalogue_setup_quote', $types);
        $this->assertContains('catalogue_setup_paid', $types);
        $this->assertContains('catalogue_setup_completed', $types);
    }

    public function test_reject_and_cancel_flows(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();

        $rejectedId = $this->submitRequest($tenant, $owner);
        $rejected = CatalogueSetupRequest::where('uuid', $rejectedId)->firstOrFail();
        $this->platformAs($admin)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$rejected->uuid}/reject", ['reason' => 'Documents unreadable'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.rejection_reason', 'Documents unreadable');

        // Cannot pay a rejected request.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests/{$rejected->uuid}/payment", ['method' => 'mpesa'])
            ->assertUnprocessable();

        $cancelId = $this->submitRequest($tenant, $owner);
        $cancelled = CatalogueSetupRequest::where('uuid', $cancelId)->firstOrFail();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue-setup-requests/{$cancelled->uuid}/cancel")
            ->assertOk()
            ->assertJsonPath('data.status', 'cancelled');
    }

    public function test_tenant_cannot_access_other_tenants_request_or_documents(): void
    {
        [$tenantA, $ownerA] = $this->tenant();
        $tenantB = Tenant::create(['name' => 'Other Shop', 'status' => 'active', 'timezone' => 'UTC']);
        $ownerB = $this->memberOf($tenantB);

        $id = $this->as($ownerA, $tenantA)
            ->post("/api/v1/tenants/{$tenantA->uuid}/catalogue-setup-requests", [
                'files' => [UploadedFile::fake()->create('items.csv', 10, 'text/csv')],
            ])
            ->assertCreated()
            ->json('data.id');
        $request = CatalogueSetupRequest::where('uuid', $id)->firstOrFail();
        $document = $request->documents()->first();
        $this->assertNotNull($document);

        $this->as($ownerB, $tenantB)
            ->getJson("/api/v1/tenants/{$tenantB->uuid}/catalogue-setup-requests/{$request->uuid}")
            ->assertNotFound();
        $this->as($ownerB, $tenantB)
            ->get("/api/v1/tenants/{$tenantB->uuid}/catalogue-setup-requests/{$request->uuid}/documents/{$document->uuid}/download")
            ->assertNotFound();
    }

    public function test_platform_list_filters_and_shows_tenant(): void
    {
        [$tenant, $owner] = $this->tenant();
        $admin = $this->platformAdmin();
        $this->submitRequest($tenant, $owner);

        $response = $this->platformAs($admin)
            ->getJson('/api/v1/platform/catalogue-setup-requests?status=submitted&search=Setup')
            ->assertOk();

        $this->assertSame(1, $response->json('meta.total'));
        $this->assertSame('Setup Shop', $response->json('data.0.tenant'));
        $this->assertSame('submitted', $response->json('data.0.status'));
    }

    public function test_viewer_without_update_permission_cannot_quote(): void
    {
        [$tenant, $owner] = $this->tenant();
        $id = $this->submitRequest($tenant, $owner);
        $uuid = CatalogueSetupRequest::where('uuid', $id)->firstOrFail()->uuid;

        $viewer = User::factory()->create();
        $viewer->assignRole('platform-owner'); // tenant.view but not tenant.update

        $this->platformAs($viewer)
            ->getJson('/api/v1/platform/catalogue-setup-requests')
            ->assertOk();
        $this->platformAs($viewer)
            ->postJson("/api/v1/platform/catalogue-setup-requests/{$uuid}/quote", ['price' => 1000, 'setup_hours' => 2])
            ->assertForbidden();
    }
}
