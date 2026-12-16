<?php

namespace Tests\Feature;

use App\Models\Marketing\CmsBanner;
use App\Models\Tenant;
use App\Models\TenantPaymentSetting;
use App\Models\TenantSetting;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class TenantSettingsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
        Storage::fake('public');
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

    public function test_tenant_owner_can_upload_and_customize_receipt_branding(): void
    {
        $tenant = Tenant::create(['name' => 'Brand Test Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertOk()
            ->assertJsonPath('data.receipt_title', 'Brand Test Shop')
            ->assertJsonPath('data.logo_url', null);

        $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/branding", [
            'receipt_title' => 'Brand Test Store',
            'header_text' => 'Fresh goods every day',
            'footer_text' => 'Thank you for supporting local business.',
            'primary_color' => '#2A6B4E',
        ])
            ->assertOk()
            ->assertJsonPath('data.receipt_title', 'Brand Test Store')
            ->assertJsonPath('data.primary_color', '#2A6B4E');

        $uploaded = $this->post("/api/v1/tenants/{$tenant->uuid}/settings/branding/logo", [
            'logo' => UploadedFile::fake()->image('business-logo.png', 160, 80),
        ], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('data.logo_url', "/api/v1/public/tenants/{$tenant->uuid}/branding/logo");

        $path = TenantSetting::query()
            ->where('tenant_id', $tenant->id)
            ->where('key', 'documents.branding')
            ->firstOrFail()
            ->value['logo_path'];
        Storage::disk('public')->assertExists($path);

        $this->get($uploaded->json('data.logo_url'))
            ->assertOk()
            ->assertHeader('content-type', 'image/png');

        $this->deleteJson("/api/v1/tenants/{$tenant->uuid}/settings/branding/logo")
            ->assertOk()
            ->assertJsonPath('data.logo_url', null);
        Storage::disk('public')->assertMissing($path);
    }

    public function test_branding_payload_includes_the_active_pos_receipt_advertisement(): void
    {
        $tenant = Tenant::create(['name' => 'Ad Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertOk()
            ->assertJsonPath('data.advertisement', null);

        CmsBanner::query()->create([
            'key' => 'pos_receipt',
            'title' => 'Weekend promo — 20% off airtime',
            'body' => 'This weekend only at Ad Shop.',
            'link_url' => 'https://example.com/promo',
            'is_active' => true,
        ]);
        CmsBanner::query()->create([
            'key' => 'pos_receipt',
            'title' => 'Expired promo',
            'is_active' => true,
            'ends_at' => now()->subDay(),
        ]);
        CmsBanner::query()->create([
            'key' => 'site',
            'title' => 'Public site banner',
            'is_active' => true,
        ]);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertOk()
            ->assertJsonPath('data.advertisement.title', 'Weekend promo — 20% off airtime')
            ->assertJsonPath('data.advertisement.body', 'This weekend only at Ad Shop.')
            ->assertJsonPath('data.advertisement.link_url', 'https://example.com/promo');

        CmsBanner::query()->where('key', 'pos_receipt')->update(['is_active' => false]);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertOk()
            ->assertJsonPath('data.advertisement', null);
    }

    public function test_stk_credentials_are_encrypted_and_never_returned_to_the_tenant(): void
    {
        $tenant = Tenant::create(['name' => 'M-Pesa Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $response = $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/mpesa", [
            'environment' => 'sandbox',
            'shortcode' => '174379',
            'transaction_type' => 'CustomerPayBillOnline',
            'consumer_key' => 'sandbox-consumer-key-secret',
            'consumer_secret' => 'sandbox-consumer-secret-value',
            'passkey' => 'sandbox-passkey-value',
        ])
            ->assertOk()
            ->assertJsonPath('data.configured', true)
            ->assertJsonPath('data.checkout_mode', 'sandbox')
            ->assertJsonPath('data.credentials_configured.consumer_key', true)
            ->assertJsonMissing(['consumer_key' => 'sandbox-consumer-key-secret'])
            ->assertJsonMissing(['consumer_secret' => 'sandbox-consumer-secret-value'])
            ->assertJsonMissing(['passkey' => 'sandbox-passkey-value']);

        $setting = TenantPaymentSetting::query()->where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertSame('sandbox-consumer-key-secret', $setting->credentials['consumer_key']);
        $storedCredentials = (string) DB::table('tenant_payment_settings')
            ->where('tenant_id', $tenant->id)
            ->value('credentials');
        $this->assertStringNotContainsString('sandbox-consumer-key-secret', $storedCredentials);
        $this->assertStringNotContainsString('sandbox-consumer-secret-value', $storedCredentials);
        $this->assertStringNotContainsString('sandbox-passkey-value', $storedCredentials);

        $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/mpesa", [
            'environment' => 'production',
            'shortcode' => '123456',
            'transaction_type' => 'CustomerBuyGoodsOnline',
            'consumer_key' => '',
            'consumer_secret' => '',
            'passkey' => '',
        ])
            ->assertOk()
            ->assertJsonPath('data.environment', 'production')
            ->assertJsonPath('data.shortcode', '123456')
            ->assertJsonMissing(['consumer_key' => 'sandbox-consumer-key-secret']);

        $this->assertSame(
            'sandbox-consumer-secret-value',
            TenantPaymentSetting::query()->where('tenant_id', $tenant->id)->firstOrFail()->credentials['consumer_secret'],
        );
    }

    public function test_tenant_settings_cannot_be_read_or_changed_by_another_tenant(): void
    {
        $tenant = Tenant::create(['name' => 'First Shop', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $otherOwner = $this->addOwner($otherTenant);

        $this->asTenant($otherOwner, $otherTenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertForbidden();

        $this->asTenant($otherOwner, $otherTenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/settings/mpesa", [
                'environment' => 'sandbox',
                'shortcode' => '174379',
                'transaction_type' => 'CustomerPayBillOnline',
                'consumer_key' => 'other-key',
                'consumer_secret' => 'other-secret',
                'passkey' => 'other-passkey',
            ])
            ->assertForbidden();

        $this->assertDatabaseCount('tenant_payment_settings', 0);
    }

    public function test_etims_settings_can_be_enabled_and_are_included_in_branding(): void
    {
        $tenant = Tenant::create(['name' => 'Etims Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/etims")
            ->assertOk()
            ->assertJsonPath('data.enabled', false);

        $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/etims", [
            'enabled' => true,
            'kra_pin' => '',
        ])->assertUnprocessable();

        $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/etims", [
            'enabled' => true,
            'kra_pin' => 'p051234567x',
            'branch_id' => 'HQ-01',
            'device_serial' => 'OSCU-987',
        ])
            ->assertOk()
            ->assertJsonPath('data.enabled', true)
            ->assertJsonPath('data.kra_pin', 'P051234567X')
            ->assertJsonPath('data.branch_id', 'HQ-01');

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/branding")
            ->assertOk()
            ->assertJsonPath('data.etims.enabled', true)
            ->assertJsonPath('data.etims.kra_pin', 'P051234567X');
    }

    public function test_pos_devices_settings_accept_the_default_scanner_suffix(): void
    {
        $tenant = Tenant::create(['name' => 'Devices Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->asTenant($owner, $tenant);

        // The frontend default suffix "Enter" is 5 characters — saving the
        // stock configuration must not fail validation.
        $this->putJson("/api/v1/tenants/{$tenant->uuid}/settings/pos-devices", [
            'printer' => [
                'mode' => 'auto',
                'device_name' => '',
                'paper_width_mm' => 80,
                'auto_print' => true,
                'copies' => 1,
            ],
            'scanner' => [
                'mode' => 'auto',
                'suffix' => 'Enter',
                'phone_enabled' => true,
            ],
        ])
            ->assertOk()
            ->assertJsonPath('data.scanner.suffix', 'Enter')
            ->assertJsonPath('data.scanner.phone_enabled', true);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/settings/pos-devices")
            ->assertOk()
            ->assertJsonPath('data.scanner.suffix', 'Enter');
    }
}
