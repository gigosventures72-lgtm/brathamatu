<?php

namespace Tests\Feature;

use App\Models\AgentEarning;
use App\Models\AgentPayout;
use App\Models\AgentProfile;
use App\Models\AgentReferral;
use App\Models\Payment;
use App\Models\Role;
use App\Models\StocktakeJob;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Agents\AgentService;
use App\Services\Referrals\ReferralService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AgentProgramTest extends TestCase
{
    use RefreshDatabase;

    private function platformAdmin(): User
    {
        Role::firstOrCreate(['slug' => 'super-admin'], ['name' => 'Platform Super Admin', 'scope' => 'platform']);
        $user = User::factory()->create();
        $user->assignRole('super-admin');

        return $user;
    }

    private function activeAgent(array $overrides = []): array
    {
        $service = app(AgentService::class);
        ['user' => $user, 'profile' => $profile] = $service->createForPlatform(array_merge([
            'name' => 'Agent One',
            'email' => 'agent1@example.com',
            'password' => 'StrongPass1!',
            'commission_type' => AgentProfile::COMMISSION_FLAT,
            'commission_value' => 2500,
        ], $overrides));

        return [$user, $profile];
    }

    public function test_agent_self_registration_creates_pending_profile_and_session(): void
    {
        $response = $this->postJson('/api/v1/agent/register', [
            'name' => 'Self Agent',
            'email' => 'self@example.com',
            'password' => 'StrongPass1!',
            'password_confirmation' => 'StrongPass1!',
            'phone' => '0712345678',
        ]);

        $response->assertCreated()
            ->assertJsonPath('data.agent.status', 'pending');

        $profile = AgentProfile::whereHas('user', fn ($q) => $q->where('email', 'self@example.com'))->firstOrFail();
        $this->assertSame(AgentProfile::STATUS_PENDING, $profile->status);
        $this->assertStringStartsWith('AGT-', $profile->referral_code);
        $this->assertTrue($profile->user->hasPlatformRole('referral-agent'));
    }

    public function test_pending_agent_code_does_not_attribute_but_active_does(): void
    {
        $service = app(AgentService::class);
        ['profile' => $pending] = $service->register([
            'name' => 'Pending', 'email' => 'p@example.com', 'password' => 'StrongPass1!',
        ]);

        $tenant = Tenant::create(['name' => 'Biz A', 'status' => 'active']);
        $this->assertNull(app(ReferralService::class)->attribute($tenant, $pending->referral_code));
        $this->assertSame(0, AgentReferral::count());

        $pending->forceFill(['status' => AgentProfile::STATUS_ACTIVE])->save();
        app(ReferralService::class)->attribute($tenant, $pending->referral_code);

        $this->assertSame(1, AgentReferral::count());
        $this->assertSame($tenant->id, AgentReferral::first()->tenant_id);
    }

    public function test_reward_creates_flat_commission_earning(): void
    {
        [, $profile] = $this->activeAgent();
        $tenant = Tenant::create(['name' => 'Referred Biz', 'status' => 'active']);
        $referral = app(AgentService::class)->attribute($tenant, $profile->referral_code);

        $this->assertNotNull($referral);

        $admin = $this->platformAdmin();
        $this->actingAs($admin);

        $response = $this->patchJson("/api/v1/platform/agent-referrals/{$referral->uuid}", [
            'action' => 'reward',
        ]);

        $response->assertOk()->assertJsonPath('data.status', 'rewarded');

        $earning = AgentEarning::firstOrFail();
        $this->assertSame(2500.0, (float) $earning->amount);
        $this->assertSame(AgentEarning::STATUS_APPROVED, $earning->status);
    }

    public function test_percent_commission_uses_succeeded_payments(): void
    {
        [, $profile] = $this->activeAgent([
            'commission_type' => AgentProfile::COMMISSION_PERCENT,
            'commission_value' => 10,
        ]);
        $tenant = Tenant::create(['name' => 'Paying Biz', 'status' => 'active']);
        $job = StocktakeJob::create([
            'tenant_id' => $tenant->id,
            'reference' => 'STJ-AGT-'.strtoupper(bin2hex(random_bytes(3))),
            'title' => 'Agent commission job',
            'status' => 'scheduled',
            'priority' => 'normal',
            'count_method' => 'quantity',
            'required_team_size' => 1,
            'product_scope' => 'all',
            'scope' => ['label' => 'Store'],
        ]);
        Payment::create(['tenant_id' => $tenant->id, 'job_id' => $job->id, 'purpose' => 'balance', 'method' => 'manual', 'provider' => 'manual', 'internal_reference' => 'PAY-AGT-1', 'amount' => 40000, 'status' => 'succeeded']);
        Payment::create(['tenant_id' => $tenant->id, 'job_id' => $job->id, 'purpose' => 'balance', 'method' => 'manual', 'provider' => 'manual', 'internal_reference' => 'PAY-AGT-2', 'amount' => 10000, 'status' => 'failed']);

        $referral = app(AgentService::class)->attribute($tenant, $profile->referral_code);
        $earning = app(AgentService::class)->reward($referral);

        // 10% of 40,000 succeeded (failed payment excluded)
        $this->assertSame(4000.0, (float) $earning->amount);
    }

    public function test_agent_dashboard_referrals_earnings_and_payout_flow(): void
    {
        [$user, $profile] = $this->activeAgent();
        $profile->forceFill(['payout_method' => 'mpesa', 'payout_account' => '254700000000'])->save();

        $tenant = Tenant::create(['name' => 'Flow Biz', 'status' => 'active']);
        $referral = app(AgentService::class)->attribute($tenant, $profile->referral_code);
        app(AgentService::class)->reward($referral);

        $this->actingAs($user);

        $this->getJson('/api/v1/agent/dashboard')
            ->assertOk()
            ->assertJsonPath('data.stats.total_referrals', 1)
            ->assertJsonPath('data.stats.earnings_approved', 2500)
            ->assertJsonPath('data.stats.available_balance', 2500)
            ->assertJsonPath('data.profile.share_url', fn ($url) => str_contains($url, $profile->referral_code));

        // Payout request withdraws the full approved balance.
        $this->postJson('/api/v1/agent/payouts')->assertCreated()
            ->assertJsonPath('data.amount', 2500)
            ->assertJsonPath('data.status', 'requested');

        $this->assertSame(1, AgentPayout::count());
        $this->assertNotNull(AgentEarning::first()->payout_id);

        // Second request fails — balance is reserved.
        $this->postJson('/api/v1/agent/payouts')->assertStatus(422);

        // Admin marks paid → earnings flip to paid.
        $this->actingAs($this->platformAdmin());
        $payout = AgentPayout::firstOrFail();
        $this->patchJson("/api/v1/platform/agent-payouts/{$payout->uuid}", ['status' => 'paid'])
            ->assertOk()->assertJsonPath('data.status', 'paid');

        $this->assertSame(AgentEarning::STATUS_PAID, AgentEarning::first()->status);
    }

    public function test_rejected_payout_releases_earnings(): void
    {
        [$user, $profile] = $this->activeAgent();
        $profile->forceFill(['payout_method' => 'bank', 'payout_account' => 'ACC-1'])->save();

        $tenant = Tenant::create(['name' => 'Reject Biz', 'status' => 'active']);
        $referral = app(AgentService::class)->attribute($tenant, $profile->referral_code);
        app(AgentService::class)->reward($referral);

        $this->actingAs($user);
        $this->postJson('/api/v1/agent/payouts')->assertCreated();

        $this->actingAs($this->platformAdmin());
        $payout = AgentPayout::firstOrFail();
        $this->patchJson("/api/v1/platform/agent-payouts/{$payout->uuid}", [
            'status' => 'rejected',
            'admin_notes' => 'Invalid account details',
        ])->assertOk()->assertJsonPath('data.status', 'rejected');

        $this->assertNull(AgentEarning::first()->payout_id);
        $this->assertSame(AgentEarning::STATUS_APPROVED, AgentEarning::first()->status);

        // Balance is withdrawable again.
        $this->actingAs($user);
        $this->postJson('/api/v1/agent/payouts')->assertCreated();
    }

    public function test_suspended_agent_is_blocked_and_cannot_attribute(): void
    {
        [$user, $profile] = $this->activeAgent();
        $profile->forceFill(['status' => AgentProfile::STATUS_SUSPENDED])->save();

        $this->actingAs($user);
        $this->getJson('/api/v1/agent/dashboard')->assertForbidden();

        $tenant = Tenant::create(['name' => 'Suspended Biz', 'status' => 'active']);
        $this->assertNull(app(AgentService::class)->attribute($tenant, $profile->referral_code));
        $this->assertSame(0, AgentReferral::count());
    }

    public function test_non_agent_user_cannot_access_agent_area(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user);

        $this->getJson('/api/v1/agent/dashboard')->assertForbidden();
        $this->getJson('/api/v1/platform/agents')->assertForbidden();
    }

    public function test_platform_agent_management_endpoints(): void
    {
        $admin = $this->platformAdmin();
        $this->actingAs($admin);

        $this->getJson('/api/v1/platform/agents')->assertOk()
            ->assertJsonStructure(['data', 'meta' => ['stats']]);

        $response = $this->postJson('/api/v1/platform/agents', [
            'name' => 'Admin Created',
            'email' => 'adminagent@example.com',
            'password' => 'StrongPass1!',
            'password_confirmation' => 'StrongPass1!',
            'commission_type' => 'flat',
            'commission_value' => 1000,
        ]);

        $response->assertCreated();
        $uuid = $response->json('data.uuid');
        $this->assertSame(AgentProfile::STATUS_ACTIVE, AgentProfile::where('uuid', $uuid)->value('status'));

        $this->patchJson("/api/v1/platform/agents/{$uuid}", [
            'status' => 'suspended',
            'commission_value' => 1500,
        ])->assertOk()->assertJsonPath('data.status', 'suspended');

        $this->getJson("/api/v1/platform/agents/{$uuid}")->assertOk()
            ->assertJsonStructure(['data' => ['profile', 'referrals', 'earnings', 'payouts']]);
    }

    public function test_void_referral_voids_unpaid_earning(): void
    {
        [, $profile] = $this->activeAgent();
        $tenant = Tenant::create(['name' => 'Void Biz', 'status' => 'active']);
        $referral = app(AgentService::class)->attribute($tenant, $profile->referral_code);
        app(AgentService::class)->reward($referral);

        $this->actingAs($this->platformAdmin());
        $this->patchJson("/api/v1/platform/agent-referrals/{$referral->uuid}", ['action' => 'void'])
            ->assertOk()->assertJsonPath('data.status', 'voided');

        $this->assertSame(AgentEarning::STATUS_VOID, AgentEarning::first()->status);
    }
}
