<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('discount_policies')) {
            Schema::create('discount_policies', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
                $table->string('name');
                $table->string('status')->default('active');
                $table->string('discount_scope')->default('sale');
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->foreignId('activity_id')->nullable()->constrained('tenant_activities')->nullOnDelete();
                $table->string('role_slug')->nullable();
                $table->foreignId('product_category_id')->nullable()->constrained('product_categories')->nullOnDelete();
                $table->decimal('max_percent', 5, 2)->nullable();
                $table->decimal('max_amount', 14, 2)->nullable();
                $table->boolean('requires_approval')->default(true);
                $table->decimal('approval_threshold', 14, 2)->nullable();
                $table->integer('priority')->default(0);
                $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->index(['tenant_id', 'status']);
                $table->index(['tenant_id', 'branch_id', 'activity_id']);
            });
        }

        if (! Schema::hasTable('pos_discount_requests')) {
            Schema::create('pos_discount_requests', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained()->cascadeOnDelete();
                $table->foreignId('terminal_id')->nullable()->constrained('pos_terminals')->nullOnDelete();
                $table->foreignId('branch_id')->nullable()->constrained('branches')->nullOnDelete();
                $table->foreignId('activity_id')->nullable()->constrained('tenant_activities')->nullOnDelete();
                $table->foreignId('requested_by')->constrained('users')->cascadeOnDelete();
                $table->foreignId('sale_id')->nullable()->constrained('pos_sales')->nullOnDelete();
                $table->foreignId('policy_id')->nullable()->constrained('discount_policies')->nullOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->string('scope')->default('sale');
                $table->string('discount_type')->default('percentage');
                $table->decimal('value', 14, 2);
                $table->decimal('basis_amount', 14, 2);
                $table->decimal('discount_amount', 14, 2);
                $table->decimal('approved_amount', 14, 2)->nullable();
                $table->string('reason', 500);
                $table->string('status')->default('pending');
                $table->boolean('requires_approval')->default(true);
                $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('approved_at')->nullable();
                $table->foreignId('rejected_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('rejected_at')->nullable();
                $table->string('rejection_reason', 500)->nullable();
                $table->timestamp('expires_at')->nullable();
                $table->timestamp('consumed_at')->nullable();
                $table->timestamps();
                $table->index(['tenant_id', 'status']);
                $table->index(['tenant_id', 'terminal_id', 'status']);
            });
        }

        if (! Schema::hasColumn('pos_sales', 'discount_request_id')) {
            Schema::table('pos_sales', function (Blueprint $table): void {
                $table->unsignedBigInteger('discount_request_id')->nullable()->after('discount_amount');
                $table->string('discount_reason', 500)->nullable()->after('discount_request_id');
                $table->index(['tenant_id', 'discount_request_id']);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('pos_sales', 'discount_request_id')) {
            Schema::table('pos_sales', function (Blueprint $table): void {
                $table->dropIndex(['tenant_id', 'discount_request_id']);
                $table->dropColumn(['discount_request_id', 'discount_reason']);
            });
        }

        Schema::dropIfExists('pos_discount_requests');
        Schema::dropIfExists('discount_policies');
    }
};
