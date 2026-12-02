<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('count_entry_revisions', function (Blueprint $table): void {
            $table->string('idempotency_key', 200)->nullable()->unique();
            $table->string('payload_hash', 64)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('count_entry_revisions', function (Blueprint $table): void {
            $table->dropUnique(['idempotency_key']);
            $table->dropColumn(['idempotency_key', 'payload_hash']);
        });
    }
};
