<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\Notification;
use App\Models\PosFraudIncident;
use App\Models\PosTerminal;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use App\Services\Pos\PosFraudDetectionService;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class PosFraudTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
        Cache::flush();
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
     * @return array{tenant: Tenant, owner: User, terminal: array<string, mixed>, cheap: string, pricey: string}
     */
    private function posReadyTenant(): array
    {
        $tenant = Tenant::create(['name' => 'Fraud Retail', 'status' => 'active', 'timezone' => 'UTC']);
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

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $cheap = $this->createPricedVariant($tenant, $owner, 'Sugar 1kg', 'SUG-1KG', 120);
        $pricey = $this->createPricedVariant($tenant, $owner, 'TV 55 inch', 'TV-55', 60000);

        return ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'cheap' => $cheap, 'pricey' => $pricey];
    }

    private function createPricedVariant(Tenant $tenant, User $owner, string $name, string $sku, float $price): string
    {
        $product = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => $name,
                'sku' => $sku,
                'base_unit' => 'piece',
                'cost_price' => 100,
            ])
            ->assertCreated()
            ->json('data');
        $variantId = $product['variants'][0]['id'];
        ProductVariant::where('uuid', $variantId)->firstOrFail()
            ->update(['attributes' => ['retail_price' => $price]]);

        return $variantId;
    }

    private function openShift(Tenant $tenant, User $user, array $terminal, float $float = 1000): array
    {
        return $this->as($user, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [
                'opening_float' => $float,
            ])
            ->assertCreated()
            ->json('data');
    }

    private function sell(Tenant $tenant, User $user, array $terminal, string $variantId, array $extra = []): array
    {
        return $this->as($user, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", array_merge([
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ], $extra))
            ->assertCreated()
            ->json('data');
    }

    public function test_high_value_cash_sale_creates_incident_and_notifies_admins(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'pricey' => $pricey] = $this->posReadyTenant();
        $this->openShift($tenant, $owner, $terminal);

        $sale = $this->sell($tenant, $owner, $terminal, $pricey, [
            'payment_method' => 'cash',
            'cash_tendered' => 60000,
        ]);

        $this->assertDatabaseHas('pos_fraud_incidents', [
            'tenant_id' => $tenant->id,
            'rule_key' => 'high_value_cash_sale',
            'severity' => 'medium',
            'status' => 'open',
        ]);
        $this->assertDatabaseHas('notifications', [
            'user_id' => $owner->id,
            'tenant_id' => $tenant->id,
            'type' => 'pos_fraud',
        ]);

        // No customer attached — the low-severity rule fires silently (recorded,
        // but it must not alert admins on its own).
        $low = PosFraudIncident::where('tenant_id', $tenant->id)
            ->where('rule_key', 'unidentified_large_sale')
            ->firstOrFail();
        $this->assertSame('low', $low->severity);
        $this->assertStringContainsString($sale['reference'], (string) $low->references['sale']['reference']);
    }

    public function test_small_cash_sale_raises_no_incident(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'cheap' => $cheap] = $this->posReadyTenant();
        $this->openShift($tenant, $owner, $terminal);
        $this->sell($tenant, $owner, $terminal, $cheap, ['payment_method' => 'cash', 'cash_tendered' => 200]);

        $this->assertSame(0, PosFraudIncident::where('tenant_id', $tenant->id)->count());
        $this->assertSame(0, Notification::where('type', 'pos_fraud')->count());
    }

    public function test_cash_refund_against_mpesa_sale_flags_high_severity_mismatch(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'cheap' => $cheap] = $this->posReadyTenant();
        $this->openShift($tenant, $owner, $terminal);

        $sale = $this->sell($tenant, $owner, $terminal, $cheap, ['payment_method' => 'mpesa']);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/returns", [
                'sale_id' => $sale['id'],
                'refund_method' => 'cash',
                'reason' => 'Customer changed mind',
                'items' => [['sale_item_id' => $sale['items'][0]['id'], 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->assertDatabaseHas('pos_fraud_incidents', [
            'tenant_id' => $tenant->id,
            'rule_key' => 'refund_method_mismatch',
            'severity' => 'high',
        ]);
        // The same-day full return by the selling cashier is also flagged.
        $this->assertDatabaseHas('pos_fraud_incidents', [
            'tenant_id' => $tenant->id,
            'rule_key' => 'same_day_full_return',
            'severity' => 'medium',
        ]);
        $this->assertGreaterThanOrEqual(1, Notification::where('type', 'pos_fraud')
            ->where('tenant_id', $tenant->id)->count());
    }

    public function test_shift_cash_shortage_creates_high_severity_incident(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'cheap' => $cheap] = $this->posReadyTenant();
        $this->openShift($tenant, $owner, $terminal, 1000);
        $this->sell($tenant, $owner, $terminal, $cheap, ['payment_method' => 'cash', 'cash_tendered' => 200]);

        // Expected drawer: 1000 float + 120 sale = 1120. Counted 100 → -1020.
        $shifts = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts")
            ->assertOk()
            ->json('data');
        $shiftId = $shifts[0]['id'];

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/shifts/{$shiftId}/close", [
                'actual_cash' => 100,
            ])
            ->assertOk();

        $incident = PosFraudIncident::where('tenant_id', $tenant->id)
            ->where('rule_key', 'cash_shortage')
            ->firstOrFail();
        $this->assertSame('high', $incident->severity);
        $this->assertEqualsWithDelta(-1020.0, (float) $incident->details['cash_variance'], 0.01);
    }

    public function test_fraud_endpoints_require_pos_manage_and_support_full_workflow(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'pricey' => $pricey] = $this->posReadyTenant();
        $cashier = $this->memberOf($tenant, 'pos-cashier');
        $this->openShift($tenant, $owner, $terminal);
        $this->sell($tenant, $owner, $terminal, $pricey, ['payment_method' => 'cash', 'cash_tendered' => 60000]);

        $incidentId = PosFraudIncident::where('tenant_id', $tenant->id)->value('uuid');

        // Cashiers cannot see or action fraud incidents.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents")
            ->assertForbidden();

        // Owner lists incidents with summary + rule catalogue.
        $response = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents?status=open")
            ->assertOk()
            ->assertJsonPath('meta.summary.open', fn ($v) => $v >= 1)
            ->assertJsonPath('meta.rules.high_value_cash_sale', 'High-value cash sale');

        $ids = collect($response->json('data'))->pluck('id');
        $this->assertContains($incidentId, $ids);

        // Severity filter narrows results.
        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents?severity=critical")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // Acknowledge → resolve with note.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents/{$incidentId}/acknowledge")
            ->assertOk()
            ->assertJsonPath('data.status', 'acknowledged')
            ->assertJsonPath('data.acknowledged_by', $owner->name);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents/{$incidentId}/resolve", [
                'note' => 'Verified with customer receipt.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'resolved')
            ->assertJsonPath('data.resolution_note', 'Verified with customer receipt.');

        // Dismiss works on a separate incident.
        $otherId = PosFraudIncident::where('tenant_id', $tenant->id)
            ->where('rule_key', 'unidentified_large_sale')
            ->value('uuid');
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/fraud-incidents/{$otherId}/dismiss", [
                'note' => 'Legitimate wholesale buyer.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'dismissed');
    }

    public function test_repeat_occurrences_dedupe_into_one_incident(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->posReadyTenant();
        $terminal = PosTerminal::where('tenant_id', $tenant->id)->firstOrFail();

        $fraud = app(PosFraudDetectionService::class);
        for ($i = 0; $i < 3; $i++) {
            $fraud->afterOperatingHoursBlock(
                $tenant,
                'complete a sale',
                $owner,
                $terminal,
                'POS is closed',
            );
        }

        $incident = PosFraudIncident::where('tenant_id', $tenant->id)
            ->where('rule_key', 'after_hours_attempt')
            ->firstOrFail();
        $this->assertSame(3, $incident->occurrence_count);
        $this->assertSame(1, PosFraudIncident::where('tenant_id', $tenant->id)->count());
        // Medium severity notifies once on creation, not per occurrence.
        $this->assertSame(1, Notification::where('type', 'pos_fraud')->count());
    }
}
