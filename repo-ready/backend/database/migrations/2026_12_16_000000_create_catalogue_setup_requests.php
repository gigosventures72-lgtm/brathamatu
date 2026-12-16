<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('catalogue_setup_requests')) {
            Schema::create('catalogue_setup_requests', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('requested_by')->constrained('users')->cascadeOnDelete();
                $table->string('status', 32)->default('submitted')->index();
                $table->unsignedInteger('estimated_items')->nullable();
                $table->text('notes')->nullable();

                $table->decimal('quoted_price', 12, 2)->nullable();
                $table->unsignedSmallInteger('quoted_setup_hours')->nullable();
                $table->text('quote_note')->nullable();
                $table->timestamp('quote_issued_at')->nullable();
                $table->foreignId('quote_issued_by')->nullable()->constrained('users')->nullOnDelete();

                $table->timestamp('accepted_at')->nullable();

                $table->string('payment_method', 20)->nullable();
                $table->string('payment_reference', 120)->nullable();
                $table->timestamp('payment_submitted_at')->nullable();
                $table->timestamp('paid_at')->nullable();
                $table->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();

                $table->timestamp('started_at')->nullable();
                $table->timestamp('completed_at')->nullable();
                $table->timestamp('rejected_at')->nullable();
                $table->text('rejection_reason')->nullable();
                $table->timestamp('cancelled_at')->nullable();

                $table->timestamps();

                $table->index(['tenant_id', 'status']);
            });
        }

        if (! Schema::hasTable('catalogue_setup_documents')) {
            Schema::create('catalogue_setup_documents', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('catalogue_setup_request_id')
                    ->constrained('catalogue_setup_requests')
                    ->cascadeOnDelete();
                $table->string('path');
                $table->string('disk', 20)->default('local');
                $table->string('original_name');
                $table->string('mime', 100)->nullable();
                $table->unsignedBigInteger('size')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('catalogue_setup_documents');
        Schema::dropIfExists('catalogue_setup_requests');
    }
};
