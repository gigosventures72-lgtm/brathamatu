<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();

        if (! DB::table('permissions')->where('slug', 'tenant.audit.view')->exists()) {
            $permissionId = DB::table('permissions')->insertGetId([
                'slug' => 'tenant.audit.view',
                'description' => 'View the business audit trail and activity logs.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            // Every tenant-facing role may view its own business logs.
            foreach ([
                'business-owner', 'business-admin', 'business-finance-manager',
                'branch-manager', 'inventory-manager', 'stock-controller',
                'department-manager', 'job-requester', 'results-reviewer',
                'tenant-auditor', 'pos-manager', 'pos-cashier', 'tenant-read-only',
            ] as $slug) {
                $roleId = DB::table('roles')->where('slug', $slug)->value('id');
                if ($roleId !== null) {
                    DB::table('role_permissions')->updateOrInsert(
                        ['role_id' => $roleId, 'permission_id' => $permissionId],
                        ['role_id' => $roleId, 'permission_id' => $permissionId],
                    );
                }
            }
        }
    }

    public function down(): void
    {
        $permissionId = DB::table('permissions')->where('slug', 'tenant.audit.view')->value('id');
        if ($permissionId !== null) {
            DB::table('role_permissions')->where('permission_id', $permissionId)->delete();
            DB::table('permissions')->where('id', $permissionId)->delete();
        }
    }
};
