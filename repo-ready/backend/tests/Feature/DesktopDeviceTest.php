<?php

namespace Tests\Feature;

use App\Models\DesktopDevice;
use App\Models\Tenant;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

final class DesktopDeviceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_desktop_login_registers_device_and_records_only_allowlisted_telemetry(): void
    {
        $tenant = Tenant::create(['name' => 'North Shop', 'status' => 'active']);
        $user = User::factory()->create();
        $user->memberships()->create([
            'tenant_id' => $tenant->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $token = $this->withHeader('X-Tenant-Id', $tenant->uuid)
            ->postJson('/api/v1/auth/login', [
                'email' => $user->email,
                'password' => 'password',
                'device_name' => 'desktop',
                'desktop_device' => $this->desktopInfo('11111111-1111-4111-8111-111111111111'),
            ])
            ->assertOk()
            ->json('data.token');

        $device = DesktopDevice::query()->firstOrFail();
        $this->assertSame($tenant->id, $device->tenant_id);
        $this->assertSame($user->id, $device->user_id);
        $this->assertDatabaseHas('personal_access_tokens', [
            'tokenable_id' => $user->id,
            'name' => 'brathamatu-desktop:11111111-1111-4111-8111-111111111111',
        ]);

        $this->asToken($token)
            ->postJson('/api/v1/desktop-devices/telemetry', ['event' => 'sync_attempt_completed'])
            ->assertOk()
            ->assertJsonPath('data.accepted', true);
        $this->assertNotNull($device->fresh()->last_sync_at);

        $this->asToken($token)
            ->postJson('/api/v1/desktop-devices/telemetry', [
                'event' => 'update_failed',
                'failure_code' => 'update_error',
                'diagnostics' => 'must not be accepted',
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.code', 'UNSUPPORTED_DEVICE_TELEMETRY');

        $this->asToken($token)
            ->postJson('/api/v1/desktop-devices/telemetry', [
                'event' => 'update_failed',
                'failure_code' => 'update_error',
            ])
            ->assertOk();
        $device->refresh();
        $this->assertSame(1, $device->update_failure_count);
        $this->assertSame('update_error', $device->last_update_failure_code);
        $this->asToken($user->createToken('web')->plainTextToken)
            ->postJson('/api/v1/desktop-devices/telemetry', ['event' => 'sync_attempt_completed'])
            ->assertForbidden();

        $platformUser = User::factory()->create();
        $platformUser->assignRole('device-manager');
        $this->asToken($platformUser->createToken('platform')->plainTextToken)
            ->getJson('/api/v1/platform/desktop-devices')
            ->assertOk()
            ->assertJsonMissing(['installation_id' => '11111111-1111-4111-8111-111111111111']);
    }

    public function test_revocation_invalidates_device_token_and_password_login_reauthorizes_the_installation(): void
    {
        $user = User::factory()->create();
        $oldToken = $this->loginDesktop($user, '22222222-2222-4222-8222-222222222222');
        $device = DesktopDevice::query()->firstOrFail();
        $platformUser = User::factory()->create();
        $platformUser->assignRole('device-manager');
        $platformToken = $platformUser->createToken('platform')->plainTextToken;

        $this->asToken($platformToken)
            ->postJson("/api/v1/platform/desktop-devices/{$device->uuid}/revoke", [
                'reason' => 'Installation reported lost.',
            ])
            ->assertOk()
            ->assertJsonPath('data.device.reauth_required', true);
        $this->assertDatabaseMissing('personal_access_tokens', [
            'tokenable_id' => $user->id,
            'name' => 'brathamatu-desktop:22222222-2222-4222-8222-222222222222',
        ]);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'desktop_device.revoked',
            'reason' => 'Installation reported lost.',
        ]);
        $this->asToken($oldToken)->getJson('/api/v1/me')->assertUnauthorized();

        $newToken = $this->loginDesktop($user, '22222222-2222-4222-8222-222222222222');
        $this->assertNull($device->fresh()->revoked_at);
        $this->assertFalse($device->fresh()->reauth_required);
        $this->assertDatabaseHas('audit_logs', [
            'action' => 'desktop_device.reauthenticated',
            'user_id' => $user->id,
        ]);
        $this->asToken($newToken)->getJson('/api/v1/me')->assertOk();
    }

    public function test_device_management_is_platform_permission_gated_and_tenant_filter_is_scoped(): void
    {
        $tenantOne = Tenant::create(['name' => 'Tenant One', 'status' => 'active']);
        $tenantTwo = Tenant::create(['name' => 'Tenant Two', 'status' => 'active']);
        $ownerOne = User::factory()->create();
        $ownerTwo = User::factory()->create();
        $ownerOne->memberships()->create(['tenant_id' => $tenantOne->id, 'status' => 'active']);
        $ownerTwo->memberships()->create(['tenant_id' => $tenantTwo->id, 'status' => 'active']);
        $ownerOne->assignRole('business-owner', $tenantOne->id);
        $this->assertFalse($ownerOne->hasPermission('devices.view', $tenantOne->id));
        $this->withHeader('X-Tenant-Id', $tenantOne->uuid)->postJson('/api/v1/auth/login', [
            'email' => $ownerOne->email,
            'password' => 'password',
            'desktop_device' => $this->desktopInfo('33333333-3333-4333-8333-333333333333'),
        ])->assertOk();
        $this->withHeader('X-Tenant-Id', $tenantTwo->uuid)->postJson('/api/v1/auth/login', [
            'email' => $ownerTwo->email,
            'password' => 'password',
            'desktop_device' => $this->desktopInfo('44444444-4444-4444-8444-444444444444'),
        ])->assertOk();

        $tenantUserToken = $ownerOne->createToken('web')->plainTextToken;
        $this->asToken($tenantUserToken)
            ->getJson('/api/v1/platform/desktop-devices')
            ->assertForbidden();

        $platformUser = User::factory()->create();
        $platformUser->assignRole('device-manager');
        $this->asToken($platformUser->createToken('platform')->plainTextToken)
            ->getJson('/api/v1/platform/desktop-devices?tenant='.$tenantOne->uuid)
            ->assertOk()
            ->assertJsonPath('data.summary.total_devices', 1)
            ->assertJsonPath('data.devices.0.tenant.id', $tenantOne->uuid)
            ->assertJsonMissing(['email' => $ownerTwo->email]);
    }

    public function test_web_login_cannot_claim_a_desktop_bound_token_name(): void
    {
        $user = User::factory()->create();

        $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'password',
            'device_name' => 'brathamatu-desktop:55555555-5555-4555-8555-555555555555',
        ])->assertOk();

        $this->assertDatabaseHas('personal_access_tokens', [
            'tokenable_id' => $user->id,
            'name' => 'web',
        ]);
        $this->assertDatabaseCount('desktop_devices', 0);
    }

    /**
     * @return array{installation_id: string, platform: string, architecture: string, app_version: string}
     */
    private function desktopInfo(string $installationId): array
    {
        return [
            'installation_id' => $installationId,
            'platform' => 'windows',
            'architecture' => 'x64',
            'app_version' => '1.2.3',
        ];
    }

    private function loginDesktop(User $user, string $installationId): string
    {
        return $this->postJson('/api/v1/auth/login', [
            'email' => $user->email,
            'password' => 'password',
            'desktop_device' => $this->desktopInfo($installationId),
        ])->assertOk()->json('data.token');
    }

    private function asToken(string $token): static
    {
        $this->app->make('auth')->forgetGuards();

        return $this->withToken($token);
    }
}
