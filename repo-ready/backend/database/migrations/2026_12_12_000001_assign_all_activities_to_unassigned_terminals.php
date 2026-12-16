<?php

use App\Models\Tenant;
use App\Models\TenantActivity;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * A terminal with no activity assignments cannot sell at all once a
     * tenant has multiple active activities — the resolver refuses to guess.
     * Existing terminals created before activity assignment existed are
     * stuck in that state, so give each unassigned active terminal every
     * active activity; cashiers then pick the activity per sale through the
     * existing terminal activity selector. Terminals that already have at
     * least one assignment are left untouched.
     */
    public function up(): void
    {
        Tenant::query()->chunkById(100, function ($tenants): void {
            foreach ($tenants as $tenant) {
                $activities = TenantActivity::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->orderByDesc('is_primary')
                    ->orderBy('name')
                    ->get(['id']);

                if ($activities->count() < 2) {
                    continue;
                }

                $terminals = DB::table('pos_terminals')
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->whereNotExists(function ($query) use ($tenant): void {
                        $query->select(DB::raw(1))
                            ->from('tenant_activity_terminal_assignments')
                            ->whereColumn('tenant_activity_terminal_assignments.pos_terminal_id', 'pos_terminals.id')
                            ->where('tenant_activity_terminal_assignments.tenant_id', $tenant->id)
                            ->where('tenant_activity_terminal_assignments.status', 'active');
                    })
                    ->get(['id']);

                $now = now();
                foreach ($terminals as $terminal) {
                    $rows = $activities->map(fn (TenantActivity $activity): array => [
                        'tenant_id' => $tenant->id,
                        'tenant_activity_id' => $activity->id,
                        'pos_terminal_id' => $terminal->id,
                        'status' => 'active',
                        'assigned_by' => null,
                        'created_at' => $now,
                        'updated_at' => $now,
                    ])->all();

                    DB::table('tenant_activity_terminal_assignments')->insertOrIgnore($rows);
                }
            }
        });
    }

    public function down(): void
    {
        // Data backfill is not reversible: assignments created here are
        // indistinguishable from assignments made through the UI.
    }
};
