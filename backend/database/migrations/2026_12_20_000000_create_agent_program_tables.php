<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('agent_profiles', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('referral_code', 32)->unique();
            $table->string('status')->default('pending'); // pending | active | suspended
            $table->string('commission_type')->default('flat'); // flat | percent
            $table->decimal('commission_value', 12, 2)->default(0);
            $table->string('phone', 32)->nullable();
            $table->string('payout_method', 32)->nullable();
            $table->string('payout_account', 255)->nullable();
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index('status');
        });

        Schema::create('agent_referrals', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('agent_profile_id')->constrained()->cascadeOnDelete();
            $table->foreignId('tenant_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('referral_code', 32);
            $table->string('status')->default('signed_up'); // signed_up | rewarded | voided
            $table->timestamps();

            $table->index(['agent_profile_id', 'created_at']);
            $table->index('status');
        });

        Schema::create('agent_payouts', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('agent_profile_id')->constrained()->cascadeOnDelete();
            $table->decimal('amount', 12, 2);
            $table->string('status')->default('requested'); // requested | approved | rejected | paid
            $table->string('method', 32)->nullable();
            $table->string('account_details', 255)->nullable();
            $table->text('admin_notes')->nullable();
            $table->foreignId('processed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->index(['agent_profile_id', 'status']);
            $table->index('status');
        });

        Schema::create('agent_earnings', function (Blueprint $table): void {
            $table->id();
            $table->ulid('uuid')->unique();
            $table->foreignId('agent_profile_id')->constrained()->cascadeOnDelete();
            $table->foreignId('agent_referral_id')->constrained()->cascadeOnDelete();
            $table->foreignId('referred_tenant_id')->constrained('tenants')->cascadeOnDelete();
            $table->decimal('amount', 12, 2);
            $table->string('status')->default('approved'); // approved | paid | void
            $table->foreignId('payout_id')->nullable()->constrained('agent_payouts')->nullOnDelete();
            $table->timestamps();

            $table->index(['agent_profile_id', 'status']);
        });

        // Sales-agent role: platform-visible identity but no platform admin
        // scope, so EnsurePlatformRole never admits agents to /platform/*.
        $now = now();
        $roleId = DB::table('roles')->where('slug', 'referral-agent')->value('id');
        if ($roleId === null) {
            $roleId = DB::table('roles')->insertGetId([
                'slug' => 'referral-agent',
                'name' => 'Referral Agent',
                'scope' => 'agent',
                'description' => 'Independent agent who onboards tenants via referral links and earns commissions.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }

        if (! DB::table('permissions')->where('slug', 'agents.manage')->exists()) {
            $permissionId = DB::table('permissions')->insertGetId([
                'slug' => 'agents.manage',
                'description' => 'Manage referral agents, commissions and payouts.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach (['super-admin', 'platform-owner', 'operations-manager'] as $slug) {
                $managerRoleId = DB::table('roles')->where('slug', $slug)->value('id');
                if ($managerRoleId !== null) {
                    DB::table('role_permissions')->updateOrInsert(
                        ['role_id' => $managerRoleId, 'permission_id' => $permissionId],
                        ['role_id' => $managerRoleId, 'permission_id' => $permissionId],
                    );
                }
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('agent_earnings');
        Schema::dropIfExists('agent_payouts');
        Schema::dropIfExists('agent_referrals');
        Schema::dropIfExists('agent_profiles');

        $roleIds = DB::table('roles')->where('slug', 'referral-agent')->pluck('id');
        DB::table('role_permissions')->whereIn('role_id', $roleIds)->delete();
        DB::table('roles')->whereIn('id', $roleIds)->delete();
        DB::table('permissions')->where('slug', 'agents.manage')->delete();
    }
};
