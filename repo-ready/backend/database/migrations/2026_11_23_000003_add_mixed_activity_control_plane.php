<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenant_activity_terminal_assignments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->foreignId('pos_terminal_id')->constrained()->cascadeOnDelete();
            $table->string('status')->default('active');
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['tenant_activity_id', 'pos_terminal_id'], 'activity_terminal_unique');
            $table->index(['tenant_id', 'status']);
        });

        Schema::create('tenant_activity_catalogue_policies', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->string('catalogue_scope')->default('shared');
            $table->json('configuration')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(
                ['tenant_id', 'tenant_activity_id'],
                'tenant_activity_catalogue_policy_unique',
            );
        });

        Schema::create('tenant_activity_conflicts', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->string('type');
            $table->string('status')->default('open');
            $table->string('severity')->default('medium');
            $table->text('description');
            $table->json('context')->nullable();
            $table->foreignId('resolved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('resolved_at')->nullable();
            $table->text('resolution')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'status', 'severity']);
        });

        Schema::table('tenants', function (Blueprint $table): void {
            $table->string('catalogue_policy')->default('shared')->after('industry');
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table): void {
            $table->dropColumn('catalogue_policy');
        });
        Schema::dropIfExists('tenant_activity_conflicts');
        Schema::dropIfExists('tenant_activity_catalogue_policies');
        Schema::dropIfExists('tenant_activity_terminal_assignments');
    }
};
