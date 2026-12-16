<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stocktake_count_profiles', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('key')->unique();
            $table->string('name');
            $table->text('description')->nullable();
            $table->string('industry_category_key')->nullable();
            $table->string('status')->default('active');
            $table->timestamps();
        });

        Schema::create('stocktake_count_profile_versions', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('profile_id')->constrained('stocktake_count_profiles')->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->string('status')->default('draft');
            $table->json('configuration');
            $table->text('changelog')->nullable();
            $table->timestamp('published_at')->nullable();
            $table->timestamps();
            $table->unique(['profile_id', 'version']);
        });

        Schema::create('stocktake_job_count_profiles', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('job_id')->constrained('stocktake_jobs')->cascadeOnDelete();
            $table->foreignId('profile_id')->constrained('stocktake_count_profiles')->cascadeOnDelete();
            $table->foreignId('profile_version_id')->constrained('stocktake_count_profile_versions')->cascadeOnDelete();
            $table->json('snapshot');
            $table->timestamp('cutoff_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['job_id', 'profile_id']);
        });

        Schema::table('count_sessions', function (Blueprint $table): void {
            $table->foreignId('profile_id')->nullable()->after('catalogue_version_id')->constrained('stocktake_count_profiles')->nullOnDelete();
            $table->foreignId('profile_version_id')->nullable()->after('profile_id')->constrained('stocktake_count_profile_versions')->nullOnDelete();
            $table->timestamp('cutoff_at')->nullable()->after('submitted_at');
            $table->json('profile_snapshot')->nullable()->after('cutoff_at');
        });

        $profiles = [
            ['general', 'General quantity count', 'General blind or guided quantity counting.', null, ['mode' => 'blind', 'allow_batch' => false, 'allow_serial' => false, 'allow_expiry' => false, 'require_blind' => true]],
            ['retail', 'Retail / supermarket count', 'Barcode-led count with quantity and packaging units.', 'retail-grocery', ['mode' => 'blind', 'allow_batch' => false, 'allow_serial' => false, 'allow_expiry' => true, 'require_blind' => true]],
            ['restaurant', 'Restaurant / takeaway count', 'Batch and expiry-aware count for perishables and ingredients.', 'restaurants-food-service', ['mode' => 'blind', 'allow_batch' => true, 'allow_serial' => false, 'allow_expiry' => true, 'require_blind' => true]],
            ['wholesale', 'Wholesale / distribution count', 'Variant, case, pallet and bulk-unit count.', 'wholesale-distribution', ['mode' => 'blind', 'allow_batch' => true, 'allow_serial' => false, 'allow_expiry' => true, 'require_blind' => true]],
            ['pharmacy', 'Pharmacy count', 'Batch and expiry count with strict blind controls.', 'pharmacy-health-retail', ['mode' => 'blind', 'allow_batch' => true, 'allow_serial' => true, 'allow_expiry' => true, 'require_blind' => true]],
            ['hardware', 'Hardware measurement count', 'Quantity and measurement-unit count.', 'hardware-construction', ['mode' => 'blind', 'allow_batch' => false, 'allow_serial' => false, 'allow_expiry' => false, 'require_blind' => true]],
            ['serial', 'Serialised asset count', 'Serial and serial-revision count profile.', null, ['mode' => 'blind', 'allow_batch' => false, 'allow_serial' => true, 'allow_expiry' => false, 'require_blind' => true]],
        ];

        foreach ($profiles as [$key, $name, $description, $industry, $configuration]) {
            $id = DB::table('stocktake_count_profiles')->insertGetId([
                'uuid' => (string) Illuminate\Support\Str::ulid(),
                'key' => $key,
                'name' => $name,
                'description' => $description,
                'industry_category_key' => $industry,
                'status' => 'active',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('stocktake_count_profile_versions')->insert([
                'uuid' => (string) Illuminate\Support\Str::ulid(),
                'profile_id' => $id,
                'version' => 1,
                'status' => 'published',
                'configuration' => json_encode($configuration),
                'changelog' => 'Initial adaptive count profile.',
                'published_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        Schema::table('count_sessions', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('profile_id');
            $table->dropConstrainedForeignId('profile_version_id');
            $table->dropColumn(['cutoff_at', 'profile_snapshot']);
        });
        Schema::dropIfExists('stocktake_job_count_profiles');
        Schema::dropIfExists('stocktake_count_profile_versions');
        Schema::dropIfExists('stocktake_count_profiles');
    }
};
