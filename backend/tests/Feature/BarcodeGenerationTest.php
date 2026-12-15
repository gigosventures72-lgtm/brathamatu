<?php

namespace Tests\Feature;

use App\Jobs\CommitCatalogueImport;
use App\Models\CatalogueImport;
use App\Models\ProductBarcode;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Catalogue\BarcodeGenerator;
use App\Services\Catalogue\CatalogueImportProcessor;
use App\Services\Tenancy\TenantContext;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BarcodeGenerationTest extends TestCase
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

        return $this->withToken($user->createToken('test')->plainTextToken)->withHeader('X-Tenant-Id', $tenant->uuid);
    }

    public function test_product_create_generates_barcode_when_requested_and_none_given(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Sugar 1kg',
            'sku' => 'SUG-1',
            'selling_price' => 120,
            'generate_barcode' => true,
        ])->assertCreated()->json('data');

        $barcode = ProductBarcode::where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertTrue($barcode->is_primary);
        $this->assertSame($tenant->id.'-00000001', $barcode->barcode);
        $variant = ProductVariant::where('sku', 'SUG-1')->firstOrFail();
        $this->assertSame($variant->id, $barcode->variant_id);
    }

    public function test_explicit_barcode_wins_over_generation(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Rice 5kg',
            'sku' => 'RICE-5',
            'barcode' => '6160000000017',
            'selling_price' => 500,
            'generate_barcode' => true,
        ])->assertCreated();

        $this->assertSame(1, ProductBarcode::where('tenant_id', $tenant->id)->count());
        $this->assertDatabaseHas('product_barcodes', ['barcode' => '6160000000017']);
    }

    public function test_variant_create_generates_barcode_when_requested(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Cooking Oil',
            'sku' => 'OIL-1',
            'selling_price' => 300,
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}/variants",
            [
                'variant_name' => '3L',
                'sku' => 'OIL-3L',
                'selling_price' => 750,
                'generate_barcode' => true,
            ],
        )->assertCreated();

        $variant = ProductVariant::where('sku', 'OIL-3L')->firstOrFail();
        $this->assertDatabaseHas('product_barcodes', [
            'variant_id' => $variant->id,
            'is_primary' => true,
        ]);
    }

    public function test_import_commit_generates_barcodes_when_option_selected(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = implode("\n", [
            'Product Name,SKU,Category,Unit',
            'Sugar 1kg,SUG-1,Groceries,piece',
            'Rice 5kg,RICE-5,Groceries,piece',
        ]);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('products.csv', $csv), 'partial_policy' => 'partial'],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::where('tenant_id', $tenant->id)->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit",
            ['duplicate_strategy' => 'skip', 'generate_barcodes' => true],
        )->assertStatus(202);

        (new CommitCatalogueImport($import->id, $owner->id, 'skip', true))
            ->handle(app(CatalogueImportProcessor::class));

        // Both imported variants got generated primary barcodes.
        $this->assertSame(2, ProductBarcode::where('tenant_id', $tenant->id)->where('is_primary', true)->count());
        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.import.barcodes_generated']);
    }

    public function test_import_commit_without_option_leaves_barcodes_empty(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = "Product Name,SKU\nSugar 1kg,SUG-1";

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('products.csv', $csv)],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::where('tenant_id', $tenant->id)->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        (new CommitCatalogueImport($import->id, $owner->id, 'skip', false))
            ->handle(app(CatalogueImportProcessor::class));

        $this->assertSame(0, ProductBarcode::where('tenant_id', $tenant->id)->count());
    }

    public function test_generate_endpoint_fills_missing_barcodes_once(): void
    {
        $tenant = Tenant::create(['name' => 'Acme', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        // Two products without barcodes, one with.
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'A', 'sku' => 'A-1', 'selling_price' => 10,
        ])->assertCreated();
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'B', 'sku' => 'B-1', 'selling_price' => 10,
        ])->assertCreated();
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'C', 'sku' => 'C-1', 'barcode' => '9990000000011', 'selling_price' => 10,
        ])->assertCreated();

        $first = $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/barcodes/generate",
        )->assertOk()->json('data');
        $this->assertSame(2, $first['generated']);

        $second = $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/barcodes/generate",
        )->assertOk()->json('data');
        $this->assertSame(0, $second['generated']);

        // Generated codes are tenant-prefixed and unique.
        $codes = ProductBarcode::where('tenant_id', $tenant->id)->pluck('barcode');
        $this->assertCount(3, $codes->unique());
        $this->assertTrue($codes->contains(fn ($c) => str_starts_with($c, $tenant->id.'-')));
    }

    public function test_generated_barcodes_are_tenant_isolated(): void
    {
        $tenantA = Tenant::create(['name' => 'A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'B', 'status' => 'active']);
        $ownerA = $this->memberOf($tenantA);
        $ownerB = $this->memberOf($tenantB);

        foreach ([$tenantA, $tenantB] as $i => $tenant) {
            $owner = $i === 0 ? $ownerA : $ownerB;
            $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Product '.$i, 'sku' => 'SKU-'.$i, 'selling_price' => 10,
            ])->assertCreated();
        }

        // Clear the tenant context left over from the last HTTP request so the
        // tenant global scopes don't leak into the direct service calls.
        app(TenantContext::class)->set(null);

        app(BarcodeGenerator::class)->generateForTenant($tenantA);
        app(BarcodeGenerator::class)->generateForTenant($tenantB);

        $codeA = ProductBarcode::where('tenant_id', $tenantA->id)->value('barcode');
        $codeB = ProductBarcode::where('tenant_id', $tenantB->id)->value('barcode');

        $this->assertNotSame($codeA, $codeB);
        $this->assertStringStartsWith($tenantA->id.'-', $codeA);
        $this->assertStringStartsWith($tenantB->id.'-', $codeB);
    }
}
