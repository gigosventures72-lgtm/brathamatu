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
     * @param array<int, true> $visited
     */
    private function isGrantedForTenant(int $tenantId, string $capabilitySlug, array $visited): bool
    {
        $capability = BusinessCapability::query()
            ->where('slug', $capabilitySlug)
            ->where('status', 'active')
            ->first();

        if ($capability === null || isset($visited[$capability->id]) || ! $this->hasActiveGrant($tenantId, $capability->id)) {
            return false;
        }
        $visited[$capability->id] = true;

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
