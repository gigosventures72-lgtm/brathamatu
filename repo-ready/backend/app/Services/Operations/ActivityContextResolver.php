<?php

namespace App\Services\Operations;

use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantActivityTerminalAssignment;
use App\Models\User;
use App\Services\Tenancy\MemberAccessScope;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

/**
 * Resolves the activity a POS terminal is operating under.
 *
 * Legacy tenants with no configured activities keep working without an activity context.
 * Once activities exist, the context is never guessed: it must come from an explicit
 * request, a unique terminal assignment, or a tenant that has exactly one activity.
 */
final class ActivityContextResolver
{
    public function __construct(private readonly MemberAccessScope $memberScope) {}

    public function resolve(
        Tenant $tenant,
        PosTerminal $terminal,
        ?string $requestedActivityUuid = null,
        ?User $user = null,
    ): ?TenantActivity {
        $activities = $this->activeActivities($tenant, $user);
        if ($activities->isEmpty()) {
            if ($user !== null && $this->memberScope->activityIds($user, $tenant) !== null) {
                abort(403, 'You are not assigned to any activity in this business.');
            }

            return null;
        }

        $assignedIds = $this->assignedActivityIds($tenant, $terminal)
            ->filter(fn (int $id): bool => $activities->contains('id', $id))
            ->values();

        if ($requestedActivityUuid !== null && $requestedActivityUuid !== '') {
            $activity = $activities->firstWhere('uuid', $requestedActivityUuid);
            if ($activity === null) {
                $requested = TenantActivity::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('uuid', $requestedActivityUuid)
                    ->first();

                if ($requested !== null && $user !== null) {
                    $this->memberScope->assertActivityAllowed($user, $tenant, $requested);
                }

                throw ValidationException::withMessages([
                    'activity_id' => ['The selected activity is not active for this business.'],
                ]);
            }

            if ($assignedIds->isNotEmpty() && ! $assignedIds->contains($activity->id)) {
                throw ValidationException::withMessages([
                    'activity_id' => ['The selected activity is not assigned to this terminal.'],
                ]);
            }

            if ($assignedIds->isEmpty() && $activities->count() > 1) {
                throw ValidationException::withMessages([
                    'activity_id' => ['Assign the activity to this terminal before selling under it.'],
                ]);
            }

            return $activity;
        }

        if ($assignedIds->count() === 1) {
            return $activities->firstWhere('id', $assignedIds->first());
        }

        if ($assignedIds->count() > 1) {
            throw ValidationException::withMessages([
                'activity_id' => ['Select the activity for this sale. This terminal has multiple assignments.'],
            ]);
        }

        if ($activities->count() === 1) {
            return $activities->first();
        }

        throw ValidationException::withMessages([
            'activity_id' => ['Select the activity for this sale or assign one to the terminal.'],
        ]);
    }

    /**
     * @return Collection<int, TenantActivity>
     */
    public function activeActivities(Tenant $tenant, ?User $user = null): Collection
    {
        $activities = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->orderByDesc('is_primary')
            ->orderBy('name')
            ->get();

        return $user === null
            ? $activities
            : $this->memberScope->filterActivities($user, $tenant, $activities);
    }

    /**
     * @return Collection<int, int>
     */
    public function assignedActivityIds(Tenant $tenant, PosTerminal $terminal): Collection
    {
        return TenantActivityTerminalAssignment::query()
            ->where('tenant_id', $tenant->id)
            ->where('pos_terminal_id', $terminal->id)
            ->where('status', 'active')
            ->whereHas('activity', fn ($activity) => $activity->where('status', 'active'))
            ->pluck('tenant_activity_id')
            ->map(fn ($id): int => (int) $id)
            ->values();
    }
}
