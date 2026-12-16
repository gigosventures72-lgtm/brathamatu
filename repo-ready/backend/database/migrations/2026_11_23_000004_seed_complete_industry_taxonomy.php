<?php

use Database\Seeders\CapabilityConfigurationSeeder;
use Database\Seeders\IndustryTaxonomySeeder;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        if (DB::connection()->pretending()) {
            return;
        }

        app(CapabilityConfigurationSeeder::class)->run();
        app(IndustryTaxonomySeeder::class)->run();
    }

    public function down(): void
    {
        // Keep taxonomy and pack records: tenant activity and configuration history may reference them.
    }
};
