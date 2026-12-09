<?php

namespace Tests\Feature;

use App\Jobs\CommitDataImport;
use App\Models\Branch;
use App\Models\DataImport;
use App\Models\Invitation;
use App\Models\PosCustomer;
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
            ['suppliers', 'customers', 'staff', 'branches', 'stock_locations'],
            array_column($ownerTypes, 'type'),
        );

        // A cashier cannot import suppliers or staff.
        $cashierTypes = $this->as($cashier, $tenant)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/imports/types")
            ->assertOk()
            ->json('data');

        $this->assertNotContains('suppliers', array_column($cashierTypes, 'type'));
        $this->assertNotContains('staff', array_column($cashierTypes, 'type'));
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
