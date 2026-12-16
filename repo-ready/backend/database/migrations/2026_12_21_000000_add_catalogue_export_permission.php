<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $now = now();

        if (! DB::table('permissions')->where('slug', 'catalogue.export')->exists()) {
            $permissionId = DB::table('permissions')->insertGetId([
                'slug' => 'catalogue.export',
                'description' => 'Export the product catalogue to a spreadsheet.',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            // Roles that manage the catalogue may export it. View-only roles
            // (POS cashiers, auditors, read-only users) are deliberately
            // excluded.
            foreach (['business-owner', 'business-admin', 'inventory-manager'] as $slug) {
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
        $permissionId = DB::table('permissions')->where('slug', 'catalogue.export')->value('id');
        if ($permissionId !== null) {
            DB::table('role_permissions')->where('permission_id', $permissionId)->delete();
            DB::table('permissions')->where('id', $permissionId)->delete();
        }
    }
};
