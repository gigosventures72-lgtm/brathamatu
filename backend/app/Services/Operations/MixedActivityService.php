<?php

namespace App\Services\Operations;

use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantActivityCataloguePolicy;
use App\Models\TenantActivityConflict;
use App\Models\TenantActivityTerminalAssignment;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class MixedActivityService
{
    public function assignTerminal(
        Tenant $tenant,
        TenantActivity $activity,
        PosTerminal $terminal,
        User $actor,
    ): TenantActivityTerminalAssignment {
        if ($activity->tenant_id !== $tenant->id || $terminal->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'terminal_id' => ['The activity and terminal must belong to the selected tenant.'],
            ]);
        }
        if ($terminal->branch_id !== null
            && ! $activity->branches()->where('branches.id', $terminal->branch_id)->exists()) {
            throw ValidationException::withMessages([
                'terminal_id' => ['The terminal branch is not associated with this activity.'],
            ]);
        }

        return DB::transaction(function () use ($tenant, $activity, $terminal, $actor): TenantActivityTerminalAssignment {
            $existing = TenantActivityTerminalAssignment::query()
                ->where('tenant_id', $tenant->id)
                ->where('tenant_activity_id', $activity->id)
                ->where('pos_terminal_id', $terminal->id)
                ->lockForUpdate()
                ->first();
            if ($existing !== null) {
                if ($existing->status !== 'active') {
                    $existing->update(['status' => 'active', 'assigned_by' => $actor->id]);
                }

                return $existing;
            }

            return TenantActivityTerminalAssignment::query()->create([
                'tenant_id' => $tenant->id,
                'tenant_activity_id' => $activity->id,
                'pos_terminal_id' => $terminal->id,
                'status' => 'active',
                'assigned_by' => $actor->id,
            ]);
        });
    }

    public function unassignTerminal(
        Tenant $tenant,
        TenantActivity $activity,
        PosTerminal $terminal,
    ): void {
        if ($activity->tenant_id !== $tenant->id || $terminal->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'terminal_id' => ['The activity and terminal must belong to the selected tenant.'],
            ]);
        }

        TenantActivityTerminalAssignment::query()
            ->where('tenant_id', $tenant->id)
            ->where('tenant_activity_id', $activity->id)
            ->where('pos_terminal_id', $terminal->id)
            ->where('status', 'active')
            ->update(['status' => 'revoked']);
    }

    public function setCataloguePolicy(
        Tenant $tenant,
        TenantActivity $activity,
        string $scope,
        array $configuration,
        User $actor,
    ): TenantActivityCataloguePolicy {
        if ($activity->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'tenant_activity_id' => ['The activity does not belong to the selected tenant.'],
            ]);
        }
        if (! in_array($scope, ['shared', 'separated'], true)) {
            throw ValidationException::withMessages([
                'catalogue_scope' => ['Catalogue scope must be shared or separated.'],
            ]);
        }

        return DB::transaction(function () use ($tenant, $activity, $scope, $configuration, $actor): TenantActivityCataloguePolicy {
            $policy = TenantActivityCataloguePolicy::query()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'tenant_activity_id' => $activity->id,
                ],
                [
                    'catalogue_scope' => $scope,
                    'configuration' => $configuration,
                    'updated_by' => $actor->id,
                ],
            );

            if ($scope === 'shared' && $activity->tenant->catalogue_policy === 'separated') {
                $this->detectConflict(
                    $tenant,
                    $activity,
                    'catalogue_scope',
                    'medium',
                    'The tenant is separated by catalogue, but this activity requested a shared catalogue.',
                    ['tenant_catalogue_policy' => 'separated', 'activity_catalogue_scope' => $scope],
                );
            } else {
                TenantActivityConflict::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('tenant_activity_id', $activity->id)
                    ->where('type', 'catalogue_scope')
                    ->where('status', 'open')
                    ->update([
                        'status' => 'resolved',
                        'resolved_by' => $actor->id,
                        'resolved_at' => now(),
                        'resolution' => 'Catalogue scope updated to a consistent value.',
                    ]);
            }

            return $policy;
        });
    }

    public function summary(Tenant $tenant): array
    {
        $activities = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->with(['category', 'branches', 'departments'])
            ->orderByDesc('is_primary')
            ->orderBy('name')
            ->get();

        $terminalAssignments = TenantActivityTerminalAssignment::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->with(['activity.category', 'terminal.branch'])
            ->get();

        $policies = TenantActivityCataloguePolicy::query()
            ->where('tenant_id', $tenant->id)
            ->get()
            ->keyBy('tenant_activity_id');

        $conflicts = TenantActivityConflict::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'open')
            ->with('tenantActivity')
            ->get();

        $activitySummaries = $activities->map(function (TenantActivity $activity) use ($policies, $terminalAssignments): array {
            $policy = $policies->get($activity->id);
            $terminalIds = $terminalAssignments
                ->where('tenant_activity_id', $activity->id)
                ->map(fn (TenantActivityTerminalAssignment $assignment): array => [
                    'id' => $assignment->terminal?->uuid,
                    'name' => $assignment->terminal?->name,
                    'profile_key' => $assignment->terminal?->profile_key,
                ])
                ->values()
                ->all();

            return [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'is_primary' => (bool) $activity->is_primary,
                'category' => $activity->category ? [
                    'stable_key' => $activity->category->stable_key,
                    'slug' => $activity->category->slug,
                    'name' => $activity->category->name,
                ] : null,
                'branch_ids' => $activity->branches->pluck('uuid')->values()->all(),
                'department_ids' => $activity->departments->pluck('uuid')->values()->all(),
                'catalogue_scope' => $policy?->catalogue_scope ?? 'shared',
                'terminals' => $terminalIds,
            ];
        })->values()->all();

        return [
            'tenant' => [
                'id' => $tenant->uuid,
                'name' => $tenant->name,
                'catalogue_policy' => $tenant->catalogue_policy,
            ],
            'activities' => $activitySummaries,
            'open_conflicts' => $conflicts->map(fn (TenantActivityConflict $conflict): array => [
                'id' => $conflict->uuid,
                'activity_id' => $conflict->tenantActivity?->uuid,
                'type' => $conflict->type,
                'severity' => $conflict->severity,
                'description' => $conflict->description,
                'context' => $conflict->context,
                'created_at' => $conflict->created_at?->toIso8601String(),
            ])->values()->all(),
        ];
    }

    public function resolveConflict(
        Tenant $tenant,
        TenantActivityConflict $conflict,
        User $actor,
        string $resolution,
    ): TenantActivityConflict {
        if ($conflict->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages([
                'conflict' => ['The conflict does not belong to this tenant.'],
            ]);
        }
        if ($conflict->status !== 'open') {
            throw ValidationException::withMessages([
                'conflict' => ['Only open conflicts can be resolved.'],
            ]);
        }

        $conflict->update([
            'status' => 'resolved',
            'resolved_by' => $actor->id,
            'resolved_at' => now(),
            'resolution' => $resolution,
        ]);

        return $conflict->refresh();
    }

    private function detectConflict(
        Tenant $tenant,
        TenantActivity $activity,
        string $type,
        string $severity,
        string $description,
        array $context,
    ): void {
        TenantActivityConflict::query()->updateOrCreate(
            [
                'tenant_id' => $tenant->id,
                'tenant_activity_id' => $activity->id,
                'type' => $type,
                'status' => 'open',
            ],
            [
                'severity' => $severity,
                'description' => $description,
                'context' => $context,
            ],
        );
    }
}
