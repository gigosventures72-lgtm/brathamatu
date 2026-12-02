<?php

namespace Tests\Feature;

use App\Models\Branch;
use App\Models\ConfigurationPack;
use App\Models\ConfigurationPackVersion;
use App\Models\Department;
use App\Models\IndustryCategory;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use Database\Seeders\RbacSeeder;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class TenantBusinessProfileTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(RbacSeeder::class);
    }

    public function test_public_taxonomy_exposes_the_published_version_and_categories(): void
    {
        $response = $this->getJson('/api/v1/public/industry-taxonomy')
            ->assertOk()
            ->assertJsonPath('data.version', '1.0.0')
            ->assertJsonCount(224, 'data.categories')
            ->assertJsonPath('data.categories.0.slug', 'retail-grocery');

        $grocerySubcategory = collect($response->json('data.categories'))
            ->firstWhere('slug', 'retail-grocery-supermarkets-and-hypermarkets');
        $this->assertSame('retail-grocery', $grocerySubcategory['parent_slug']);
        $this->assertSame(
            'industry-retail-grocery-supermarkets-and-hypermarkets',
            $grocerySubcategory['configuration_pack_refs'][0],
        );

        $foodService = collect($response->json('data.categories'))
            ->firstWhere('slug', 'restaurants-food-service');
        $this->assertSame('restaurant', $foodService['profile_key']);
        $this->assertSame('table', $foodService['cart_mode']);
        $this->assertNotEmpty($foodService['recommended_features']);

        foreach ($response->json('data.categories') as $category) {
            $this->assertContains(
                $category['profile_key'],
                ['retail', 'restaurant', 'hotel', 'wholesale', 'salon', 'hardware', 'pharmacy', 'fuel'],
                $category['slug'],
            );
            $this->assertContains(
                $category['cart_mode'],
                ['retail', 'table', 'sales_invoice', 'appointment'],
                $category['slug'],
            );
            $this->assertSame(
                $category['suggested_capabilities'],
                array_column($category['recommended_features'], 'slug'),
                $category['slug'],
            );
        }
    }

    public function test_each_taxonomy_category_has_a_published_profile_pack_and_registered_suggestions(): void
    {
        $categories = IndustryCategory::query()
            ->with('taxonomyVersion')
            ->whereHas('taxonomyVersion', fn ($query) => $query->where('status', 'active'))
            ->get();

        $this->assertCount(224, $categories);
        foreach ($categories as $category) {
            $this->assertNotEmpty($category->configuration_pack_refs, $category->slug);
            $pack = ConfigurationPack::query()
                ->whereIn('slug', $category->configuration_pack_refs)
                ->first();
            $this->assertNotNull($pack, $category->slug);
            $version = ConfigurationPackVersion::query()
                ->where('configuration_pack_id', $pack->id)
                ->where('status', 'published')
                ->first();
            $this->assertNotNull($version, $category->slug);
            $this->assertArrayHasKey('business.profile', $version->configuration ?? [], $category->slug);
            foreach ($category->suggested_capabilities as $capabilitySlug) {
                $this->assertDatabaseHas('business_capabilities', ['slug' => $capabilitySlug]);
            }
        }
    }

    public function test_activities_can_be_scoped_to_branches_and_departments_without_cross_tenant_links(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);
        $owner = $this->addOwner($tenant);
        $this->addOwner($otherTenant);

        $this->withToken($owner->createToken('test')->plainTextToken);

        $grocery = $this->postJson("/api/v1/tenants/{$tenant->uuid}/activities", [
            'name' => 'Grocery',
            'category_slug' => 'retail-grocery',
        ])->assertCreated()
            ->assertJsonPath('data.is_primary', true)
            ->json('data.id');

        $bakery = $this->postJson("/api/v1/tenants/{$tenant->uuid}/activities", [
            'name' => 'Bakery',
            'category_slug' => 'food-production-bakery',
        ])->assertCreated()
            ->assertJsonPath('data.is_primary', false)
            ->json('data.id');

        $branch = $this->postJson("/api/v1/tenants/{$tenant->uuid}/branches", [
            'name' => 'Town Centre',
            'activity_ids' => [$grocery, $bakery],
        ])->assertCreated()
            ->assertJsonCount(2, 'data.activity_ids')
            ->json('data.id');

        $this->postJson("/api/v1/tenants/{$tenant->uuid}/departments", [
            'name' => 'Fresh bakery',
            'branch_id' => $branch,
            'activity_ids' => [$bakery],
        ])->assertCreated()
            ->assertJsonPath('data.activity_ids.0', $bakery);

        $this->patchJson("/api/v1/tenants/{$tenant->uuid}/branches/{$branch}", [
            'activity_ids' => [$grocery],
        ])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['activity_ids']]]);

        $foreignActivity = TenantActivity::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'Foreign activity',
            'status' => 'active',
            'is_primary' => true,
        ]);

        $this->postJson("/api/v1/tenants/{$tenant->uuid}/branches", [
            'name' => 'Invalid cross-tenant branch',
            'activity_ids' => [$foreignActivity->uuid],
        ])->assertUnprocessable()
            ->assertJsonStructure(['error' => ['details' => ['activity_ids']]]);

        $this->getJson("/api/v1/tenants/{$tenant->uuid}/activities")
            ->assertOk()
            ->assertJsonCount(2, 'data');

        $this->assertDatabaseCount('branches', 1);
    }

    public function test_tenant_activity_list_rejects_non_members(): void
    {
        $tenant = Tenant::create(['name' => 'Green Valley', 'status' => 'active']);
        $otherTenant = Tenant::create(['name' => 'Other Shop', 'status' => 'active']);
        $otherOwner = $this->addOwner($otherTenant);

        $this->withToken($otherOwner->createToken('test')->plainTextToken)
            ->getJson("/api/v1/tenants/{$tenant->uuid}/activities")
            ->assertForbidden();
    }

    public function test_super_admin_can_version_and_publish_industry_taxonomy(): void
    {
        $admin = User::factory()->create();
        $admin->assignRole('super-admin');
        $this->withToken($admin->createToken('test')->plainTextToken);

        $version = $this->postJson('/api/v1/platform/industry-taxonomies', [
            'version' => '1.1.0',
        ])->assertCreated()
            ->assertJsonPath('data.status', 'draft')
            ->json('data.id');

        $this->postJson("/api/v1/platform/industry-taxonomies/{$version}/categories", [
            'stable_key' => 'small-format-retail',
            'slug' => 'small-format-retail',
            'parent_slug' => 'retail-grocery',
            'name' => 'Small-format retail',
            'description' => 'Small stores and convenience shops.',
            'risk_classification' => 'low',
            'sort_order' => 1000,
        ])->assertCreated()
            ->assertJsonPath('data.parent_slug', 'retail-grocery');

        $categoryId = IndustryCategory::query()
            ->where('industry_taxonomy_version_id', $version)
            ->where('slug', 'small-format-retail')
            ->value('id');
        $this->patchJson("/api/v1/platform/industry-taxonomies/{$version}/categories/{$categoryId}", [
            'name' => 'Convenience retail',
        ])->assertOk()
            ->assertJsonPath('data.name', 'Convenience retail');

        $this->postJson("/api/v1/platform/industry-taxonomies/{$version}/publish")
            ->assertOk()
            ->assertJsonPath('data.status', 'active');

        $response = $this->getJson('/api/v1/public/industry-taxonomy')
            ->assertOk()
            ->assertJsonPath('data.version', '1.1.0');
        $this->assertSame(
            'Convenience retail',
            collect($response->json('data.categories'))->firstWhere('slug', 'small-format-retail')['name'],
        );
    }

    public function test_legacy_tenant_creation_keeps_single_activity_and_stocktaking_defaults(): void
    {
        $owner = User::factory()->create();
        $this->withToken($owner->createToken('test')->plainTextToken)
            ->postJson('/api/v1/tenants', [
                'name' => 'Legacy Shop',
                'industry' => 'Retail',
            ])
            ->assertCreated()
            ->assertJsonPath('data.requested_modules.0', 'stocktaking')
            ->assertJsonPath('data.activities.0.name', 'Retail')
            ->assertJsonPath('data.activities.0.is_primary', true);
    }

    public function test_phase_one_migration_backfills_existing_tenants_and_locations(): void
    {
        $migration = require database_path('migrations/2026_11_21_000000_create_industry_and_multi_activity_foundation.php');
        $migration->down();

        // MySQL preserves earlier DDL when a later statement in a migration fails.
        Schema::create('industry_taxonomy_versions', function (Blueprint $table): void {
            $table->id();
            $table->string('version')->unique();
            $table->string('status')->default('draft');
            $table->timestamp('published_at')->nullable();
            $table->timestamps();
        });
        Schema::create('industry_categories', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('industry_taxonomy_version_id')->constrained()->cascadeOnDelete();
            $table->string('stable_key');
            $table->string('slug');
            $table->foreignId('parent_id')->nullable()->constrained('industry_categories')->nullOnDelete();
            $table->string('name');
            $table->text('description')->nullable();
            $table->string('status')->default('active');
            $table->string('icon')->nullable();
            $table->json('suggested_capabilities')->nullable();
            $table->json('required_onboarding_questions')->nullable();
            $table->json('configuration_pack_refs')->nullable();
            $table->json('suggested_catalogue_attributes')->nullable();
            $table->string('risk_classification')->default('low');
            $table->unsignedInteger('sort_order')->default(0);
            $table->timestamps();
            $table->unique(['industry_taxonomy_version_id', 'slug']);
        });

        $tenant = Tenant::create([
            'name' => 'Legacy Grocery',
            'industry' => 'Retail and grocery',
            'status' => 'active',
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Legacy Branch',
        ]);
        $department = Department::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'name' => 'Legacy Department',
        ]);

        $migration->up();

        $this->assertTrue(Schema::hasIndex(
            'industry_categories',
            ['industry_taxonomy_version_id', 'stable_key'],
            'unique',
        ));
        $this->assertTrue(Schema::hasIndex(
            'industry_categories',
            ['industry_taxonomy_version_id', 'status', 'sort_order'],
        ));
        $this->assertTrue(Schema::hasIndex('industry_categories', ['stable_key']));

        $activity = TenantActivity::query()->where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertSame(['stocktaking'], $tenant->fresh()->requested_modules);
        $this->assertSame('retail-grocery', DB::table('industry_categories')->where('id', $activity->industry_category_id)->value('slug'));
        $this->assertTrue($activity->is_primary);
        $this->assertSame('legacy', $activity->source);
        $this->assertDatabaseHas('branch_activities', [
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'tenant_activity_id' => $activity->id,
        ]);
        $this->assertDatabaseHas('department_activities', [
            'tenant_id' => $tenant->id,
            'department_id' => $department->id,
            'tenant_activity_id' => $activity->id,
        ]);
    }

    private function addOwner(Tenant $tenant): User
    {
        $owner = User::factory()->create();
        $tenant->memberships()->create([
            'user_id' => $owner->id,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $owner->assignRole('business-owner', $tenant->id);

        return $owner;
    }
}
