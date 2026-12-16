<?php

namespace Tests\Feature;

use App\Models\PhoneScanEvent;
use App\Models\PhoneScanSession;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PhoneScanSessionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    private function addOwner(Tenant $tenant): User
    {
        $user = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $user->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $user->assignRole('business-owner', $tenant->id);

        return $user;
    }

    private function asTenant(User $user, Tenant $tenant): static
    {
        return $this->withToken($user->createToken('test')->plainTextToken)
            ->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    public function test_tenant_can_create_poll_and_revoke_a_phone_scan_session(): void
    {
        $tenant = Tenant::create(['name' => 'Scan Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $session = $this->postJson("/api/v1/tenants/{$tenant->uuid}/scan-sessions", [
            'mode' => 'stocktake',
            'label' => 'Aisle count',
        ])
            ->assertCreated()
            ->assertJsonPath('data.mode', 'stocktake')
            ->assertJsonPath('data.label', 'Aisle count')
            ->assertJsonPath('data.active', true)
            ->json('data');

        $this->assertNotEmpty($session['token']);

        // Public phone submits a scan against the token.
        $this->postJson("/api/v1/public/scan-sessions/{$session['token']}/scans", [
            'barcode' => '6291000000017',
        ])->assertCreated()->assertJsonPath('data.received', true);

        // Till polls events after id 0.
        $events = $this->getJson(
            "/api/v1/tenants/{$tenant->uuid}/scan-sessions/{$session['id']}/events?after_id=0",
        )
            ->assertOk()
            ->assertJsonPath('data.active', true)
            ->json('data.events');

        $this->assertCount(1, $events);
        $this->assertSame('6291000000017', $events[0]['barcode']);

        // Incremental polling returns nothing new.
        $this->getJson(
            "/api/v1/tenants/{$tenant->uuid}/scan-sessions/{$session['id']}/events?after_id=".$events[0]['id'],
        )
            ->assertOk()
            ->assertJsonPath('data.events', []);

        // Revoking ends the session for both sides.
        $this->deleteJson("/api/v1/tenants/{$tenant->uuid}/scan-sessions/{$session['id']}")
            ->assertOk();

        $this->getJson("/api/v1/public/scan-sessions/{$session['token']}")
            ->assertStatus(410);
        $this->postJson("/api/v1/public/scan-sessions/{$session['token']}/scans", [
            'barcode' => '6291000000018',
        ])->assertStatus(410);
    }

    public function test_public_session_info_and_expired_session_are_rejected(): void
    {
        $tenant = Tenant::create(['name' => 'Scan Shop Two', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $session = $this->postJson("/api/v1/tenants/{$tenant->uuid}/scan-sessions", [])
            ->assertCreated()
            ->json('data');

        $this->getJson("/api/v1/public/scan-sessions/{$session['token']}")
            ->assertOk()
            ->assertJsonPath('data.business', 'Scan Shop Two')
            ->assertJsonPath('data.mode', 'pos')
            ->assertJsonPath('data.active', true);

        $this->getJson('/api/v1/public/scan-sessions/not-a-real-token')
            ->assertStatus(404);

        PhoneScanSession::query()->where('uuid', $session['id'])->update([
            'expires_at' => now()->subMinute(),
        ]);

        $this->getJson("/api/v1/public/scan-sessions/{$session['token']}")
            ->assertStatus(410);
    }

    public function test_scan_events_cannot_be_read_across_tenants(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $ownerA = $this->addOwner($tenantA);
        $ownerB = $this->addOwner($tenantB);

        $session = PhoneScanSession::query()->create([
            'tenant_id' => $tenantA->id,
            'user_id' => $ownerA->id,
            'token' => 'token-a',
            'mode' => 'pos',
            'expires_at' => now()->addHours(4),
        ]);

        // Tenant B cannot read tenant A's session events.
        $this->asTenant($ownerB, $tenantB)
            ->getJson("/api/v1/tenants/{$tenantB->uuid}/scan-sessions/{$session->uuid}/events")
            ->assertNotFound();

        $this->assertSame(0, PhoneScanEvent::query()->count());
    }
}
