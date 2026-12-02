<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('registration_attempts', 'operating_mode')) {
            Schema::table('registration_attempts', function (Blueprint $table): void {
                $table->string('operating_mode')->default('manual');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('registration_attempts', 'operating_mode')) {
            Schema::table('registration_attempts', function (Blueprint $table): void {
                $table->dropColumn('operating_mode');
            });
        }
    }
};
