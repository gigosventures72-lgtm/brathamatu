<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('catalogue_attribute_definitions', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->string('key');
            $table->string('label');
            $table->string('value_type')->default('string');
            $table->json('allowed_values')->nullable();
            $table->boolean('required')->default(false);
            $table->string('status')->default('active');
            $table->timestamps();
            $table->unique(['tenant_id', 'key']);
            $table->index(['tenant_id', 'status']);
        });

        Schema::create('catalogue_attribute_values', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('product_id')->constrained()->cascadeOnDelete();
            $table->foreignId('variant_id')->nullable()->constrained('product_variants')->cascadeOnDelete();
            $table->foreignId('attribute_definition_id')->constrained('catalogue_attribute_definitions')->cascadeOnDelete();
            $table->json('value');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'product_id', 'variant_id', 'attribute_definition_id'], 'catalogue_attribute_value_unique');
        });

        Schema::create('catalogue_classification_signals', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('product_id')->constrained()->cascadeOnDelete();
            $table->string('source');
            $table->string('signal_key');
            $table->string('value');
            $table->decimal('confidence', 5, 4);
            $table->json('evidence');
            $table->timestamps();
            $table->index(
                ['tenant_id', 'product_id', 'signal_key'],
                'catalogue_classification_signal_key_index',
            );
        });

        Schema::create('catalogue_recommendations', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('product_id')->constrained()->cascadeOnDelete();
            $table->string('type');
            $table->string('status')->default('pending');
            $table->string('risk_level')->default('low');
            $table->string('title');
            $table->text('explanation');
            $table->json('proposed_changes');
            $table->json('evidence');
            $table->string('source')->default('deterministic');
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->text('decision_reason')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'status', 'risk_level']);
            $table->index(['tenant_id', 'product_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('catalogue_recommendations');
        Schema::dropIfExists('catalogue_classification_signals');
        Schema::dropIfExists('catalogue_attribute_values');
        Schema::dropIfExists('catalogue_attribute_definitions');
    }
};
