<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    private const INDUSTRIES = [
        ['retail-grocery', 'Retail and grocery', 'General retail and grocery operations.', 'low'],
        ['fashion-apparel', 'Fashion and apparel', 'Clothing, footwear and accessories.', 'low'],
        ['electronics-appliances', 'Electronics and appliances', 'Consumer electronics and household appliances.', 'low'],
        ['hardware-construction', 'Hardware, construction and building supplies', 'Tools and materials for construction and building.', 'low'],
        ['automotive-spares', 'Automotive and motor spares', 'Vehicle parts, tyres, batteries and accessories.', 'low'],
        ['pharmacy-health-retail', 'Pharmacy and health retail', 'Health and pharmacy retail; regulated workflows require review.', 'high'],
        ['restaurants-food-service', 'Restaurants and food service', 'Restaurants, cafes, takeaway and catering.', 'low'],
        ['hotels-hospitality', 'Hotels and hospitality', 'Hotels, lodges and accommodation operations.', 'low'],
        ['food-production-bakery', 'Food production and bakery', 'Bakeries, food processing and production.', 'low'],
        ['beauty-salon-spa', 'Beauty, salon and spa', 'Salon, barber, spa and personal care services.', 'low'],
        ['laundry-cleaning', 'Laundry and cleaning', 'Laundry, dry cleaning and cleaning services.', 'low'],
        ['wholesale-distribution', 'Wholesale and distribution', 'Wholesale, distribution and B2B supply.', 'low'],
        ['manufacturing-assembly', 'Manufacturing and assembly', 'Manufacturing, fabrication and assembly.', 'low'],
        ['agriculture-agrovet', 'Agriculture and agrovet', 'Agriculture, farm inputs and agrovet operations.', 'high'],
        ['fuel-energy-retail', 'Fuel and energy retail', 'Fuel and energy products; regulated controls apply.', 'high'],
        ['furniture-home-goods', 'Furniture and home goods', 'Furniture, home décor and household goods.', 'low'],
        ['education-institutional', 'Education and institutional stores', 'School, campus and institutional stores.', 'low'],
        ['entertainment-events', 'Entertainment and events', 'Event venues and entertainment operations.', 'low'],
        ['rental-hire', 'Rental and hire businesses', 'Equipment, tool, vehicle and event-equipment rental.', 'low'],
        ['transport-logistics', 'Transport and logistics', 'Fleet supply, logistics and courier inventory.', 'low'],
        ['books-stationery-office', 'Books, stationery and office supplies', 'Books, stationery, printing and office supplies.', 'low'],
        ['gifts-specialist-retail', 'Gifts and specialist retail', 'Gift shops and specialist retail operations.', 'low'],
        ['professional-personal-services', 'Professional and personal services', 'Professional, repair, training and personal services.', 'low'],
        ['property-facilities', 'Property and facilities operations', 'Property and facilities supplies and operations.', 'low'],
        ['mixed-hybrid', 'Mixed or hybrid businesses', 'Businesses operating multiple industry families.', 'low'],
    ];

    public function up(): void
    {
        if (!Schema::hasTable('industry_taxonomy_versions')) {
            Schema::create('industry_taxonomy_versions', function (Blueprint $table): void {
                $table->id();
                $table->string('version')->unique();
                $table->string('status')->default('draft');
                $table->timestamp('published_at')->nullable();
                $table->timestamps();
            });
        }

        if (!Schema::hasTable('industry_categories')) {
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
                $table->unique(
                    ['industry_taxonomy_version_id', 'slug'],
                    'industry_categories_version_slug_unique',
                );
                $table->unique(
                    ['industry_taxonomy_version_id', 'stable_key'],
                    'industry_categories_version_stable_key_unique',
                );
                $table->index(
                    ['industry_taxonomy_version_id', 'status', 'sort_order'],
                    'industry_categories_version_status_sort_order_index',
                );
                $table->index('stable_key');
            });
        } else {
            if (!Schema::hasIndex('industry_categories', ['industry_taxonomy_version_id', 'slug'], 'unique')) {
                Schema::table('industry_categories', function (Blueprint $table): void {
                    $table->unique(
                        ['industry_taxonomy_version_id', 'slug'],
                        'industry_categories_version_slug_unique',
                    );
                });
            }

            if (!Schema::hasIndex('industry_categories', ['industry_taxonomy_version_id', 'stable_key'], 'unique')) {
                Schema::table('industry_categories', function (Blueprint $table): void {
                    $table->unique(
                        ['industry_taxonomy_version_id', 'stable_key'],
                        'industry_categories_version_stable_key_unique',
                    );
                });
            }

            if (!Schema::hasIndex(
                'industry_categories',
                ['industry_taxonomy_version_id', 'status', 'sort_order'],
            )) {
                Schema::table('industry_categories', function (Blueprint $table): void {
                    $table->index(
                        ['industry_taxonomy_version_id', 'status', 'sort_order'],
                        'industry_categories_version_status_sort_order_index',
                    );
                });
            }

            if (!Schema::hasIndex('industry_categories', ['stable_key'])) {
                Schema::table('industry_categories', function (Blueprint $table): void {
                    $table->index('stable_key');
                });
            }
        }

        Schema::create('tenant_activities', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('industry_category_id')->nullable()->constrained('industry_categories')->nullOnDelete();
            $table->string('name');
            $table->string('status')->default('active');
            $table->boolean('is_primary')->default(false);
            $table->string('source')->default('tenant');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['tenant_id', 'status']);
        });

        Schema::create('branch_activities', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('branch_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'branch_id', 'tenant_activity_id'], 'branch_activities_unique');
            $table->index(['tenant_id', 'tenant_activity_id']);
        });

        Schema::create('department_activities', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('department_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'department_id', 'tenant_activity_id'], 'department_activities_unique');
            $table->index(['tenant_id', 'tenant_activity_id']);
        });

        Schema::table('tenants', function (Blueprint $table): void {
            $table->json('requested_modules')->nullable();
        });

        Schema::table('registration_attempts', function (Blueprint $table): void {
            $table->json('requested_modules')->nullable();
            $table->json('activity_category_slugs')->nullable();
        });

        $versionId = DB::table('industry_taxonomy_versions')->insertGetId([
            'version' => '1.0.0',
            'status' => 'active',
            'published_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        foreach (self::INDUSTRIES as $index => [$slug, $name, $description, $risk]) {
            DB::table('industry_categories')->insert([
                'industry_taxonomy_version_id' => $versionId,
                'stable_key' => $slug,
                'slug' => $slug,
                'name' => $name,
                'description' => $description,
                'status' => 'active',
                'suggested_capabilities' => json_encode([], JSON_THROW_ON_ERROR),
                'required_onboarding_questions' => json_encode([], JSON_THROW_ON_ERROR),
                'configuration_pack_refs' => json_encode([], JSON_THROW_ON_ERROR),
                'suggested_catalogue_attributes' => json_encode([], JSON_THROW_ON_ERROR),
                'risk_classification' => $risk,
                'sort_order' => $index + 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        // insertGetId() returns null while migrations run with --pretend.
        if ($versionId !== null) {
            $this->backfillExistingTenants($versionId);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('department_activities');
        Schema::dropIfExists('branch_activities');
        Schema::dropIfExists('tenant_activities');
        Schema::dropIfExists('industry_categories');
        Schema::dropIfExists('industry_taxonomy_versions');

        Schema::table('registration_attempts', function (Blueprint $table): void {
            $table->dropColumn(['requested_modules', 'activity_category_slugs']);
        });

        Schema::table('tenants', function (Blueprint $table): void {
            $table->dropColumn('requested_modules');
        });
    }

    private function backfillExistingTenants(int $versionId): void
    {
        $categoryIds = DB::table('industry_categories')
            ->where('industry_taxonomy_version_id', $versionId)
            ->pluck('id', 'slug')
            ->all();
        $categorySlugsByName = DB::table('industry_categories')
            ->where('industry_taxonomy_version_id', $versionId)
            ->get(['slug', 'name'])
            ->mapWithKeys(fn (object $category): array => [Str::slug($category->name) => $category->slug])
            ->all();

        $aliases = [
            'retail' => 'retail-grocery',
            'grocery' => 'retail-grocery',
            'supermarket' => 'retail-grocery',
            'mini-market' => 'retail-grocery',
            'fashion' => 'fashion-apparel',
            'electronics' => 'electronics-appliances',
            'hardware' => 'hardware-construction',
            'automotive' => 'automotive-spares',
            'pharmacy' => 'pharmacy-health-retail',
            'restaurant' => 'restaurants-food-service',
            'bakery' => 'food-production-bakery',
            'salon' => 'beauty-salon-spa',
            'wholesale' => 'wholesale-distribution',
            'manufacturing' => 'manufacturing-assembly',
            'agriculture' => 'agriculture-agrovet',
            'fuel' => 'fuel-energy-retail',
            'furniture' => 'furniture-home-goods',
            'education' => 'education-institutional',
            'entertainment' => 'entertainment-events',
            'rental' => 'rental-hire',
            'transport' => 'transport-logistics',
            'stationery' => 'books-stationery-office',
            'services' => 'professional-personal-services',
            'mixed' => 'mixed-hybrid',
        ];

        foreach (DB::table('tenants')->orderBy('id')->get(['id', 'industry']) as $tenant) {
            $legacyIndustry = trim((string) $tenant->industry);
            $legacySlug = Str::slug($legacyIndustry);
            $categorySlug = $aliases[$legacySlug] ?? $categorySlugsByName[$legacySlug] ?? $legacySlug;
            $categoryId = $categoryIds[$categorySlug] ?? null;

            DB::table('tenants')->where('id', $tenant->id)->update([
                'requested_modules' => json_encode(['stocktaking'], JSON_THROW_ON_ERROR),
            ]);

            $activityId = DB::table('tenant_activities')->insertGetId([
                'uuid' => (string) Str::ulid(),
                'tenant_id' => $tenant->id,
                'industry_category_id' => $categoryId,
                'name' => $legacyIndustry !== '' ? $legacyIndustry : 'Primary activity',
                'status' => 'active',
                'is_primary' => true,
                'source' => 'legacy',
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            foreach (DB::table('branches')->where('tenant_id', $tenant->id)->pluck('id') as $branchId) {
                DB::table('branch_activities')->insert([
                    'tenant_id' => $tenant->id,
                    'branch_id' => $branchId,
                    'tenant_activity_id' => $activityId,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            foreach (DB::table('departments')->where('tenant_id', $tenant->id)->pluck('id') as $departmentId) {
                DB::table('department_activities')->insert([
                    'tenant_id' => $tenant->id,
                    'department_id' => $departmentId,
                    'tenant_activity_id' => $activityId,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        }
    }
};
