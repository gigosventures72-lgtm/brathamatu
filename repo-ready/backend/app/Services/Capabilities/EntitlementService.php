<?php

namespace App\Services\Capabilities;

use App\Models\BusinessCapability;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class EntitlementService
{
    public function isGranted(Tenant|int $tenant, string $capabilitySlug): bool
    {
        $tenantId = $tenant instanceof Tenant ? $tenant->id : $tenant;

        return $this->isGrantedForTenant($tenantId, $capabilitySlug, []);
    }

    /**
     * @param  array<int, true>  $visited
     */
    private function isGrantedForTenant(int $tenantId, string $capabilitySlug, array $visited): bool
    {
        $capability = BusinessCapability::query()
            ->where('slug', $capabilitySlug)
            ->where('status', 'active')
            ->first();

        if ($capability === null || isset($visited[$capability->id])) {
            return false;
        }
        $visited[$capability->id] = true;

        if (! $this->hasActiveGrant($tenantId, $capability->id)
            && ! $this->isIncludedByGrantedCapability($tenantId, $capability->id, $visited)) {
            return false;
        }

        $requiredIds = DB::table('capability_relations')
            ->where('capability_id', $capability->id)
            ->where('relationship', 'requires')
            ->pluck('related_capability_id');

        foreach ($requiredIds as $requiredId) {
            $required = BusinessCapability::query()->find($requiredId);
            if ($required === null || ! $this->isGrantedForTenant($tenantId, $required->slug, $visited)) {
                return false;
            }
        }

        $conflictIds = DB::table('capability_relations')
            ->where('relationship', 'conflicts')
            ->where(function ($query) use ($capability): void {
                $query->where('capability_id', $capability->id)
                    ->orWhere('related_capability_id', $capability->id);
            })
            ->get(['capability_id', 'related_capability_id'])
            ->map(fn ($relation) => $relation->capability_id === $capability->id
                ? $relation->related_capability_id
                : $relation->capability_id);

        foreach ($conflictIds as $conflictId) {
            $conflict = BusinessCapability::query()->find($conflictId);
            if ($conflict !== null && $this->hasActiveGrant($tenantId, (int) $conflictId)) {
                return false;
            }
        }

        return true;
    }

    /**
     * A capability can be satisfied without its own entitlement row when an
     * actively granted capability declares an "includes" relation to it
     * (for example pos.sales includes stocktaking.core).
     *
     * @param  array<int, true>  $visited
     */
    private function isIncludedByGrantedCapability(int $tenantId, int $capabilityId, array $visited): bool
    {
        $includingIds = DB::table('capability_relations')
            ->where('related_capability_id', $capabilityId)
            ->where('relationship', 'includes')
            ->pluck('capability_id');

        foreach ($includingIds as $includingId) {
            $including = BusinessCapability::query()->find($includingId);
            if ($including !== null
                && $including->status === 'active'
                && $this->isGrantedForTenant($tenantId, $including->slug, $visited)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Grants a single capability entitlement to a tenant.
     */
    public function grant(Tenant $tenant, string $capabilitySlug, ?int $actorId = null, ?string $reason = null): bool
    {
        $capability = BusinessCapability::query()
            ->where('slug', $capabilitySlug)
            ->where('status', 'active')
            ->with('entitlement')
            ->first();

        $entitlement = $capability?->entitlement;
        if ($entitlement === null) {
            return false;
        }

        TenantEntitlement::query()->updateOrCreate(
            [
                'tenant_id' => $tenant->id,
                'capability_entitlement_id' => $entitlement->id,
            ],
            [
                'status' => 'active',
                'value' => true,
                'reason' => $reason ?? 'Granted by platform',
                'granted_by' => $actorId,
            ],
        );

        return true;
    }

    /**
     * Ensures a tenant that operates the BrathaMatu POS workspace holds the
     * pos.sales entitlement. Fills gaps only: an existing entitlement row
     * (active or suspended) is left untouched so platform suspensions are
     * never silently reversed by tenant-side updates.
     */
    public function syncPosSalesEntitlement(Tenant $tenant, ?int $actorId = null): void
    {
        $wantsPos = $tenant->operating_mode === 'brathamatu_pos'
            || in_array('pos', $tenant->requested_modules ?? [], true);
        if (! $wantsPos) {
            return;
        }

        $capability = BusinessCapability::query()
            ->where('slug', 'pos.sales')
            ->where('status', 'active')
            ->with('entitlement')
            ->first();
        $entitlement = $capability?->entitlement;
        if ($entitlement === null) {
            return;
        }

        $exists = TenantEntitlement::query()
            ->where('tenant_id', $tenant->id)
            ->where('capability_entitlement_id', $entitlement->id)
            ->exists();

        if (! $exists) {
            $this->grant($tenant, 'pos.sales', $actorId, 'Granted on POS workspace activation');
        }
    }

    public function assertGrantable(Tenant $tenant, BusinessCapability $capability): void
    {
        if ($capability->status !== 'active') {
            throw ValidationException::withMessages([
                'capability' => ['Only active capabilities can be granted.'],
            ]);
        }

        $relations = DB::table('capability_relations')
            ->where('capability_id', $capability->id)
            ->get(['related_capability_id', 'relationship']);

        foreach ($relations as $relation) {
            $related = BusinessCapability::query()->find($relation->related_capability_id);
            if ($related === null) {
                continue;
            }

            if ($relation->relationship === 'requires' && ! $this->isGranted($tenant, $related->slug)) {
                throw ValidationException::withMessages([
                    'capability' => ["Grant the required capability {$related->slug} first."],
                ]);
            }
            if ($relation->relationship === 'conflicts' && $this->isGranted($tenant, $related->slug)) {
                throw ValidationException::withMessages([
                    'capability' => ["The capability conflicts with {$related->slug}, which is already entitled."],
                ]);
            }
        }

        $reverseConflictIds = DB::table('capability_relations')
            ->where('related_capability_id', $capability->id)
            ->where('relationship', 'conflicts')
            ->pluck('capability_id');
        foreach ($reverseConflictIds as $conflictId) {
            $conflict = BusinessCapability::query()->find($conflictId);
            if ($conflict !== null && $this->isGranted($tenant, $conflict->slug)) {
                throw ValidationException::withMessages([
                    'capability' => ["The capability conflicts with {$conflict->slug}, which is already entitled."],
                ]);
            }
        }
    }

    /**
     * Grants the core capability bundle every new workspace needs. Stocktaking
     * is the baseline product, so stocktaking.core is always granted; pos.sales
     * is only granted when the workspace actually chose POS (BrathaMatu POS
     * operating mode or an explicit pos module request). Optional/paid
     * capabilities remain ungranted until the platform assigns them.
     *
     * @return int Number of entitlement rows written.
     */
    public function grantCoreBundle(Tenant|int $tenant, ?int $actorId = null): int
    {
        $tenantModel = $tenant instanceof Tenant ? $tenant : Tenant::query()->find($tenant);
        $tenantId = $tenant instanceof Tenant ? $tenant->id : $tenant;
        $wantsPos = $tenantModel !== null
            && ($tenantModel->operating_mode === 'brathamatu_pos'
                || in_array('pos', $tenantModel->requested_modules ?? [], true));

        $slugs = ['catalogue.core', 'inventory.core', 'stocktaking.core', 'purchasing.suppliers'];
        if ($wantsPos) {
            $slugs[] = 'pos.sales';
        }
        $written = 0;

        BusinessCapability::query()
            ->whereIn('slug', $slugs)
            ->where('status', 'active')
            ->with('entitlement')
            ->get()
            ->each(function (BusinessCapability $capability) use ($tenantId, $actorId, &$written): void {
                $entitlement = $capability->entitlement;
                if ($entitlement === null) {
                    return;
                }

                TenantEntitlement::query()->updateOrCreate(
                    [
                        'tenant_id' => $tenantId,
                        'capability_entitlement_id' => $entitlement->id,
                    ],
                    [
                        'status' => 'active',
                        'value' => true,
                        'reason' => 'Granted during tenant provisioning',
                        'granted_by' => $actorId,
                    ],
                );
                $written++;
            });

        return $written;
    }

    private function hasActiveGrant(int $tenantId, int $capabilityId): bool
    {
        return TenantEntitlement::query()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereHas('entitlement', fn ($query) => $query->where('business_capability_id', $capabilityId))
            ->where(fn ($query) => $query->whereNull('starts_at')->orWhere('starts_at', '<=', now()))
            ->where(fn ($query) => $query->whereNull('ends_at')->orWhere('ends_at', '>', now()))
            ->exists();
    }
}
