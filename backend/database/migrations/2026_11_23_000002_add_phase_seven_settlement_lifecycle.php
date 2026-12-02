<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('stocktake_settlement_events', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('job_id')->nullable()->constrained('stocktake_jobs')->nullOnDelete();
            $table->string('entity_type');
            $table->string('entity_id', 40);
            $table->string('event');
            $table->string('status');
            $table->string('currency', 3)->default('KES');
            $table->decimal('amount', 14, 2)->default(0);
            $table->foreignId('actor_id')->nullable()->constrained('users')->nullOnDelete();
            $table->json('metadata')->nullable();
            $table->timestamps();
            $table->unique(
                ['entity_type', 'entity_id', 'event'],
                'stocktake_settlement_entity_event_unique',
            );
            $table->index(['tenant_id', 'job_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('stocktake_settlement_events');
    }
};
