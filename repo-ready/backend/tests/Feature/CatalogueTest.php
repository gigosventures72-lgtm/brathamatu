<?php

namespace Tests\Feature;

use App\Jobs\CommitCatalogueImport;
use App\Jobs\ProcessCatalogueImport;
use App\Models\Branch;
use App\Models\BusinessCapability;
use App\Models\Catalogue;
use App\Models\CatalogueAttributeDefinition;
use App\Models\CatalogueImport;
use App\Models\CatalogueRecommendation;
use App\Models\CatalogueVersion;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Models\User;
use App\Services\Catalogue\CatalogueImportProcessor;
use App\Services\Catalogue\TabularFileReader;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class CatalogueTest extends TestCase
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

    private function runCommitJob(CatalogueImport $import, User $user, string $strategy = 'skip'): void
    {
        (new CommitCatalogueImport($import->id, $user->id, $strategy))
            ->handle(app(CatalogueImportProcessor::class));
    }

    public function test_owner_can_create_product_declare_catalogue_and_receive_catalogue_invoice(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Maize Flour 2kg',
            'sku' => 'MF-2KG',
            'barcode' => '6161100000012',
            'brand' => 'Jogoo',
            'category' => 'Dry goods',
            'base_unit' => 'piece',
            'packaging_unit' => 'carton',
            'packaging_factor' => 12,
            'cost_price' => 150,
            'selling_price' => 220,
        ])->assertCreated()
            ->assertJsonPath('data.sku', 'MF-2KG')
            ->assertJsonPath('data.category.name', 'Dry goods')
            ->assertJsonPath('data.packaging_factor', 12)
            ->assertJsonPath('data.selling_price', 220)
            ->assertJsonPath('data.variants.0.attributes.retail_price', 220)
            ->json('data');

        $this->assertDatabaseHas('unit_conversions', ['factor' => 12]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'product.created']);

        $summary = $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue")
            ->assertOk()
            ->assertJsonPath('data.product_count', 1)
            ->assertJsonPath('data.current_version.version_number', 1)
            ->assertJsonPath('data.readiness.ready', true)
            ->json('data');

        $this->as($owner, $tenant)->getJson('/api/v1/dashboard')
            ->assertOk()
            ->assertJsonPath('data.onboarding.catalogue_ready', true);

        $estimate = $this->as($owner, $tenant)->getJson('/api/v1/catalogue-pricing/estimate?product_count=100')
            ->assertOk()
            ->assertJsonPath('data.total', 100)
            ->json('data');
        $this->assertSame('KES', $estimate['currency']);

        $declaration = $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogues/{$summary['id']}/declarations",
            [
                'declaration_text' => 'I confirm the catalogue products, units and barcodes are accurate.',
                'exceptions' => 'Two new flavours are pending supplier confirmation.',
                'confirm_accuracy' => true,
            ],
        )->assertCreated()
            ->assertJsonPath('data.invoice.total', 100)
            ->assertJsonPath('data.declaration.version_number', 1)
            ->json('data');

        $this->assertSame('issued', $declaration['invoice']['status']);
        $this->assertDatabaseHas('catalogue_declarations', ['tenant_id' => $tenant->id]);
        $this->assertDatabaseHas('catalogue_invoices', ['tenant_id' => $tenant->id, 'status' => 'issued']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.declared']);

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue")
            ->assertOk()
            ->assertJsonPath('data.readiness.ready', true)
            ->assertJsonPath('data.confirmed', true);

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogues/{$summary['id']}/declarations",
            [
                'declaration_text' => 'Declaring the same version twice should be rejected.',
                'confirm_accuracy' => true,
            ],
        )->assertStatus(422)->assertJsonPath('error.code', 'ALREADY_DECLARED');

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}")
            ->assertOk()
            ->assertJsonPath('data.cost_price', 150)
            ->assertJsonCount(1, 'data.variants');
    }

    public function test_csv_import_is_queued_mapped_committed_and_reported(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = implode("\n", [
            'Product Name,SKU,Barcode,Category,Unit,Carton Size,Cost Price',
            'Sugar 1kg,SUG-1,6162000000011,Groceries,piece,24,120',
            'Cooking Oil 3L,OIL-3,6162000000028,Groceries,piece,6,650',
            ',MISSING-NAME,6162000000035,Groceries,piece,,80',
            'Duplicate Sugar,SUG-1,6162000000042,Groceries,piece,,120',
        ]);

        $response = $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('products.csv', $csv), 'partial_policy' => 'partial'],
            ['Accept' => 'application/json'],
        )->assertStatus(202)
            ->assertJsonPath('data.status', 'queued')
            ->assertJsonPath('data.total_rows', 0)
            ->assertJsonPath('data.valid_rows', 0)
            ->assertJsonPath('data.error_rows', 0)
            ->assertJsonPath('data.duplicate_rows', 0);

        Queue::assertPushed(ProcessCatalogueImport::class);

        $import = CatalogueImport::where('tenant_id', $tenant->id)->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}")
            ->assertOk()
            ->assertJsonPath('data.status', 'ready')
            ->assertJsonPath('data.total_rows', 4)
            ->assertJsonPath('data.error_rows', 2)
            ->assertJsonPath('data.mapping.name', 'Product Name')
            ->assertJsonPath('data.mapping.sku', 'SKU')
            ->assertJsonPath('data.mapping.packaging_factor', 'Carton Size');

        $errors = $this->as($owner, $tenant)->get("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/errors");
        $errors->assertOk();
        $this->assertStringContainsString('Product name is required', $errors->getContent());

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit",
            ['duplicate_strategy' => 'skip'],
        )->assertStatus(202)
            ->assertJsonPath('data.status', 'committing');

        $this->runCommitJob($import, $owner, 'skip');

        $version = CatalogueVersion::findOrFail($import->fresh()->committed_version_id);
        $this->assertSame(2, $version->product_count);

        $this->assertDatabaseHas('products', ['name' => 'Sugar 1kg']);
        $this->assertDatabaseHas('product_variants', ['sku' => 'SUG-1']);
        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.import.committed']);

        $catalogue = Catalogue::where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertNotNull($catalogue->current_version_id);
        $this->assertNull($catalogue->confirmed_at);

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit",
            ['duplicate_strategy' => 'skip'],
        )->assertStatus(422);
    }

    public function test_product_creation_is_rejected_once_the_catalogue_limit_is_reached(): void
    {
        config()->set('catalogue.max_products_per_tenant', 1);

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'First Product',
            'sku' => 'P-1',
        ])->assertCreated();

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Second Product',
            'sku' => 'P-2',
        ])->assertStatus(422)
            ->assertJsonPath('error.code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['error' => ['details' => ['catalogue']]]);

        $this->assertSame(1, Product::where('tenant_id', $tenant->id)->count());
    }

    public function test_import_commit_skips_products_beyond_the_catalogue_limit(): void
    {
        Queue::fake();
        Storage::fake('local');
        config()->set('catalogue.max_products_per_tenant', 2);

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        // One product already exists, leaving room for exactly one more.
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Existing Product',
            'sku' => 'EX-1',
        ])->assertCreated();

        $csv = implode("\n", [
            'Product Name,SKU,Unit',
            'New Product A,NEW-A,piece',
            'New Product B,NEW-B,piece',
            'Existing Product,EX-1,piece',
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
            ['duplicate_strategy' => 'skip'],
        )->assertStatus(202);

        $this->runCommitJob($import, $owner, 'skip');

        // Only the first new product fits under the cap; the rest are skipped
        // while rows matching existing products still update normally.
        $this->assertSame(2, Product::where('tenant_id', $tenant->id)->count());
        $this->assertDatabaseHas('products', ['tenant_id' => $tenant->id, 'name' => 'New Product A']);
        $this->assertDatabaseMissing('products', ['tenant_id' => $tenant->id, 'name' => 'New Product B']);
        $this->assertDatabaseHas('product_variants', ['sku' => 'EX-1']);

        $version = CatalogueVersion::findOrFail($import->fresh()->committed_version_id);
        $this->assertStringContainsString('skipped', (string) $version->notes);
    }

    public function test_catalogue_export_requires_the_export_permission(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        // View-only roles cannot export the catalogue.
        $this->as($cashier, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export")
            ->assertForbidden();

        $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export")
            ->assertOk()
            ->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    }

    public function test_catalogue_template_and_export_download_excel_workbooks(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $otherOwner = $this->memberOf($otherTenant);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Maize & Beans',
            'sku' => 'MAIZE-BEANS',
            'base_unit' => 'piece',
            'cost_price' => 73.25,
        ])->assertCreated();
        $this->as($otherOwner, $otherTenant)->postJson("/api/v1/tenants/{$otherTenant->uuid}/products", [
            'name' => 'Other tenant product',
            'sku' => 'OTHER-001',
            'base_unit' => 'piece',
        ])->assertCreated();

        $template = $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/template")
            ->assertOk()
            ->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $this->assertStringContainsString(
            'catalogue-import-template.xlsx',
            (string) $template->baseResponse->headers->get('content-disposition'),
        );
        $templateBody = $template->streamedContent();
        $this->assertStringStartsWith('PK', $templateBody);
        $templatePath = tempnam(sys_get_temp_dir(), 'catalogue-template-');
        $this->assertNotFalse($templatePath);
        file_put_contents($templatePath, $templateBody);
        $templateArchive = new ZipArchive;
        $this->assertSame(true, $templateArchive->open($templatePath));
        $templateSheet = $templateArchive->getFromName('xl/worksheets/sheet1.xml');
        $templateArchive->close();
        unlink($templatePath);
        $this->assertIsString($templateSheet);
        $this->assertStringContainsString('Coca-Cola 500ml', $templateSheet);
        $this->assertStringContainsString('SKU-1001', $templateSheet);
        $this->assertStringContainsString('sparkling soft drink', $templateSheet);

        $export = $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export")
            ->assertOk()
            ->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $exportBody = $export->streamedContent();
        $path = tempnam(sys_get_temp_dir(), 'catalogue-test-');
        $this->assertNotFalse($path);
        file_put_contents($path, $exportBody);
        $archive = new ZipArchive;
        $this->assertSame(true, $archive->open($path));
        $worksheet = $archive->getFromName('xl/worksheets/sheet1.xml');
        $archive->close();
        unlink($path);

        $this->assertIsString($worksheet);
        $this->assertStringContainsString('Maize &amp; Beans', $worksheet);
        $this->assertStringContainsString('MAIZE-BEANS', $worksheet);
        $this->assertStringContainsString('Cost price', $worksheet);
        $this->assertStringNotContainsString('Other tenant product', $worksheet);

        // Export filters narrow the workbook the same way the list filters do.
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Discontinued Widget',
            'sku' => 'WIDGET-OLD',
            'base_unit' => 'piece',
            'status' => 'discontinued',
        ])->assertCreated();

        $filtered = $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export?status=discontinued")
            ->assertOk();
        $filteredPath = tempnam(sys_get_temp_dir(), 'catalogue-filtered-');
        $this->assertNotFalse($filteredPath);
        file_put_contents($filteredPath, $filtered->streamedContent());
        $filteredArchive = new ZipArchive;
        $this->assertSame(true, $filteredArchive->open($filteredPath));
        $filteredSheet = $filteredArchive->getFromName('xl/worksheets/sheet1.xml');
        $filteredArchive->close();
        unlink($filteredPath);

        $this->assertIsString($filteredSheet);
        $this->assertStringContainsString('Discontinued Widget', $filteredSheet);
        $this->assertStringNotContainsString('Maize &amp; Beans', $filteredSheet);

        $searched = $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export?search=WIDGET-OLD")
            ->assertOk();
        $searchedPath = tempnam(sys_get_temp_dir(), 'catalogue-searched-');
        $this->assertNotFalse($searchedPath);
        file_put_contents($searchedPath, $searched->streamedContent());
        $searchedArchive = new ZipArchive;
        $this->assertSame(true, $searchedArchive->open($searchedPath));
        $searchedSheet = $searchedArchive->getFromName('xl/worksheets/sheet1.xml');
        $searchedArchive->close();
        unlink($searchedPath);

        $this->assertIsString($searchedSheet);
        $this->assertStringContainsString('WIDGET-OLD', $searchedSheet);
        $this->assertStringNotContainsString('MAIZE-BEANS', $searchedSheet);

        $this->as($owner, $tenant)
            ->get("/api/v1/tenants/{$tenant->uuid}/catalogue/export?status=bogus")
            ->assertStatus(422);
    }

    public function test_duplicate_rows_can_be_updated_on_a_second_import(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('one.csv', "Name,SKU,Unit\nSoap Bar,SOAP-1,piece\n")],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit")
            ->assertStatus(202);
        $this->runCommitJob($import, $owner);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('two.csv', "Name,SKU,Unit\nSoap Bar XL,SOAP-1,piece\nTowel,TOW-1,piece\n")],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $second = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($second);

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$second->uuid}")
            ->assertOk()
            ->assertJsonPath('data.duplicate_rows', 1)
            ->assertJsonPath('data.valid_rows', 1);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$second->uuid}/commit", [
            'duplicate_strategy' => 'update',
        ])->assertStatus(202);
        $this->runCommitJob($second, $owner, 'update');

        $this->assertDatabaseHas('products', ['name' => 'Soap Bar XL']);
        $this->assertDatabaseHas('product_variants', ['sku' => 'TOW-1']);
    }

    public function test_import_quantity_creates_opening_stock_and_stock_is_visible_by_permission(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $reader = $this->memberOf($tenant, 'tenant-read-only');

        StockLocation::create(['tenant_id' => $tenant->id, 'name' => 'Shop floor']);

        $csv = implode("\n", [
            'Product Name,SKU,Category,Subcategory,Unit,Opening Stock Quantity',
            'Sugar 1kg,SUG-1,Groceries,Baking,piece,50',
            'Soap Bar,SOAP-1,Personal care,Soaps,piece,20',
        ]);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('stock.csv', $csv), 'partial_policy' => 'partial'],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit",
        )->assertStatus(202);
        $this->runCommitJob($import, $owner);

        $this->assertDatabaseHas('inventory_movements', [
            'tenant_id' => $tenant->id,
            'type' => 'opening',
            'source' => 'import',
            'status' => 'posted',
        ]);
        $this->assertDatabaseHas('inventory_movement_lines', ['quantity' => 50]);
        $this->assertDatabaseHas('inventory_movement_lines', ['quantity' => 20]);
        $this->assertDatabaseHas('inventory_balances', ['quantity' => 50]);
        $this->assertDatabaseHas('inventory_balances', ['quantity' => 20]);

        $category = ProductCategory::where('tenant_id', $tenant->id)->where('name', 'Baking')->firstOrFail();
        $this->assertNotNull($category->parent_id);
        $this->assertSame('Groceries', $category->parent->name);
        $this->assertDatabaseHas('products', ['name' => 'Sugar 1kg', 'category_id' => $category->id]);

        $ownerView = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products")
            ->assertOk();
        $sugar = collect($ownerView->json('data'))->firstWhere('name', 'Sugar 1kg');
        $this->assertSame(50.0, (float) $sugar['stock_on_hand']);

        $readerView = $this->as($reader, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products")
            ->assertOk();
        $readerSugar = collect($readerView->json('data'))->firstWhere('name', 'Sugar 1kg');
        $this->assertArrayNotHasKey('stock_on_hand', $readerSugar);
    }

    public function test_import_selling_price_is_stored_on_the_variant_and_invalid_prices_are_rejected(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = implode("\n", [
            'Product Name,SKU,Selling Price,Retail',
            'Widget,W-1,250,999',
            'Gadget,G-1,not-a-price,',
        ]);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('prices.csv', $csv)],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}")
            ->assertOk()
            ->assertJsonPath('data.mapping.selling_price', 'Selling Price')
            ->assertJsonPath('data.error_rows', 1);

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit",
        )->assertStatus(202);
        $this->runCommitJob($import, $owner);

        $variant = ProductVariant::where('tenant_id', $tenant->id)->where('sku', 'W-1')->firstOrFail();
        $this->assertSame(250.0, (float) $variant->attributes['retail_price']);
        $this->assertDatabaseMissing('products', ['name' => 'Gadget']);
    }

    public function test_priced_pos_options_require_more_than_one_active_branch(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $payload = [
            'name' => 'Meal Pack',
            'sku' => 'MEAL-1',
            'base_unit' => 'piece',
            'pos_options' => [
                ['id' => 'large', 'label' => 'Large (+200)', 'price' => 200],
            ],
        ];

        // No branches at all: a single selling price only.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", $payload)
            ->assertUnprocessable()
            ->assertJsonPath('error.details.pos_options.0', 'Your business has one active branch, so each product can only have one selling price. Remove the option prices or add another branch.');

        // Exactly one active branch: still one selling price.
        Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main', 'status' => 'active']);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", $payload)
            ->assertUnprocessable()
            ->assertJsonPath('error.details.pos_options.0', 'Your business has one active branch, so each product can only have one selling price. Remove the option prices or add another branch.');

        // A second active branch unlocks priced options.
        Branch::create(['tenant_id' => $tenant->id, 'name' => 'Branch 2', 'status' => 'active']);
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", $payload)
            ->assertCreated();

        // Unpriced options are always allowed.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
                'name' => 'Free Add-on Product',
                'sku' => 'FREE-1',
                'base_unit' => 'piece',
                'pos_options' => [
                    ['id' => 'note', 'label' => 'Extra note', 'price' => 0],
                ],
            ])
            ->assertCreated();
    }

    public function test_selling_price_is_immutable_once_set_but_can_be_set_once(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Sugar 1kg',
            'sku' => 'SUG-IMM',
            'base_unit' => 'piece',
            'selling_price' => 150,
        ])->assertCreated()->json('data');

        // Changing the price via attributes is rejected.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}", [
                'attributes' => ['retail_price' => 999],
            ])
            ->assertUnprocessable()
            ->assertJsonPath('error.details.attributes.0', 'Selling prices cannot be changed after a product is created.');

        // Resending unrelated attributes keeps the stored price.
        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}", [
                'attributes' => ['colour' => 'white'],
            ])
            ->assertOk();

        $variant = ProductVariant::where('tenant_id', $tenant->id)->where('sku', 'SUG-IMM')->firstOrFail();
        $this->assertSame(150.0, (float) $variant->attributes['retail_price']);
        $this->assertSame('white', $variant->attributes['colour']);

        // A product created without a price can still receive its first one.
        $unpriced = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Unpriced Item',
            'sku' => 'UNP-1',
            'base_unit' => 'piece',
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$unpriced['id']}", [
                'attributes' => ['retail_price' => 80],
            ])
            ->assertOk();

        $this->assertSame(
            80.0,
            (float) ProductVariant::where('tenant_id', $tenant->id)->where('sku', 'UNP-1')->firstOrFail()->attributes['retail_price'],
        );

        // selling_price sets the first price on an unpriced product and is
        // rejected once a different price already exists.
        $neverPriced = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Never Priced',
            'sku' => 'NOP-1',
            'base_unit' => 'piece',
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$neverPriced['id']}", [
                'selling_price' => 95,
            ])
            ->assertOk()
            ->assertJsonPath('data.selling_price', 95);

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$neverPriced['id']}", [
                'selling_price' => 120,
            ])
            ->assertUnprocessable();
    }

    public function test_import_update_strategy_never_changes_an_existing_selling_price(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('prices-one.csv', "Product Name,SKU,Selling Price\nWidget,W-PR,100\n")],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $first = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($first);
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$first->uuid}/commit")
            ->assertStatus(202);
        $this->runCommitJob($first, $owner);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            ['file' => UploadedFile::fake()->createWithContent('prices-two.csv', "Product Name,SKU,Selling Price,Category,Subcategory\nWidget,W-PR,250,Tools,Hardware\n")],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $second = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($second);
        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$second->uuid}/commit", [
            'duplicate_strategy' => 'update',
        ])->assertStatus(202);
        $this->runCommitJob($second, $owner, 'update');

        $variant = ProductVariant::where('tenant_id', $tenant->id)->where('sku', 'W-PR')->firstOrFail();
        $this->assertSame(100.0, (float) $variant->attributes['retail_price']);
        // Non-price attributes still update normally.
        $this->assertSame('Hardware', $variant->attributes['subcategory']);
    }

    public function test_chunked_upload_assembles_the_file_and_queues_processing(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = "Name,SKU,Unit\nWidget,W-1,piece\nGadget,G-1,piece\n".str_repeat("Pad item,PAD-1,piece\n", 120);
        $chunkSize = 1024;
        $totalChunks = (int) ceil(strlen($csv) / $chunkSize);
        $this->assertGreaterThan(1, $totalChunks);

        $init = $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/uploads",
            [
                'filename' => 'big-catalogue.csv',
                'size' => strlen($csv),
                'partial_policy' => 'partial',
                'chunk_size' => $chunkSize,
            ],
        )->assertCreated()
            ->assertJsonPath('data.chunk_size', $chunkSize)
            ->json('data.upload_id');

        $this->assertIsString($init);

        for ($index = 0; $index < $totalChunks; $index++) {
            $this->as($owner, $tenant)->post(
                "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/uploads/{$init}/chunks",
                [
                    'index' => $index,
                    'chunk' => UploadedFile::fake()->createWithContent(
                        "part-{$index}",
                        (string) substr($csv, $index * $chunkSize, $chunkSize),
                    ),
                ],
                ['Accept' => 'application/json'],
            )->assertCreated()
                ->assertJsonPath('data.received', $index);
        }

        $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports/uploads/{$init}/complete",
            [],
        )->assertStatus(202)
            ->assertJsonPath('data.status', 'queued')
            ->assertJsonPath('data.original_name', 'big-catalogue.csv');

        Queue::assertPushed(ProcessCatalogueImport::class);

        $import = CatalogueImport::latest('id')->firstOrFail();
        $this->assertSame(strlen($csv), $import->size);

        app(CatalogueImportProcessor::class)->process($import);

        $this->assertSame('ready', $import->fresh()->status);
        $this->assertSame(122, $import->fresh()->total_rows);
    }

    public function test_all_or_nothing_commit_is_blocked_while_errors_exist(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $this->as($owner, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/imports",
            [
                'file' => UploadedFile::fake()->createWithContent('strict.csv', "Name,SKU\nGood,GOOD-1\n,BAD-1\n"),
                'partial_policy' => 'all_or_nothing',
            ],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = CatalogueImport::latest('id')->firstOrFail();
        app(CatalogueImportProcessor::class)->process($import);

        $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/imports/{$import->uuid}/commit")
            ->assertStatus(422);

        $this->assertDatabaseMissing('products', ['name' => 'Good']);
    }

    public function test_xlsx_rows_are_read_with_inline_strings(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'brathamatu-xlsx-').'.xlsx';
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
        $sheet = <<<'XML'
<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">
      <c r="A1" t="inlineStr"><is><t>Product Name</t></is></c>
      <c r="B1" t="inlineStr"><is><t>SKU</t></is></c>
      <c r="C1" t="inlineStr"><is><t>Unit</t></is></c>
    </row>
    <row r="2">
      <c r="A2" t="inlineStr"><is><t>Salt 1kg</t></is></c>
      <c r="B2" t="inlineStr"><is><t>SALT-1</t></is></c>
      <c r="C2" t="inlineStr"><is><t>piece</t></is></c>
    </row>
  </sheetData>
</worksheet>
XML;
        $zip->addFromString('xl/worksheets/sheet1.xml', $sheet);
        $zip->close();

        $parsed = app(TabularFileReader::class)->read($path, 'xlsx');

        $this->assertSame(['Product Name', 'SKU', 'Unit'], $parsed['headers']);
        $this->assertSame('Salt 1kg', $parsed['rows'][0]['Product Name']);
        $this->assertSame('SALT-1', $parsed['rows'][0]['SKU']);

        @unlink($path);
    }

    public function test_platform_admin_can_configure_catalogue_pricing_policy(): void
    {
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->getJson('/api/v1/platform/catalogue-pricing')
            ->assertOk()
            ->assertJsonPath('data.policy.pricing_model', 'banded')
            ->assertJsonPath('data.policy.max_charge', 2000);

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->patchJson('/api/v1/platform/catalogue-pricing', ['max_charge' => 2500])
            ->assertOk()
            ->assertJsonPath('data.max_charge', 2500)
            ->assertJsonCount(2, 'data.versions');

        $this->withToken($admin->createToken('test')->plainTextToken)
            ->getJson('/api/v1/catalogue-pricing/estimate?product_count=6000')
            ->assertOk()
            ->assertJsonPath('data.total', 2500);

        $this->assertDatabaseHas('audit_logs', ['action' => 'catalogue.pricing.updated']);
    }

    public function test_catalogue_records_are_tenant_isolated_and_permission_guarded(): void
    {
        $tenantA = Tenant::create(['name' => 'Tenant A', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Tenant B', 'status' => 'active']);
        $ownerA = $this->memberOf($tenantA);
        $ownerB = $this->memberOf($tenantB);
        $readOnly = $this->memberOf($tenantA, 'tenant-read-only');

        $product = $this->as($ownerA, $tenantA)->postJson("/api/v1/tenants/{$tenantA->uuid}/products", [
            'name' => 'Private Product',
            'sku' => 'PRIV-1',
        ])->assertCreated()->json('data');

        $this->as($ownerB, $tenantB)
            ->getJson("/api/v1/tenants/{$tenantB->uuid}/products/{$product['id']}")
            ->assertNotFound();

        $this->as($ownerB, $tenantB)
            ->getJson("/api/v1/tenants/{$tenantB->uuid}/products")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->as($readOnly, $tenantA)
            ->postJson("/api/v1/tenants/{$tenantA->uuid}/products", ['name' => 'Nope', 'sku' => 'NOPE-1'])
            ->assertStatus(403);

        $this->as($readOnly, $tenantA)
            ->getJson("/api/v1/tenants/{$tenantA->uuid}/catalogue")
            ->assertOk()
            ->assertJsonPath('data.product_count', 1);

        $this->assertTrue(Product::where('tenant_id', $tenantA->id)->where('name', 'Private Product')->exists());
        $this->assertDatabaseMissing('products', ['tenant_id' => $tenantB->id, 'name' => 'Private Product']);
    }

    public function test_product_update_publishes_version_audits_and_returns_object_attributes(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Sugar 1kg',
            'sku' => 'SUG-1KG',
            'brand' => 'Kabras',
            'category' => 'Sugar',
            'base_unit' => 'pack',
            'cost_price' => 160,
        ])->assertCreated()
            ->assertJsonPath('data.variants.0.attributes', [])
            ->json('data');

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}", [
            'name' => 'Sugar 1kg Refined',
            'attributes' => ['colour' => 'white'],
            'status' => 'active',
        ])->assertOk()
            ->assertJsonPath('data.name', 'Sugar 1kg Refined')
            ->assertJsonPath('data.version_created', true)
            ->assertJsonPath('data.variants.0.attributes.colour', 'white');

        $this->assertDatabaseHas('audit_logs', ['action' => 'product.updated']);
        $this->assertDatabaseHas('products', ['tenant_id' => $tenant->id, 'name' => 'Sugar 1kg Refined']);

        $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/catalogue")
            ->assertOk()
            ->assertJsonPath('data.current_version.version_number', 2);
    }

    public function test_discontinued_product_can_be_reactivated_with_its_variants(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Cooking Oil 1L',
            'sku' => 'OIL-1L',
            'base_unit' => 'bottle',
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)->deleteJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}")
            ->assertOk()
            ->assertJsonPath('data.status', 'discontinued');

        $this->assertDatabaseHas('product_variants', [
            'tenant_id' => $tenant->id,
            'sku' => 'OIL-1L',
            'status' => 'inactive',
        ]);

        $this->as($owner, $tenant)->patchJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}", [
            'status' => 'active',
        ])->assertOk()
            ->assertJsonPath('data.status', 'active');

        $this->assertDatabaseHas('products', ['uuid' => $product['id'], 'status' => 'active']);
        $this->assertDatabaseHas('product_variants', [
            'tenant_id' => $tenant->id,
            'sku' => 'OIL-1L',
            'status' => 'active',
        ]);
        $this->assertDatabaseHas('audit_logs', ['action' => 'product.updated']);
    }

    public function test_phase_three_attributes_signals_and_recommendation_approval_are_tenant_safe(): void
    {
        $tenant = Tenant::create(['name' => 'Intelligence Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $reviewer = $this->memberOf($tenant);

        $attribute = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/attributes", [
            'key' => 'pack_size',
            'label' => 'Pack size',
            'value_type' => 'string',
            'allowed_values' => ['small', 'medium', 'large'],
        ])->assertCreated()
            ->assertJsonPath('data.key', 'pack_size')
            ->json('data');

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Milk 1L',
            'sku' => 'MILK-1L',
            'brand' => 'Fresh Dairy',
            'category' => 'Dairy',
            'base_unit' => 'bottle',
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)->putJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/attributes/{$attribute['id']}/products/{$product['id']}",
            ['value' => 'medium'],
        )->assertOk()->assertJsonPath('data.value', 'medium');

        $analysis = $this->as($owner, $tenant)->postJson(
            "/api/v1/tenants/{$tenant->uuid}/catalogue/intelligence/analyze",
            ['product_id' => $product['id']],
        )->assertOk()
            ->assertJsonPath('data.products_analyzed', 1)
            ->json('data');
        $this->assertGreaterThanOrEqual(1, $analysis['recommendations_created']);

        $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}/classification-signals")
            ->assertOk()
            ->assertJsonStructure(['data' => [['id', 'source', 'key', 'value', 'confidence', 'evidence']]]);

        $productId = Product::where('tenant_id', $tenant->id)->where('uuid', $product['id'])->value('id');
        $recommendation = CatalogueRecommendation::query()
            ->where('tenant_id', $tenant->id)
            ->where('product_id', $productId)
            ->where('status', 'pending')
            ->first();
        $this->assertNotNull($recommendation);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/recommendations/{$recommendation->uuid}/approve")
            ->assertStatus(422);

        $this->as($reviewer, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/catalogue/recommendations/{$recommendation->uuid}/approve", [
                'reason' => 'Reviewed and accepted after checking the dairy product.',
            ])
            ->assertOk()
            ->assertJsonPath('data.status', 'approved');

        $this->assertDatabaseHas('catalogue_recommendations', [
            'tenant_id' => $tenant->id,
            'uuid' => $recommendation->uuid,
            'status' => 'approved',
        ]);
        $this->assertDatabaseHas('catalogue_attribute_definitions', [
            'tenant_id' => $tenant->id,
            'key' => 'pack_size',
        ]);
        $this->assertDatabaseHas('catalogue_attribute_values', [
            'tenant_id' => $tenant->id,
            'attribute_definition_id' => CatalogueAttributeDefinition::where('tenant_id', $tenant->id)->where('key', 'pack_size')->value('id'),
        ]);
    }

    public function test_custom_unit_accepts_and_returns_description_and_example(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $created = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/units", [
            'code' => 'sachet',
            'name' => 'Sachet',
            'dimension' => 'count',
            'factor_to_base' => 1,
            'description' => 'A small sealed packet, counted as one item.',
            'example' => 'a 20 g shampoo sachet',
        ])->assertCreated()
            ->assertJsonPath('data.code', 'sachet')
            ->assertJsonPath('data.description', 'A small sealed packet, counted as one item.')
            ->assertJsonPath('data.example', 'a 20 g shampoo sachet')
            ->json('data');

        $this->assertDatabaseHas('units_of_measure', [
            'tenant_id' => $tenant->id,
            'code' => 'sachet',
            'description' => 'A small sealed packet, counted as one item.',
        ]);

        $directory = $this->as($owner, $tenant)->getJson("/api/v1/tenants/{$tenant->uuid}/units")
            ->assertOk()
            ->json('data.units');

        $unit = collect($directory)->firstWhere('code', 'sachet');
        $this->assertSame('A small sealed packet, counted as one item.', $unit['description']);
        $this->assertSame('a 20 g shampoo sachet', $unit['example']);

        $piece = collect($directory)->firstWhere('code', 'piece');
        $this->assertNotEmpty($piece['description']);
        $this->assertNotEmpty($piece['example']);
    }

    public function test_product_can_grow_additional_sellable_variants_with_own_unit_and_price(): void
    {
        $tenant = Tenant::create(['name' => 'Kibera Butchery', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $product = $this->as($owner, $tenant)->postJson("/api/v1/tenants/{$tenant->uuid}/products", [
            'name' => 'Beef',
            'sku' => 'BEEF-KG',
            'variant_name' => 'per kg',
            'base_unit' => 'kg',
            'selling_price' => 600,
        ])->assertCreated()->json('data');

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}/variants", [
                'variant_name' => '500g pack',
                'sku' => 'BEEF-500G',
                'base_unit' => 'pack',
                'selling_price' => 300,
            ])
            ->assertCreated()
            ->assertJsonPath('data.variants_count', 2);

        $variants = ProductVariant::where('tenant_id', $tenant->id)
            ->whereHas('product', fn ($query) => $query->where('uuid', $product['id']))
            ->with('baseUnit')
            ->get();

        $this->assertCount(2, $variants);
        $pack = $variants->firstWhere('sku', 'BEEF-500G');
        $this->assertSame('500g pack', $pack->name);
        $this->assertSame('pack', $pack->baseUnit->code);
        $this->assertSame(300.0, (float) $pack->attributes['retail_price']);

        // Duplicate SKUs are still rejected across the whole catalogue.
        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/products/{$product['id']}/variants", [
                'variant_name' => '1kg pack',
                'sku' => 'BEEF-KG',
                'selling_price' => 600,
            ])
            ->assertUnprocessable();

        // Both variants are searchable and sellable through POS.
        $capability = BusinessCapability::query()->where('slug', 'pos.sales')->first();
        if ($capability) {
            TenantEntitlement::query()->create([
                'tenant_id' => $tenant->id,
                'capability_entitlement_id' => $capability->entitlement->id,
                'status' => 'active',
                'value' => true,
            ]);
        }

        $terminal = $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/pos/terminals", ['name' => 'Till 1'])
            ->assertCreated()
            ->json('data');

        $search = $this->as($owner, $tenant)->getJson(
            "/api/v1/tenants/{$tenant->uuid}/pos/products?terminal_id={$terminal['id']}&search=Beef",
        )->assertOk()->json('data');

        $beef = collect($search['products'] ?? [])->firstWhere('name', 'Beef');
        $this->assertNotNull($beef);
        $this->assertSame(2, $beef['variants_count']);
        $this->assertEqualsCanonicalizing(
            ['BEEF-KG', 'BEEF-500G'],
            collect($beef['variants'])->pluck('sku')->all(),
        );
    }
}
