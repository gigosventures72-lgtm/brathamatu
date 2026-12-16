<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * POS cashiers must not see tenant activity logs. The RBAC seeder no
     * longer grants tenant.audit.view to pos-cashier; detach it from
     * deployments where it was already granted.
     */
    public function up(): void
    {
        $permissionId = DB::table('permissions')->where('slug', 'tenant.audit.view')->value('id');
        $roleIds = DB::table('roles')->where('slug', 'pos-cashier')->pluck('id');

        if ($permissionId === null || $roleIds->isEmpty()) {
            return;
        }

        DB::table('role_permissions')
            ->whereIn('role_id', $roleIds)
            ->where('permission_id', $permissionId)
            ->delete();
    }

    public function down(): void
    {
        // Intentionally irreversible: re-granting audit access to cashiers
        // is a policy decision, not a schema rollback.
    }
};
