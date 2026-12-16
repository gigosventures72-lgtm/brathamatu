<?php

namespace Tests\Feature;

use App\Models\PosSale;
use App\Models\PosSalePayment;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantPaymentSetting;
use App\Models\User;
use App\Services\Capabilities\EntitlementService;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PosMpesaTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    private function memberOf(Tenant $tenant): User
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

    private function as(User $user, Tenant $tenant): static
    {
        $this->app->make('auth')->forgetGuards();
        $this->app->forgetScopedInstances();

        return $this->withToken($user->createToken('test')->plainTextToken)
            ->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    /**
     * @return array{tenant: Tenant, owner: User, variant: string, terminal: array{id: string}, shift: array{id: string}}
     */
    private function posReadyTenant(bool $withMpesaSettings = false): array
    {
        $tenant = Tenant::create([
            'name' => 'Mpesa Shop',
            'status' => 'active',
            'operating_mode' => 'brathamatu_pos',
            'requested_modules' => ['pos', 'stocktaking'],
        ]);
        $owner = $this->memberOf($tenant);
        app(EntitlementService::class)->grantCoreBundle($tenant);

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

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');
        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);
        $shift = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals/{$terminal['id']}/shifts/open", [])
            ->assertCreated()
            ->json('data');

        if ($withMpesaSettings) {
            TenantPaymentSetting::create([
                'tenant_id' => $tenant->id,
                'environment' => 'sandbox',
                'shortcode' => '174379',
                'transaction_type' => 'CustomerPayBillOnline',
                'credentials' => [
                    'consumer_key' => 'test-consumer-key',
                    'consumer_secret' => 'test-consumer-secret',
                    'passkey' => 'test-passkey',
                ],
                'updated_by' => $owner->id,
            ]);
        }

        return [
            'tenant' => $tenant,
            'owner' => $owner,
            'variant' => $variantId,
            'terminal' => $terminal,
            'shift' => $shift,
        ];
    }

    public function test_mpesa_sale_without_credentials_records_tender_without_stk(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant();

        Http::fake();

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonMissingPath('data.mpesa');

        Http::assertNothingSent();
        $this->assertDatabaseHas('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'recorded',
        ]);
    }

    public function test_mpesa_sale_with_daraja_credentials_sends_stk_push(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant(true);

        Http::fake([
            'sandbox.safaricom.co.ke/oauth/*' => Http::response([
                'access_token' => 'test-token',
                'expires_in' => '3599',
            ]),
            'sandbox.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'test-merchant',
                'CheckoutRequestID' => 'ws_CO_TEST123',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success. Request accepted for processing',
                'CustomerMessage' => 'Success. Request accepted for processing',
            ]),
        ]);

        $sale = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 2]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.mpesa.status', 'pending')
            ->assertJsonPath('data.mpesa.checkout_request_id', 'ws_CO_TEST123')
            ->json('data');

        $payment = PosSalePayment::query()
            ->where('sale_id', PosSale::where('uuid', $sale['id'])->value('id'))
            ->where('method', 'mpesa')
            ->firstOrFail();

        $this->assertSame('mpesa_daraja', $payment->provider);
        $this->assertSame('ws_CO_TEST123', $payment->provider_reference);
        $this->assertSame('pending', $payment->status);
        $this->assertSame('0712345678', $payment->phone);

        Http::assertSent(fn ($request) => str_contains($request->url(), 'stkpush'));
    }

    public function test_daraja_callback_confirms_pos_mpesa_tender(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant(true);

        Http::fake([
            'sandbox.safaricom.co.ke/oauth/*' => Http::response(['access_token' => 'test-token']),
            'sandbox.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'test-merchant',
                'CheckoutRequestID' => 'ws_CO_TEST123',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success. Request accepted for processing',
            ]),
            'sandbox.safaricom.co.ke/mpesa/stkpushquery/*' => Http::response([
                'ResultCode' => '0',
                'ResultDesc' => 'The service request is processed successfully.',
            ]),
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->postJson('/api/v1/payments/mpesa/callback', [
            'Body' => [
                'stkCallback' => [
                    'MerchantRequestID' => 'test-merchant',
                    'CheckoutRequestID' => 'ws_CO_TEST123',
                    'ResultCode' => 0,
                    'ResultDesc' => 'The service request is processed successfully.',
                    'CallbackMetadata' => [
                        'Item' => [
                            ['Name' => 'Amount', 'Value' => 120],
                            ['Name' => 'MpesaReceiptNumber', 'Value' => 'NLJ7RTF41'],
                            ['Name' => 'PhoneNumber', 'Value' => 254712345678],
                        ],
                    ],
                ],
            ],
        ])->assertOk()->assertJsonPath('ResultCode', 0);

        $this->assertDatabaseHas('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'confirmed',
            'reference' => 'NLJ7RTF41',
        ]);
    }

    public function test_tenant_can_configure_paybill_till_and_account_reference(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant();

        $settings = $this->as($owner, $tenant)
            ->putJson("/api/v1/tenants/{$tenant->uuid}/settings/mpesa", [
                'environment' => 'production',
                'shortcode' => '600984',
                'transaction_type' => 'CustomerBuyGoodsOnline',
                'account_reference' => 'BRATHA HARDWARE',
                'consumer_key' => 'ck',
                'consumer_secret' => 'cs',
                'passkey' => 'pk',
            ])
            ->assertOk()
            ->json('data');

        $this->assertTrue($settings['configured']);
        $this->assertSame('production', $settings['environment']);
        $this->assertSame('CustomerBuyGoodsOnline', $settings['transaction_type']);
        $this->assertSame('BRATHA HARDWARE', $settings['account_reference']);
        $this->assertSame('production', $settings['checkout_mode']);
        $this->assertTrue($settings['credentials_configured']['consumer_key']);

        Http::fake([
            'api.safaricom.co.ke/oauth/*' => Http::response(['access_token' => 'live-token']),
            'api.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'm1',
                'CheckoutRequestID' => 'ws_CO_LIVE1',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success',
            ]),
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated()
            ->assertJsonPath('data.mpesa.status', 'pending');

        Http::assertSent(fn ($request) => str_contains($request->url(), 'stkpush')
            && $request['TransactionType'] === 'CustomerBuyGoodsOnline'
            && $request['PartyB'] === '600984'
            && $request['AccountReference'] === 'BRATHA HARDWARE');
    }

    public function test_daraja_callback_marks_cancelled_tender_failed(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant(true);

        Http::fake([
            'sandbox.safaricom.co.ke/oauth/*' => Http::response(['access_token' => 'test-token']),
            'sandbox.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'test-merchant',
                'CheckoutRequestID' => 'ws_CO_TEST123',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success. Request accepted for processing',
            ]),
            'sandbox.safaricom.co.ke/mpesa/stkpushquery/*' => Http::response([
                'ResultCode' => '1032',
                'ResultDesc' => 'Request cancelled by user.',
            ]),
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->postJson('/api/v1/payments/mpesa/callback', [
            'Body' => [
                'stkCallback' => [
                    'MerchantRequestID' => 'test-merchant',
                    'CheckoutRequestID' => 'ws_CO_TEST123',
                    'ResultCode' => 1032,
                    'ResultDesc' => 'Request cancelled by user',
                ],
            ],
        ])->assertOk();

        $this->assertDatabaseHas('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'failed',
        ]);
    }

    public function test_forged_success_callback_is_not_confirmed_when_daraja_disagrees(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant(true);

        Http::fake([
            'sandbox.safaricom.co.ke/oauth/*' => Http::response(['access_token' => 'test-token']),
            'sandbox.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'test-merchant',
                'CheckoutRequestID' => 'ws_CO_TEST123',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success. Request accepted for processing',
            ]),
            'sandbox.safaricom.co.ke/mpesa/stkpushquery/*' => Http::response([
                'ResultCode' => '1037',
                'ResultDesc' => 'DS timeout user cannot be reached.',
            ]),
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        // Anyone who learns the CheckoutRequestID can post this — the
        // callback itself is unsigned, so only Daraja's query decides.
        $this->postJson('/api/v1/payments/mpesa/callback', [
            'Body' => [
                'stkCallback' => [
                    'MerchantRequestID' => 'test-merchant',
                    'CheckoutRequestID' => 'ws_CO_TEST123',
                    'ResultCode' => 0,
                    'ResultDesc' => 'The service request is processed successfully.',
                    'CallbackMetadata' => [
                        'Item' => [
                            ['Name' => 'Amount', 'Value' => 120],
                            ['Name' => 'MpesaReceiptNumber', 'Value' => 'FORGED123'],
                            ['Name' => 'PhoneNumber', 'Value' => 254712345678],
                        ],
                    ],
                ],
            ],
        ])->assertOk();

        $this->assertDatabaseHas('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'pending',
        ]);
        $this->assertDatabaseMissing('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'confirmed',
            'reference' => 'FORGED123',
        ]);
    }

    public function test_callback_stays_pending_when_daraja_query_fails(): void
    {
        ['tenant' => $tenant, 'owner' => $owner, 'variant' => $variant, 'terminal' => $terminal] = $this->posReadyTenant(true);

        Http::fake([
            'sandbox.safaricom.co.ke/oauth/*' => Http::response(['access_token' => 'test-token']),
            'sandbox.safaricom.co.ke/mpesa/stkpush/*' => Http::response([
                'MerchantRequestID' => 'test-merchant',
                'CheckoutRequestID' => 'ws_CO_TEST123',
                'ResponseCode' => '0',
                'ResponseDescription' => 'Success. Request accepted for processing',
            ]),
            'sandbox.safaricom.co.ke/mpesa/stkpushquery/*' => Http::response('upstream error', 500),
        ]);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/sales", [
                'terminal_id' => $terminal['id'],
                'payment_method' => 'mpesa',
                'mpesa_phone' => '0712345678',
                'items' => [['variant_id' => $variant, 'quantity' => 1]],
            ])
            ->assertCreated();

        $this->postJson('/api/v1/payments/mpesa/callback', [
            'Body' => [
                'stkCallback' => [
                    'MerchantRequestID' => 'test-merchant',
                    'CheckoutRequestID' => 'ws_CO_TEST123',
                    'ResultCode' => 0,
                    'ResultDesc' => 'The service request is processed successfully.',
                ],
            ],
        ])->assertOk();

        $this->assertDatabaseHas('pos_sale_payments', [
            'method' => 'mpesa',
            'status' => 'pending',
        ]);
    }
}
