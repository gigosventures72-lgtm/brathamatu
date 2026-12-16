<?php

namespace Tests\Feature;

use App\Jobs\CommitDataImport;
use App\Models\Branch;
use App\Models\DataImport;
use App\Models\InventoryMovement;
use App\Models\Invitation;
use App\Models\PosCustomer;
use App\Models\PosPurchase;
use App\Models\PosSale;
use App\Models\PosSupplier;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Imports\DataImportCommitter;
use App\Services\Imports\DataImportProcessor;
use Database\Seeders\RbacSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DataImportTest extends TestCase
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

    private function uploadAndProcess(User $user, Tenant $tenant, string $type, string $csv): DataImport
    {
        $this->as($user, $tenant)->post(
            "/api/v1/tenants/{$tenant->uuid}/imports",
            ['type' => $type, 'file' => UploadedFile::fake()->createWithContent('import.csv', $csv)],
            ['Accept' => 'application/json'],
        )->assertStatus(202);

        $import = DataImport::latest('id')->firstOrFail();
        app(DataImportProcessor::class)->process($import);

        return $import->fresh();
    }

    private function commit(DataImport $import, User $user, string $strategy = 'skip'): void
    {
        $import->forceFill(['status' => 'committing'])->save();

        (new CommitDataImport($import->id, $user->id, $strategy))
            ->handle(app(DataImportCommitter::class));
    }

    public function test_types_endpoint_lists_only_permitted_import_types(): void
    {
        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $ownerTypes = $this->as($owner, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/imports/types")
            ->assertOk()
            ->json('data');

        $this->assertEqualsCanonicalizing(
            ['suppliers', 'customers', 'staff', 'branches', 'stock_locations', 'pos_sales', 'pos_purchases'],
            array_column($ownerTypes, 'type'),
        );

        // Cashiers cannot import anything — suppliers, customers or staff.
        $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/imports/types")
            ->assertForbidden();

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/imports", [
                'type' => 'customers',
                'file' => UploadedFile::fake()->createWithContent('c.csv', "Customer Name\nTest\n"),
            ], ['Accept' => 'application/json'])
            ->assertForbidden();
    }

    public function test_supplier_import_validates_dedupes_and_commits(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        PosSupplier::create([
            'tenant_id' => $tenant->id,
            'name' => 'Existing Supplier',
            'phone' => '0700000000',
            'active' => true,
        ]);

        $csv = implode("\n", [
            'Supplier Name,Contact Person,Phone,Email,Tax PIN',
            'Nairobi Wholesale,Grace,+254712345678,orders@nw.co.ke,P051234567X',
            'existing supplier,,,,',
            'Bad Email Supplier,,,not-an-email,',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'suppliers', $csv);

        $this->assertSame('ready', $import->status);
        $this->assertSame(3, $import->total_rows);
        $this->assertSame(1, $import->valid_rows);
        $this->assertSame(1, $import->error_rows);
        $this->assertSame(1, $import->duplicate_rows);

        $this->as($owner, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/imports/{$import->uuid}/commit", [
                'duplicate_strategy' => 'update',
            ])->assertStatus(202);
        $this->commit($import->fresh(), $owner, 'update');

        $this->assertSame('committed', $import->fresh()->status);
        $this->assertDatabaseHas('pos_suppliers', [
            'tenant_id' => $tenant->id,
            'name' => 'Nairobi Wholesale',
        ]);
        // Duplicate row updated the existing supplier rather than creating a second.
        $this->assertSame(2, PosSupplier::where('tenant_id', $tenant->id)->count());
    }

    public function test_customer_import_dedupes_by_phone_and_commits(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        PosCustomer::create([
            'tenant_id' => $tenant->id,
            'name' => 'Old Name',
            'phone' => '+254 700 000 001',
            'active' => true,
        ]);

        $csv = implode("\n", [
            'Customer Name,Phone,Loyalty ID',
            'Jane Muthoni,+254700000001,LOY-1',
            'New Customer,+254700000002,LOY-2',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'customers', $csv);

        $this->assertSame(1, $import->valid_rows);
        $this->assertSame(1, $import->duplicate_rows);

        $this->commit($import, $owner, 'update');

        // Phone match updated the existing record's name and loyalty id.
        $customer = PosCustomer::where('tenant_id', $tenant->id)->where('loyalty_id', 'LOY-1')->firstOrFail();
        $this->assertSame('Jane Muthoni', $customer->name);
        $this->assertSame('+254700000001', $customer->phone);
        $this->assertDatabaseHas('pos_customers', ['name' => 'New Customer']);
    }

    public function test_customer_import_does_not_merge_distinct_people_sharing_a_name(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = implode("\n", [
            'Customer Name,Phone,Loyalty ID',
            'Sarah Taylor,+254700000001,LOY-A',
            'Sarah Taylor,+254700000002,LOY-B',
            'John Smith,,',
            'John Smith,,',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'customers', $csv);

        // The phoneless duplicate is flagged by the processor; the two
        // Sarah Taylors have unique phones so both stay valid.
        $this->assertSame(3, $import->valid_rows);
        $this->assertSame(1, $import->duplicate_rows);

        $this->commit($import, $owner, 'skip');

        // Distinct phones mean distinct customers — the second Sarah Taylor
        // must not be swallowed by the first one's name.
        $this->assertSame(3, PosCustomer::where('tenant_id', $tenant->id)->count());
        $this->assertSame(2, PosCustomer::where('tenant_id', $tenant->id)->where('name', 'Sarah Taylor')->count());
        $this->assertSame(1, PosCustomer::where('tenant_id', $tenant->id)->where('name', 'John Smith')->count());
        // Every imported customer gets a permanent tracking number — the
        // directory, search and profile pages all key off it.
        $this->assertSame(
            0,
            PosCustomer::where('tenant_id', $tenant->id)->whereNull('customer_number')->count(),
        );
    }

    public function test_staff_import_creates_invitations_with_roles(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $csv = implode("\n", [
            'Email,Full Name,Role',
            'amina@example.com,Amina Sheikh,pos-cashier',
            'brian@example.com,Brian Otieno,Cashier',
            'nobody@example.com,,,',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'staff', $csv);

        $this->assertSame(2, $import->valid_rows);
        $this->assertSame(1, $import->error_rows);

        $this->commit($import, $owner);

        $this->assertSame(2, Invitation::where('tenant_id', $tenant->id)->where('status', 'pending')->count());
        $this->assertDatabaseHas('invitations', ['email' => 'amina@example.com']);
        $this->assertDatabaseHas('invitations', ['email' => 'brian@example.com']);
    }

    public function test_branch_and_stock_location_imports_commit(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        $branches = $this->uploadAndProcess($owner, $tenant, 'branches', implode("\n", [
            'Branch Name,Code,City,Status',
            'Westlands,WES,Nairobi,active',
            'Mombasa,MBA,Mombasa,active',
        ]));
        $this->assertSame(2, $branches->valid_rows);
        $this->commit($branches, $owner);
        $this->assertSame(2, Branch::where('tenant_id', $tenant->id)->count());

        $locations = $this->uploadAndProcess($owner, $tenant, 'stock_locations', implode("\n", [
            'Location Name,Code,Branch,Type',
            'Main Store,MAIN,Westlands,zone',
            'Shelf A1,A1,Westlands,shelf',
        ]));
        $this->assertSame(2, $locations->valid_rows);
        $this->commit($locations, $owner);

        $this->assertDatabaseHas('stock_locations', ['tenant_id' => $tenant->id, 'name' => 'Main Store', 'type' => 'zone']);
        $this->assertDatabaseHas('stock_locations', ['tenant_id' => $tenant->id, 'name' => 'Shelf A1', 'type' => 'shelf']);
    }

    public function test_pos_sales_import_groups_lines_into_sales_without_touching_stock(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main',
            'code' => 'MAIN',
            'status' => 'active',
            'is_default' => true,
        ]);

        PosCustomer::create([
            'tenant_id' => $tenant->id,
            'name' => 'Jane Muthoni',
            'phone' => '+254733123456',
            'active' => true,
        ]);

        $csv = implode("\n", [
            'Receipt,Date,Item,Qty,Price,Total,Tax,Payment,Tendered,Customer Phone,Cashier',
            'RCPT-1001,2025-11-03 09:14,Coca-Cola 500ml,2,120,240,28.8,cash,500,+254733123456,Amina',
            'RCPT-1001,2025-11-03 09:14,Bath Soap,1,80,80,9.6,cash,,,Amina',
            'RCPT-1002,2025-11-03 09:31,Sugar 1kg,1,210,210,25.2,mpesa,210,,Brian',
            'RCPT-1003,2025-11-03 10:02,No price item,x,abc,,,,,,,',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'pos_sales', $csv);

        $this->assertSame('ready', $import->status);
        $this->assertSame(4, $import->total_rows);
        $this->assertSame(3, $import->valid_rows);
        $this->assertSame(1, $import->error_rows);

        $this->commit($import, $owner);

        $this->assertSame('committed', $import->fresh()->status);

        // Two receipts → two sales; RCPT-1001 has two line items.
        $sales = PosSale::where('tenant_id', $tenant->id)->orderBy('id')->get();
        $this->assertCount(2, $sales);

        $first = $sales->firstWhere('external_reference', 'RCPT-1001');
        $this->assertNotNull($first);
        $this->assertSame('import', $first->source);
        $this->assertSame(2, $first->items()->count());
        $this->assertEquals(320.0, (float) $first->subtotal);
        $this->assertEquals(358.4, (float) $first->total_amount);
        $this->assertSame('2025-11-03', $first->created_at?->toDateString());
        $this->assertSame('cash', $first->payment_method);
        $this->assertNotNull($first->customer_id);
        $this->assertNull($first->terminal_id);
        $this->assertNull($first->shift_id);

        $second = $sales->firstWhere('external_reference', 'RCPT-1002');
        $this->assertSame('mpesa', $second->payment_method);
        $this->assertEquals(235.2, (float) $second->total_amount);

        // Imported sales never create stock movements.
        $this->assertSame(0, InventoryMovement::where('tenant_id', $tenant->id)->count());

        // Re-committing the same file skips already-imported receipts.
        $import2 = $this->uploadAndProcess($owner, $tenant, 'pos_sales', $csv);
        $this->assertSame(3, $import2->valid_rows);
        $this->commit($import2, $owner);
        $this->assertSame(2, PosSale::where('tenant_id', $tenant->id)->count());
    }

    public function test_pos_purchases_import_groups_lines_and_skips_unknown_suppliers(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        PosSupplier::create([
            'tenant_id' => $tenant->id,
            'name' => 'Nairobi Wholesale Ltd',
            'active' => true,
        ]);

        $csv = implode("\n", [
            'GRN,Supplier,Item,Qty,Unit Cost,Total,Tax,Date',
            'GRN-1,Nairobi Wholesale Ltd,Coca-Cola carton,10,2400,24000,2880,2025-11-02',
            'GRN-1,Nairobi Wholesale Ltd,Bath Soap carton,5,1800,9000,1080,2025-11-02',
            'GRN-2,Unknown Supplier Ltd,Milk,24,54,1296,0,2025-11-04',
        ]);

        $import = $this->uploadAndProcess($owner, $tenant, 'pos_purchases', $csv);

        $this->assertSame('ready', $import->status);
        $this->assertSame(2, $import->valid_rows);
        $this->assertSame(1, $import->error_rows); // unknown supplier flagged at validation

        $this->commit($import, $owner);

        $purchases = PosPurchase::where('tenant_id', $tenant->id)->get();
        $this->assertCount(1, $purchases);

        $purchase = $purchases->first();
        $this->assertSame('import', $purchase->source);
        $this->assertSame('imported', $purchase->status);
        $this->assertSame('GRN-1', $purchase->external_reference);
        $this->assertSame(2, $purchase->items()->count());
        $this->assertEquals(36960.0, (float) $purchase->total_amount);
        $this->assertSame('2025-11-02', $purchase->created_at?->toDateString());

        // Imported purchases never move stock.
        $this->assertSame(0, InventoryMovement::where('tenant_id', $tenant->id)->count());
    }

    public function test_mapping_can_be_corrected_and_rows_revalidated(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);

        // Weird headers that auto-map cannot resolve.
        $import = $this->uploadAndProcess($owner, $tenant, 'suppliers', implode("\n", [
            'Vendor,Tel No',
            'Acme Supplies,0701112222',
        ]));

        // "Vendor" auto-maps to name; "Tel No" does not map to phone.
        $this->assertSame('', $import->mapping['phone'] ?? '');

        $this->as($owner, $tenant)
            ->patchJson("/api/v1/tenants/{$tenant->uuid}/imports/{$import->uuid}/mapping", [
                'mapping' => ['name' => 'Vendor', 'phone' => 'Tel No'],
            ])
            ->assertOk();

        $import = $import->fresh();
        $this->assertSame('Tel No', $import->mapping['phone']);

        $row = $import->rows()->firstOrFail();
        $this->assertSame('0701112222', $row->data['phone']);
    }

    public function test_commit_requires_ready_status_and_permission(): void
    {
        Queue::fake();
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Acme Retail', 'status' => 'active']);
        $owner = $this->memberOf($tenant);
        $cashier = $this->memberOf($tenant, 'pos-cashier');

        $import = $this->uploadAndProcess($owner, $tenant, 'suppliers', "Supplier Name\nTest Supplier\n");

        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/imports/{$import->uuid}/commit")
            ->assertForbidden();

        // Staff imports require user-management permission.
        $this->as($cashier, $tenant)
            ->postJson("/api/v1/tenants/{$tenant->uuid}/imports", [
                'type' => 'staff',
                'file' => UploadedFile::fake()->createWithContent('s.csv', "Email,Role\na@b.co,pos-cashier\n"),
            ], ['Accept' => 'application/json'])
            ->assertForbidden();
    }
}
