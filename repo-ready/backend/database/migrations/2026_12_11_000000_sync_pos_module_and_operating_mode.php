<?php

use App\Models\Tenant;
use App\Services\Capabilities\EntitlementService;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Keeps operating_mode, requested_modules and the pos.sales entitlement
     * consistent for existing workspaces: the POS module and the BrathaMatu
     * POS operating mode are two halves of one upgrade, so drift left by
     * earlier provisioning paths is repaired here. syncPosSalesEntitlement
     * only fills missing grants — platform suspensions are left untouched.
     * Tenants are few enough that a chunked model pass is fine and keeps the
     * JSON module list portable across databases.
     */
    public function up(): void
    {
        $entitlements = app(EntitlementService::class);

        Tenant::query()->chunkById(100, function ($tenants) use ($entitlements): void {
            foreach ($tenants as $tenant) {
                $modules = $tenant->requested_modules ?? ['stocktaking'];
                $hasPosModule = in_array('pos', $modules, true);
                $isPosMode = $tenant->operating_mode === 'brathamatu_pos';

                if (! $hasPosModule && ! $isPosMode) {
                    continue;
                }

                if ($hasPosModule && ! $isPosMode) {
                    $tenant->operating_mode = 'brathamatu_pos';
                } elseif (! $hasPosModule && $isPosMode) {
                    $tenant->requested_modules = array_values(array_unique([...$modules, 'pos']));
                    $hasPosModule = true;
                }

                if ($tenant->isDirty()) {
                    $tenant->save();
                }

                if ($hasPosModule) {
                    $entitlements->syncPosSalesEntitlement($tenant);
                }
            }
        });
    }

    public function down(): void
    {
        // Data reconciliation is not reversible: the previous drift state is
        // unknown and restoring it would re-break POS access.
    }
};
