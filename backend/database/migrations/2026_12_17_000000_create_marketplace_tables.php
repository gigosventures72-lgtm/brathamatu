<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('marketplace_seller_enrollments')) {
            Schema::create('marketplace_seller_enrollments', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
                $table->string('status')->default('pending');
                $table->text('message')->nullable();
                $table->text('decision_reason')->nullable();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->timestamps();

                $table->index('status');
            });
        }

        if (! Schema::hasTable('marketplace_listings')) {
            Schema::create('marketplace_listings', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('variant_id')->nullable()->constrained('product_variants')->nullOnDelete();
                $table->string('title');
                $table->text('description')->nullable();
                $table->string('image_url')->nullable();
                $table->decimal('price', 14, 2);
                $table->string('currency', 3)->default('KES');
                $table->decimal('stock_quantity', 14, 3)->nullable();
                $table->decimal('advertisement_fee', 14, 2)->default(0);
                $table->string('fee_currency', 3)->default('KES');
                $table->string('payment_status')->default('unpaid');
                $table->string('payment_reference')->nullable();
                $table->timestamp('payment_claimed_at')->nullable();
                $table->string('status')->default('pending_payment');
                $table->boolean('is_featured')->default(false);
                $table->text('decision_reason')->nullable();
                $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamp('reviewed_at')->nullable();
                $table->timestamps();

                $table->index(['tenant_id', 'status']);
                $table->index(['status', 'is_featured']);
            });
        }

        if (! Schema::hasTable('delivery_zones')) {
            Schema::create('delivery_zones', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->string('name');
                $table->text('coverage')->nullable();
                $table->decimal('fee', 14, 2)->default(0);
                $table->string('currency', 3)->default('KES');
                $table->boolean('active')->default(true);
                $table->timestamps();

                $table->index(['tenant_id', 'active']);
            });
        }

        if (! Schema::hasTable('deliverers')) {
            Schema::create('deliverers', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->string('name');
                $table->string('phone')->nullable();
                $table->string('email')->nullable();
                $table->text('notes')->nullable();
                $table->boolean('active')->default(true);
                $table->timestamps();

                $table->index(['tenant_id', 'active']);
            });
        }

        if (! Schema::hasTable('marketplace_orders')) {
            Schema::create('marketplace_orders', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->string('reference')->unique();
                $table->foreignId('listing_id')->constrained('marketplace_listings')->cascadeOnDelete();
                $table->foreignId('tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('buyer_user_id')->constrained('users')->cascadeOnDelete();
                $table->foreignId('buyer_tenant_id')->nullable()->constrained('tenants')->nullOnDelete();
                $table->foreignId('delivery_zone_id')->nullable()->constrained('delivery_zones')->nullOnDelete();
                $table->foreignId('deliverer_id')->nullable()->constrained('deliverers')->nullOnDelete();
                $table->decimal('quantity', 14, 3);
                $table->decimal('unit_price', 14, 2);
                $table->decimal('delivery_fee', 14, 2)->default(0);
                $table->decimal('total_amount', 14, 2);
                $table->string('currency', 3)->default('KES');
                $table->string('status')->default('placed');
                $table->text('buyer_note')->nullable();
                $table->text('seller_note')->nullable();
                $table->timestamps();

                $table->index(['tenant_id', 'status']);
                $table->index(['buyer_user_id', 'created_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('marketplace_orders');
        Schema::dropIfExists('deliverers');
        Schema::dropIfExists('delivery_zones');
        Schema::dropIfExists('marketplace_listings');
        Schema::dropIfExists('marketplace_seller_enrollments');
    }
};
