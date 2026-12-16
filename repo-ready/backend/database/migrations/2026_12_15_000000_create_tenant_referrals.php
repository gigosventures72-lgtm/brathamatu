<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('tenants', 'referral_code')) {
            Schema::table('tenants', function (Blueprint $table): void {
                $table->string('referral_code', 32)->nullable()->unique()->after('slug');
            });
        }

        // Backfill a unique referral code for every existing tenant.
        if (Schema::hasColumn('tenants', 'referral_code')) {
            DB::table('tenants')->whereNull('referral_code')->orderBy('id')->each(function (object $tenant): void {
                do {
                    $code = Str::upper(Str::random(8));
                } while (DB::table('tenants')->where('referral_code', $code)->exists());

                DB::table('tenants')->where('id', $tenant->id)->update(['referral_code' => $code]);
            });
        }

        if (! Schema::hasColumn('registration_attempts', 'referral_code')) {
            Schema::table('registration_attempts', function (Blueprint $table): void {
                $table->string('referral_code', 32)->nullable()->after('requested_slug');
            });
        }

        if (! Schema::hasTable('tenant_referrals')) {
            Schema::create('tenant_referrals', function (Blueprint $table): void {
                $table->id();
                $table->ulid('uuid')->unique();
                $table->foreignId('referrer_tenant_id')->constrained('tenants')->cascadeOnDelete();
                $table->foreignId('referred_tenant_id')->unique()->constrained('tenants')->cascadeOnDelete();
                $table->string('referral_code', 32);
                $table->string('status')->default('signed_up');
                $table->timestamps();

                $table->index(['referrer_tenant_id', 'created_at']);
                $table->index('status');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('tenant_referrals');

        if (Schema::hasColumn('registration_attempts', 'referral_code')) {
            Schema::table('registration_attempts', function (Blueprint $table): void {
                $table->dropColumn('referral_code');
            });
        }

        if (Schema::hasColumn('tenants', 'referral_code')) {
            Schema::table('tenants', function (Blueprint $table): void {
                $table->dropUnique(['referral_code']);
                $table->dropColumn('referral_code');
            });
        }
    }
};
