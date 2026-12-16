<?php

namespace Tests\Feature;

use App\Models\BusinessCapability;
use App\Models\Notification;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\TenantSetting;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\TestCase;

class PosOperatingHoursTest extends TestCase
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
     * @return array{tenant: Tenant, owner: User, terminal: array<string, mixed>, variant: string}
     */
    private function posReadyTenant(): array
    {
        $tenant = Tenant::create(['name' => 'Hours Retail', 'status' => 'active', 'timezone' => 'UTC']);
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

        return ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'variant' => $variantId];
    }

    /**
     * @return array<string, array{open: string, close: string, closed: bool}>
     */
    private function dailyHours(string $open = '08:00', string $close = '17:00'): array
    {
        $days = [];
        foreach (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as $key) {
            $days[$key] = ['open' => $open, 'close' => $close, 'closed' => false];
        }

        return $days;
    }

    private function enableHours(Tenant $tenant, User $owner, array $days, bool $enabled = true): void
    {
        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/settings/operating-hours", [
                'enabled' => $enabled,
                'days' => $days,
            ])
            ->assertOk()
            ->assertJsonPath('data.enabled', $enabled);
    }

    public function test_operating_hours_round_trip_and_status(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->posReadyTenant();
        $this->travelTo('2026-01-05 12:00:00'); // Monday noon UTC

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/settings/operating-hours")
            ->assertOk()
            ->assertJsonPath('data.enabled', false)
            ->assertJsonPath('data.status.open', true);

        $this->enableHours($tenant, $owner, $this->dailyHours());

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/settings/operating-hours")
            ->assertOk()
            ->assertJsonPath('data.enabled', true)
            ->assertJsonPath('data.days.mon.open', '08:00')
            ->assertJsonPath('data.status.open', true)
            ->assertJsonPath('data.status.timezone', 'UTC');

        TenantSetting::where('tenant_id', $tenant->id)
            ->where('key', 'pos.operating_hours')
            ->firstOrFail();
    }

    public function test_operating_hours_requires_a_trading_day_when_enabled(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->posReadyTenant();

        $closed = [];
        foreach (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as $key) {
            $closed[$key] = ['open' => '08:00', 'close' => '17:00', 'closed' => true];
        }

        $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/settings/operating-hours", [
                'enabled' => true,
                'days' => $closed,
            ])
            ->assertStatus(422);
    }

    public function test_pos_blocks_shift_and_sale_outside_hours_and_notifies_admins(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'terminal' => $terminal, 'variant' => $variantId] =
            $this->posReadyTenant();
        $this->enableHours($tenant, $owner, $this->dailyHours());

        // Monday 2026-01-05 20:00 UTC — after the 17:00 close.
        $this->travelTo('2026-01-05 20:00:00');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertStatus(422)
            ->assertJsonPath('error.details.operating_hours.0', fn ($value) => str_contains((string) $value, 'POS is closed'));

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422)
            ->assertJsonPath('error.details.operating_hours.0', fn ($value) => str_contains((string) $value, 'POS is closed'));

        $this->assertSame(1, Notification::where('user_id', $owner->id)->where('type', 'pos_hours')->count());
        $this->assertDatabaseHas('notifications', [
            'user_id' => $owner->id,
            'type' => 'pos_hours',
            'tenant_id' => $tenant->id,
        ]);

        // Throttled: a second blocked attempt inside the window does not re-notify.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertStatus(422);
        $this->assertSame(1, Notification::where('user_id', $owner->id)->where('type', 'pos_hours')->count());

        // Inside hours everything works again.
        $this->travelTo('2026-01-06 10:00:00'); // Tuesday morning
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated();
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'items' => [['variant_id' => $variantId, 'quantity' => 1]],
            ])
            ->assertCreated();
    }

    public function test_pos_terminal_payload_reports_operating_hours_status(): void
    {
        ['tenant' => $tenant, 'owner' => $owner] = $this->posReadyTenant();
        $this->enableHours($tenant, $owner, $this->dailyHours());
        $this->travelTo('2026-01-04 06:30:00'); // Sunday before opening

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals")
            ->assertOk()
            ->assertJsonPath('data.0.operating_hours.enabled', true)
            ->assertJsonPath('data.0.operating_hours.open', false)
            ->assertJsonPath('data.0.operating_hours.opens_at', '2026-01-04T08:00:00+00:00');
    }
}
