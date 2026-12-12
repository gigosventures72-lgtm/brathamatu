<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->foreignId('portal_user_id')->nullable()->after('active')
                ->constrained('users')->nullOnDelete();
        });
        Schema::table('pos_suppliers', function (Blueprint $table): void {
            $table->foreignId('portal_user_id')->nullable()->after('active')
                ->constrained('users')->nullOnDelete();
        });

        $now = now();
        foreach ([
            'portal.customer.access' => 'Access the customer portal dashboard',
            'portal.supplier.access' => 'Access the supplier portal dashboard',
        ] as $slug => $description) {
            DB::table('permissions')->updateOrInsert(
                ['slug' => $slug],
                ['description' => $description, 'created_at' => $now, 'updated_at' => $now],
            );
        }

        $customerAccess = DB::table('permissions')->where('slug', 'portal.customer.access')->value('id');
        $supplierAccess = DB::table('permissions')->where('slug', 'portal.supplier.access')->value('id');
        $supportRequest = DB::table('permissions')->where('slug', 'support.request')->value('id');

        foreach ([
            ['slug' => 'customer-portal', 'name' => 'Customer Portal', 'permission_id' => $customerAccess],
            ['slug' => 'supplier-portal', 'name' => 'Supplier Portal', 'permission_id' => $supplierAccess],
        ] as $roleData) {
            $roleId = DB::table('roles')->where('slug', $roleData['slug'])->value('id');
            if ($roleId === null) {
                $roleId = DB::table('roles')->insertGetId([
                    'slug' => $roleData['slug'],
                    'name' => $roleData['name'],
                    'scope' => 'tenant',
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            foreach (array_filter([$roleData['permission_id'], $supportRequest]) as $permissionId) {
                DB::table('role_permissions')->updateOrInsert(
                    ['role_id' => $roleId, 'permission_id' => $permissionId],
                    ['role_id' => $roleId, 'permission_id' => $permissionId],
                );
            }
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        $roleIds = DB::table('roles')->whereIn('slug', ['customer-portal', 'supplier-portal'])->pluck('id');
        DB::table('role_permissions')->whereIn('role_id', $roleIds)->delete();
        DB::table('roles')->whereIn('id', $roleIds)->delete();
        DB::table('permissions')->whereIn('slug', ['portal.customer.access', 'portal.supplier.access'])->delete();

        Schema::table('pos_customers', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('portal_user_id');
        });
        Schema::table('pos_suppliers', function (Blueprint $table): void {
            $table->dropConstrainedForeignId('portal_user_id');
        });
    }
};
