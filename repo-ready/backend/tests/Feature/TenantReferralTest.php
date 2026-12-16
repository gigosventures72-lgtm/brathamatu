<?php

namespace Tests\Feature;

use App\Mail\VerificationCodeMail;
use App\Models\Notification;
use App\Models\Tenant;
use App\Models\TenantReferral;
use App\Models\User;
use App\Services\Referrals\ReferralService;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class TenantReferralTest extends TestCase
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

    private function platformAs(User $user): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();

        return $this->withToken($user->createToken('test')->plainTextToken);
    }

    private function registerTenant(string $slug, string $email, ?string $referralCode = null): array
    {
        $payload = [
            'business_name' => ucfirst($slug),
            'owner_name' => 'Owner One',
            'owner_email' => $email,
            'slug' => $slug,
            'domain_accepted' => true,
            'password' => 'StrongPass1!',
            'password_confirmation' => 'StrongPass1!',
        ];
        if ($referralCode !== null) {
            $payload['referral_code'] = $referralCode;
        }

        $start = $this->postJson('/api/v1/public/registration', $payload)->assertCreated();
        $mail = Mail::queued(VerificationCodeMail::class)->last();

        $this->postJson('/api/v1/public/registration/verify', [
            'attempt_uuid' => $start->json('data.attempt_uuid'),
            'code' => $mail->code,
        ])->assertOk();

        return [Tenant::where('slug', $slug)->firstOrFail(), $mail];
    }

    public function test_referral_overview_returns_code_share_url_and_stats(): void
    {
        $tenant = Tenant::create(['name' => 'Referrer Shop', 'status' => 'active', 'timezone' => 'UTC']);
        $owner = $this->memberOf($tenant);

        $response = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/referrals")
            ->assertOk()
            ->assertJsonPath('data.stats.total', 0);

        $code = $response->json('data.code');
        $this->assertMatchesRegularExpression('/^[A-Z0-9]{8}$/', $code);
        $this->assertStringContainsString('ref='.$code, $response->json('data.share_url'));
        $this->assertSame($code, $tenant->fresh()->referral_code);
    }

    public function test_regenerate_requires_update_permission_and_changes_code(): void
    {
        $tenant = Tenant::create(['name' => 'Referrer Shop', 'status' => 'active', 'timezone' => 'UTC']);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/referrals/regenerate")
            ->assertForbidden();

        $before = app(ReferralService::class)->ensureCode($tenant->fresh());
        $after = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/referrals/regenerate")
            ->assertOk()
            ->json('data.code');

        $this->assertNotSame($before, $after);
        $this->assertSame($after, $tenant->fresh()->referral_code);
    }

    public function test_public_lookup_resolves_code_to_business_name(): void
    {
        $tenant = Tenant::create(['name' => 'Lookup Biz', 'status' => 'active', 'timezone' => 'UTC']);
        $code = app(ReferralService::class)->ensureCode($tenant);

        $this->getJson("/api/v1/public/referrals/{$code}")
            ->assertOk()
            ->assertJsonPath('data.business_name', 'Lookup Biz');

        $this->getJson('/api/v1/public/referrals/NOPE1234')->assertNotFound();
    }

    public function test_completed_registration_with_valid_code_creates_referral_and_notifies(): void
    {
        Mail::fake();

        $referrer = Tenant::create(['name' => 'Referrer Biz', 'status' => 'active', 'timezone' => 'UTC']);
        $owner = $this->memberOf($referrer);
        $code = app(ReferralService::class)->ensureCode($referrer);

        $this->registerTenant('friendshop', 'friend@example.co.ke', $code);

        $referred = Tenant::where('slug', 'friendshop')->firstOrFail();
        $this->assertDatabaseHas('tenant_referrals', [
            'referrer_tenant_id' => $referrer->id,
            'referred_tenant_id' => $referred->id,
            'referral_code' => $code,
            'status' => 'signed_up',
        ]);

        $this->assertSame(1, Notification::where('user_id', $owner->id)->where('type', 'tenant_referral')->count());

        $overview = $this->as($owner, $referrer)
            ->getJson("/api/v1/tenants/{$referrer->uuid}/referrals")
            ->assertOk()
            ->json('data');

        $this->assertSame(1, $overview['stats']['total']);
        $this->assertSame('Friendshop', $overview['referrals'][0]['business_name']);
    }

    public function test_invalid_or_missing_code_does_not_block_or_attribute(): void
    {
        Mail::fake();

        $this->registerTenant('organicshop', 'organic@example.co.ke', 'BADCODE99');
        $referred = Tenant::where('slug', 'organicshop')->firstOrFail();

        $this->assertSame(0, TenantReferral::count());
        $this->assertNull($referred->referralReceived);
    }

    public function test_tenant_cannot_refer_itself(): void
    {
        $tenant = Tenant::create(['name' => 'Self Shop', 'status' => 'active', 'timezone' => 'UTC']);
        $code = app(ReferralService::class)->ensureCode($tenant);

        $this->assertNull(app(ReferralService::class)->attribute($tenant, $code));
        $this->assertSame(0, TenantReferral::count());
    }

    public function test_platform_admin_can_list_and_manage_referrals(): void
    {
        $referrer = Tenant::create(['name' => 'Referrer Co', 'status' => 'active', 'timezone' => 'UTC']);
        $referred = Tenant::create(['name' => 'Referred Co', 'status' => 'active', 'timezone' => 'UTC', 'slug' => 'referredco']);
        $code = app(ReferralService::class)->ensureCode($referrer);
        $referral = app(ReferralService::class)->attribute($referred, $code);
        $this->assertNotNull($referral);

        $admin = User::factory()->create();
        $admin->assignRole('super-admin');
        $viewer = User::factory()->create();
        $viewer->assignRole('platform-owner');

        $list = $this->platformAs($admin)
            ->getJson('/api/v1/platform/referrals?search=Referred')
            ->assertOk()
            ->assertJsonPath('meta.stats.total', 1)
            ->assertJsonPath('meta.stats.signed_up', 1);

        $this->assertSame('Referred Co', $list->json('data.0.referred.name'));
        $this->assertSame('Referrer Co', $list->json('data.0.referrer.name'));
        $this->assertSame($code, $list->json('data.0.referral_code'));

        // platform-owner can view but not manage.
        $this->assertFalse($viewer->fresh()->hasPermission('tenant.update'));
        $this->assertTrue($viewer->fresh()->hasPermission('tenant.view'));
        $this->platformAs($viewer)
            ->getJson('/api/v1/platform/referrals')
            ->assertOk();
        $this->platformAs($viewer)
            ->patchJson("/api/v1/platform/referrals/{$referral->uuid}", ['status' => 'rewarded'])
            ->assertForbidden();

        $this->platformAs($admin)
            ->patchJson("/api/v1/platform/referrals/{$referral->uuid}", ['status' => 'rewarded'])
            ->assertOk()
            ->assertJsonPath('data.status', 'rewarded');

        $this->assertSame('rewarded', $referral->fresh()->status);
        $this->assertDatabaseHas('audit_logs', ['action' => 'platform.referral.updated']);
    }
}
