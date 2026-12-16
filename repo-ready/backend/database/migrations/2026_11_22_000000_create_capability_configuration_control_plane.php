<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $this->createIfMissing('business_capabilities', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('slug')->unique();
            $table->string('name');
            $table->text('description')->nullable();
            $table->string('status')->default('active');
            $table->string('risk_level')->default('low');
            $table->json('metadata')->nullable();
            $table->timestamps();
            $table->index(['status', 'risk_level']);
        });

        $this->createIfMissing('capability_relations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('capability_id')->constrained('business_capabilities')->cascadeOnDelete();
            $table->foreignId('related_capability_id')->constrained('business_capabilities')->cascadeOnDelete();
            $table->string('relationship');
            $table->timestamps();
            $table->unique(['capability_id', 'related_capability_id', 'relationship'], 'capability_relations_unique');
            $table->index(['related_capability_id', 'relationship']);
        });

        $this->createIfMissing('configuration_packs', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('slug')->unique();
            $table->string('name');
            $table->text('description')->nullable();
            $table->string('industry_category_key')->nullable()->index();
            $table->string('status')->default('active');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        $this->createIfMissing('configuration_pack_versions', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('configuration_pack_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->string('status')->default('draft');
            $table->json('configuration')->nullable();
            $table->text('changelog')->nullable();
            $table->foreignId('published_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('published_at')->nullable();
            $table->timestamps();
            $table->unique(['configuration_pack_id', 'version'], 'configuration_pack_versions_unique');
            $table->index(['configuration_pack_id', 'status']);
        });

        $this->createIfMissing('configuration_pack_capabilities', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('configuration_pack_version_id');
            $table->foreignId('business_capability_id');
            $table->boolean('is_required')->default(true);
            $table->timestamps();
            $table->unique(
                ['configuration_pack_version_id', 'business_capability_id'],
                'configuration_pack_capabilities_unique'
            );
        });

        if (!Schema::hasForeignKey('configuration_pack_capabilities', ['configuration_pack_version_id'])) {
            Schema::table('configuration_pack_capabilities', function (Blueprint $table): void {
                $table->foreign('configuration_pack_version_id', 'cfg_pack_cap_version_fk')
                    ->references('id')
                    ->on('configuration_pack_versions')
                    ->cascadeOnDelete();
            });
        }

        if (!Schema::hasForeignKey('configuration_pack_capabilities', ['business_capability_id'])) {
            Schema::table('configuration_pack_capabilities', function (Blueprint $table): void {
                $table->foreign('business_capability_id', 'cfg_pack_business_cap_fk')
                    ->references('id')
                    ->on('business_capabilities')
                    ->cascadeOnDelete();
            });
        }

        $this->createIfMissing('tenant_configuration_pack_assignments', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_activity_id')->constrained()->cascadeOnDelete();
            $table->foreignId('configuration_pack_id');
            $table->foreignId('configuration_pack_version_id');
            $table->unsignedSmallInteger('priority')->default(100);
            $table->string('status')->default('active');
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->foreign('configuration_pack_id', 'tenant_cfg_pack_id_fk')
                ->references('id')
                ->on('configuration_packs')
                ->cascadeOnDelete();
            $table->foreign('configuration_pack_version_id', 'tenant_cfg_pack_version_fk')
                ->references('id')
                ->on('configuration_pack_versions')
                ->cascadeOnDelete();
            $table->unique(
                ['tenant_activity_id', 'configuration_pack_id'],
                'tenant_configuration_pack_assignments_unique'
            );
            $table->index(
                ['tenant_id', 'tenant_activity_id', 'status'],
                'tenant_config_packs_activity_status_index',
            );
        });

        $this->createIfMissing('configuration_rules', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('key')->unique();
            $table->string('name');
            $table->string('value_type');
            $table->json('allowed_scopes');
            $table->string('risk_level')->default('low');
            $table->boolean('auto_apply')->default(false);
            $table->json('validation')->nullable();
            $table->boolean('is_system')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->index(['is_active', 'risk_level']);
        });

        $this->createIfMissing('configuration_rule_dependencies', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('configuration_rule_id')->constrained()->cascadeOnDelete();
            $table->foreignId('depends_on_configuration_rule_id');
            $table->string('relationship');
            $table->timestamps();
            $table->foreign('depends_on_configuration_rule_id', 'config_rule_dependency_fk')
                ->references('id')
                ->on('configuration_rules')
                ->cascadeOnDelete();
            $table->unique(
                ['configuration_rule_id', 'depends_on_configuration_rule_id', 'relationship'],
                'configuration_rule_dependencies_unique'
            );
        });

        $this->createIfMissing('capability_entitlements', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('business_capability_id')->constrained('business_capabilities')->cascadeOnDelete();
            $table->string('key')->unique();
            $table->string('value_type')->default('boolean');
            $table->string('unit')->nullable();
            $table->text('description')->nullable();
            $table->timestamps();
            $table->unique('business_capability_id');
        });

        $this->createIfMissing('tenant_entitlements', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('capability_entitlement_id')->constrained()->cascadeOnDelete();
            $table->string('status')->default('active');
            $table->json('value')->nullable();
            $table->json('limits')->nullable();
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('ends_at')->nullable();
            $table->text('reason')->nullable();
            $table->foreignId('granted_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'capability_entitlement_id'], 'tenant_entitlements_unique');
            $table->index(['tenant_id', 'status', 'ends_at']);
        });

        $this->createIfMissing('configuration_versions', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('scope_type');
            $table->string('scope_id');
            $table->string('scope_key');
            $table->unsignedInteger('version');
            $table->json('snapshot');
            $table->foreignId('source_pack_version_id')->nullable()->constrained('configuration_pack_versions')->nullOnDelete();
            $table->foreignId('rollback_of_version_id')->nullable()->constrained('configuration_versions')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('reason')->nullable();
            $table->timestamps();
            $table->unique(['scope_key', 'version'], 'configuration_versions_scope_version_unique');
            $table->index(['tenant_id', 'scope_type', 'scope_id']);
        });

        $this->createIfMissing('tenant_configurations', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('scope_type');
            $table->string('scope_id');
            $table->string('scope_key');
            $table->string('configuration_key');
            $table->json('value')->nullable();
            $table->foreignId('configuration_version_id')->nullable()->constrained('configuration_versions')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['scope_key', 'configuration_key'], 'tenant_configurations_scope_key_unique');
            $table->index(['tenant_id', 'scope_type', 'scope_id']);
        });

        $this->createIfMissing('configuration_change_logs', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('tenant_id')->nullable()->constrained()->cascadeOnDelete();
            $table->string('entity_type')->default('configuration');
            $table->string('scope_type');
            $table->string('scope_id');
            $table->string('scope_key');
            $table->string('status')->default('pending');
            $table->string('risk_level')->default('low');
            $table->json('before')->nullable();
            $table->json('after');
            $table->text('reason');
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->text('decision_reason')->nullable();
            $table->foreignId('applied_version_id')->nullable()->constrained('configuration_versions')->nullOnDelete();
            $table->foreignId('rollback_of_version_id')->nullable()->constrained('configuration_versions')->nullOnDelete();
            $table->foreignId('configuration_pack_version_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedBigInteger('feature_flag_id')->nullable();
            $table->timestamps();
            $table->index(['tenant_id', 'status', 'created_at']);
            $table->index(['scope_key', 'status']);
        });

        $this->createIfMissing('feature_flags', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->string('key')->unique();
            $table->string('name');
            $table->text('description')->nullable();
            $table->boolean('enabled')->default(false);
            $table->unsignedTinyInteger('rollout_percent')->default(0);
            $table->string('risk_level')->default('low');
            $table->boolean('is_active')->default(true);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['is_active', 'enabled']);
        });

        $this->createIfMissing('tenant_feature_flags', function (Blueprint $table): void {
            $table->id();
            $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
            $table->foreignId('feature_flag_id')->constrained()->cascadeOnDelete();
            $table->boolean('enabled');
            $table->text('reason')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['tenant_id', 'feature_flag_id'], 'tenant_feature_flags_unique');
        });

        if (!Schema::hasForeignKey('configuration_change_logs', ['feature_flag_id'])) {
            Schema::table('configuration_change_logs', function (Blueprint $table): void {
                $table->foreign('feature_flag_id', 'config_change_feature_flag_fk')
                    ->references('id')
                    ->on('feature_flags')
                    ->nullOnDelete();
            });
        }
    }

    private function createIfMissing(string $table, \Closure $callback): void
    {
        if (!Schema::hasTable($table)) {
            Schema::create($table, $callback);
        }
    }

    public function down(): void
    {
        Schema::table('configuration_change_logs', function (Blueprint $table): void {
            $table->dropForeign(['feature_flag_id']);
        });

        Schema::dropIfExists('tenant_feature_flags');
        Schema::dropIfExists('feature_flags');
        Schema::dropIfExists('configuration_change_logs');
        Schema::dropIfExists('tenant_configurations');
        Schema::dropIfExists('configuration_versions');
        Schema::dropIfExists('tenant_entitlements');
        Schema::dropIfExists('capability_entitlements');
        Schema::dropIfExists('configuration_rule_dependencies');
        Schema::dropIfExists('configuration_rules');
        Schema::dropIfExists('tenant_configuration_pack_assignments');
        Schema::dropIfExists('configuration_pack_capabilities');
        Schema::dropIfExists('configuration_pack_versions');
        Schema::dropIfExists('configuration_packs');
        Schema::dropIfExists('capability_relations');
        Schema::dropIfExists('business_capabilities');
    }
};
