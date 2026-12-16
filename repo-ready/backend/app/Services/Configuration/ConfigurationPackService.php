<?php

namespace App\Services\Configuration;

use App\Models\BusinessCapability;
use App\Models\ConfigurationChangeLog;
use App\Models\ConfigurationPackVersion;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantConfigurationPackAssignment;
use App\Services\Capabilities\EntitlementService;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ConfigurationPackService
{
    public function __construct(
        private readonly EntitlementService $entitlements,
        private readonly ConfigurationRiskPolicy $riskPolicy,
    ) {}

    public function proposeAssignment(
        Tenant $tenant,
        TenantActivity $activity,
        ConfigurationPackVersion $version,
        int $priority,
        string $reason,
        int $actorId,
    ): ConfigurationChangeLog {
        if ($activity->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'activity_id' => ['The activity does not belong to the selected tenant.'],
            ]);
        }
        if ($version->status !== 'published' || $version->pack?->status !== 'active') {
            throw ValidationException::withMessages([
                'configuration_pack_version_id' => ['Only published versions of active packs can be assigned.'],
            ]);
        }

        $version->loadMissing('capabilities');
        foreach ($version->capabilities as $capability) {
            if ($capability->pivot->is_required && ! $this->entitlements->isGranted($tenant, $capability->slug)) {
                throw ValidationException::withMessages([
                    'configuration_pack_version_id' => ["The tenant is not entitled to required capability {$capability->slug}."],
                ]);
            }
        }
        $this->assertNoAssignedConflicts($tenant, $activity, $version);

        $existing = TenantConfigurationPackAssignment::query()
            ->where('tenant_activity_id', $activity->id)
            ->where('configuration_pack_id', $version->configuration_pack_id)
            ->first();
        $before = [
            'configuration_pack_version_uuid' => $existing?->packVersion?->uuid,
            'priority' => $existing?->priority,
        ];
        $after = [
            'configuration_pack_version_uuid' => $version->uuid,
            'priority' => $priority,
        ];
        $riskAndAutoApply = $this->riskAndAutoApply($version);
        $scopeId = $tenant->uuid . ':' . $activity->uuid . ':' . $version->pack?->slug;

        return DB::transaction(function () use ($tenant, $activity, $version, $priority, $reason, $actorId, $before, $after, $riskAndAutoApply, $scopeId): ConfigurationChangeLog {
            $change = ConfigurationChangeLog::query()->create([
                'tenant_id' => $tenant->id,
                'entity_type' => 'pack_assignment',
                'scope_type' => 'activity',
                'scope_id' => $scopeId,
                'scope_key' => 'pack_assignment:' . $scopeId,
                'status' => $riskAndAutoApply['auto_apply'] ? 'applied' : 'pending',
                'risk_level' => $riskAndAutoApply['risk_level'],
                'before' => $before,
                'after' => $after,
                'reason' => $reason,
                'requested_by' => $actorId,
                'configuration_pack_version_id' => $version->id,
            ]);

            if ($riskAndAutoApply['auto_apply']) {
                $this->saveAssignment($tenant, $activity, $version, $priority, $actorId);
            }

            return $change->refresh();
        });
    }

    public function approve(ConfigurationChangeLog $change, int $actorId): ConfigurationChangeLog
    {
        if ($change->status !== 'pending' || $change->entity_type !== 'pack_assignment') {
            throw ValidationException::withMessages([
                'change' => ['This is not a pending configuration-pack assignment.'],
            ]);
        }
        if ($change->requested_by === $actorId) {
            throw ValidationException::withMessages([
                'change' => ['The requester cannot approve their own change.'],
            ]);
        }

        return DB::transaction(function () use ($change, $actorId): ConfigurationChangeLog {
            $tenant = Tenant::query()->findOrFail($change->tenant_id);
            [$tenantUuid, $activityUuid, $packSlug] = explode(':', $change->scope_id, 3);
            if ($tenant->uuid !== $tenantUuid) {
                throw ValidationException::withMessages([
                    'change' => ['The tenant scope for this pack assignment is invalid.'],
                ]);
            }
            $activity = TenantActivity::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $activityUuid)
                ->firstOrFail();
            $version = ConfigurationPackVersion::query()
                ->with('pack')
                ->whereKey($change->configuration_pack_version_id)
                ->firstOrFail();
            if ($version->pack?->slug !== $packSlug || $version->status !== 'published') {
                throw ValidationException::withMessages([
                    'change' => ['The requested configuration-pack version is no longer available.'],
                ]);
            }

            $existing = TenantConfigurationPackAssignment::query()
                ->where('tenant_activity_id', $activity->id)
                ->where('configuration_pack_id', $version->configuration_pack_id)
                ->first();
            $current = [
                'configuration_pack_version_uuid' => $existing?->packVersion?->uuid,
                'priority' => $existing?->priority,
            ];
            $expected = $change->before ?? [];
            ksort($current);
            ksort($expected);
            if ($current !== $expected) {
                throw ValidationException::withMessages([
                    'change' => ['The pack assignment changed after this request; submit a new request using its current state.'],
                ]);
            }

            $this->assertNoAssignedConflicts($tenant, $activity, $version);
            $this->saveAssignment(
                $tenant,
                $activity,
                $version,
                (int) ($change->after['priority'] ?? 100),
                $actorId,
            );
            $change->update([
                'status' => 'approved',
                'approved_by' => $actorId,
                'reviewed_at' => now(),
            ]);

            return $change->refresh();
        });
    }

    private function saveAssignment(
        Tenant $tenant,
        TenantActivity $activity,
        ConfigurationPackVersion $version,
        int $priority,
        int $actorId,
    ): void {
        TenantConfigurationPackAssignment::query()->updateOrCreate(
            [
                'tenant_activity_id' => $activity->id,
                'configuration_pack_id' => $version->configuration_pack_id,
            ],
            [
                'tenant_id' => $tenant->id,
                'configuration_pack_version_id' => $version->id,
                'priority' => $priority,
                'status' => 'active',
                'assigned_by' => $actorId,
            ],
        );
    }

    private function assertNoAssignedConflicts(
        Tenant $tenant,
        TenantActivity $activity,
        ConfigurationPackVersion $version,
    ): void {
        $version->loadMissing('capabilities');
        $candidateIds = $version->capabilities->pluck('id')->all();
        $assignedIds = DB::table('tenant_configuration_pack_assignments')
            ->join('configuration_pack_capabilities', 'configuration_pack_capabilities.configuration_pack_version_id', '=', 'tenant_configuration_pack_assignments.configuration_pack_version_id')
            ->where('tenant_configuration_pack_assignments.tenant_id', $tenant->id)
            ->where('tenant_configuration_pack_assignments.tenant_activity_id', $activity->id)
            ->where('tenant_configuration_pack_assignments.status', 'active')
            ->where('tenant_configuration_pack_assignments.configuration_pack_id', '!=', $version->configuration_pack_id)
            ->pluck('configuration_pack_capabilities.business_capability_id')
            ->all();

        if ($candidateIds === [] || $assignedIds === []) {
            return;
        }

        $conflictExists = DB::table('capability_relations')
            ->where(function ($query) use ($candidateIds, $assignedIds): void {
                $query->where(function ($query) use ($candidateIds, $assignedIds): void {
                    $query->where('relationship', 'conflicts')
                        ->whereIn('capability_id', $candidateIds)
                        ->whereIn('related_capability_id', $assignedIds);
                })->orWhere(function ($query) use ($candidateIds, $assignedIds): void {
                    $query->where('relationship', 'conflicts')
                        ->whereIn('capability_id', $assignedIds)
                        ->whereIn('related_capability_id', $candidateIds);
                });
            })
            ->exists();
        if ($conflictExists) {
            throw ValidationException::withMessages([
                'configuration_pack_version_id' => ['The pack conflicts with an already assigned capability.'],
            ]);
        }

        $requiredIds = DB::table('capability_relations')
            ->whereIn('capability_id', $candidateIds)
            ->where('relationship', 'requires')
            ->pluck('related_capability_id');
        $availableIds = array_unique(array_merge($candidateIds, $assignedIds));
        if ($requiredIds->diff($availableIds)->isNotEmpty()) {
            throw ValidationException::withMessages([
                'configuration_pack_version_id' => ['All required capabilities must be available from this pack or another assigned pack.'],
            ]);
        }
    }

    /**
     * @return array{risk_level: string, auto_apply: bool}
     */
    private function riskAndAutoApply(ConfigurationPackVersion $version): array
    {
        $keys = array_keys($version->configuration ?? []);
        $rules = DB::table('configuration_rules')->whereIn('key', $keys)->get(['risk_level', 'auto_apply']);
        $rank = ['low' => 0, 'medium' => 1, 'high' => 2, 'critical' => 3];
        $risk = 'low';
        foreach ($rules as $rule) {
            if (($rank[$rule->risk_level] ?? 2) > $rank[$risk]) {
                $risk = $rule->risk_level;
            }
        }
        $hasSensitiveSetting = collect($keys)->contains(
            fn (string $key): bool => $this->riskPolicy->isSensitive($key),
        );
        if ($hasSensitiveSetting && $risk === 'low') {
            $risk = 'high';
        }

        return [
            'risk_level' => $risk,
            'auto_apply' => ! $hasSensitiveSetting
                && $risk === 'low'
                && $rules->count() === count($keys)
                && $rules->every(fn ($rule): bool => (bool) $rule->auto_apply),
        ];
    }
}
