<?php

namespace App\Services\Configuration;

use App\Models\ConfigurationChangeLog;
use App\Models\FeatureFlag;
use App\Models\Tenant;
use App\Models\TenantFeatureFlag;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class FeatureFlagService
{
    public function __construct(private readonly ConfigurationRiskPolicy $riskPolicy) {}

    /**
     * @param array{enabled?: bool, rollout_percent?: int} $state
     */
    public function proposeGlobalChange(FeatureFlag $flag, array $state, string $reason, int $actorId): ConfigurationChangeLog
    {
        $before = [
            'enabled' => $flag->enabled,
            'rollout_percent' => $flag->rollout_percent,
        ];
        $after = array_replace($before, $state);
        $requiresApproval = ($this->riskPolicy->isSensitive($flag->key)
            || in_array($flag->risk_level, ['high', 'critical'], true))
            && ($after['enabled'] || $after['rollout_percent'] > $before['rollout_percent']);

        return DB::transaction(function () use ($flag, $before, $after, $reason, $actorId, $requiresApproval): ConfigurationChangeLog {
            $change = ConfigurationChangeLog::query()->create([
                'entity_type' => 'feature_flag',
                'scope_type' => 'platform',
                'scope_id' => $flag->key,
                'scope_key' => 'feature_flag:' . $flag->key,
                'status' => $requiresApproval ? 'pending' : 'applied',
                'risk_level' => $flag->risk_level,
                'before' => $before,
                'after' => $after,
                'reason' => $reason,
                'requested_by' => $actorId,
                'feature_flag_id' => $flag->id,
            ]);

            if (! $requiresApproval) {
                $flag->update($after);
            }

            return $change->refresh();
        });
    }

    public function proposeTenantOverride(
        Tenant $tenant,
        FeatureFlag $flag,
        bool $enabled,
        string $reason,
        int $actorId,
    ): ConfigurationChangeLog {
        $override = TenantFeatureFlag::query()
            ->where('tenant_id', $tenant->id)
            ->where('feature_flag_id', $flag->id)
            ->first();
        $before = ['enabled' => $override?->enabled];
        $after = ['enabled' => $enabled];
        $requiresApproval = $flag->is_active
            && $flag->enabled
            && $enabled
            && ($this->riskPolicy->isSensitive($flag->key)
                || in_array($flag->risk_level, ['high', 'critical'], true));

        return DB::transaction(function () use ($tenant, $flag, $before, $after, $reason, $actorId, $requiresApproval): ConfigurationChangeLog {
            $change = ConfigurationChangeLog::query()->create([
                'tenant_id' => $tenant->id,
                'entity_type' => 'tenant_feature_flag',
                'scope_type' => 'tenant_feature_flag',
                'scope_id' => $tenant->uuid . ':' . $flag->key,
                'scope_key' => 'tenant_feature_flag:' . $tenant->uuid . ':' . $flag->key,
                'status' => $requiresApproval ? 'pending' : 'applied',
                'risk_level' => $flag->risk_level,
                'before' => $before,
                'after' => $after,
                'reason' => $reason,
                'requested_by' => $actorId,
                'feature_flag_id' => $flag->id,
            ]);

            if (! $requiresApproval) {
                $this->saveTenantOverride($tenant->id, $flag->id, $enabled, $reason, $actorId);
            }

            return $change->refresh();
        });
    }

    public function approve(ConfigurationChangeLog $change, int $actorId): ConfigurationChangeLog
    {
        if ($change->status !== 'pending' || ! in_array($change->entity_type, ['feature_flag', 'tenant_feature_flag'], true)) {
            throw ValidationException::withMessages([
                'change' => ['This is not a pending feature-flag change.'],
            ]);
        }
        if ($change->requested_by === $actorId) {
            throw ValidationException::withMessages([
                'change' => ['The requester cannot approve their own change.'],
            ]);
        }

        return DB::transaction(function () use ($change, $actorId): ConfigurationChangeLog {
            $flag = FeatureFlag::query()->lockForUpdate()->findOrFail($change->feature_flag_id);
            if ($change->entity_type === 'feature_flag') {
                $current = [
                    'enabled' => $flag->enabled,
                    'rollout_percent' => $flag->rollout_percent,
                ];
                $this->assertUnchanged($current, $change->before ?? []);
                $flag->update($change->after ?? []);
            } else {
                $tenant = Tenant::query()->findOrFail($change->tenant_id);
                $override = TenantFeatureFlag::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('feature_flag_id', $flag->id)
                    ->first();
                $current = ['enabled' => $override?->enabled];
                $this->assertUnchanged($current, $change->before ?? []);
                $this->saveTenantOverride(
                    $tenant->id,
                    $flag->id,
                    (bool) ($change->after['enabled'] ?? false),
                    $change->reason,
                    $actorId,
                );
            }

            $change->update([
                'status' => 'approved',
                'approved_by' => $actorId,
                'reviewed_at' => now(),
            ]);

            return $change->refresh();
        });
    }

    public function isEnabled(string $key, ?Tenant $tenant = null): bool
    {
        $flag = FeatureFlag::query()
            ->where('key', $key)
            ->where('is_active', true)
            ->first();
        if ($flag === null || ! $flag->enabled) {
            return false;
        }
        if ($tenant === null) {
            return $flag->rollout_percent === 100;
        }

        $override = TenantFeatureFlag::query()
            ->where('tenant_id', $tenant->id)
            ->where('feature_flag_id', $flag->id)
            ->first();
        if ($override !== null) {
            return $override->enabled;
        }

        if ($flag->rollout_percent === 0) {
            return false;
        }
        if ($flag->rollout_percent === 100) {
            return true;
        }

        $bucket = hexdec(substr(hash('sha256', $flag->key . ':' . $tenant->uuid), 0, 8)) % 100;

        return $bucket < $flag->rollout_percent;
    }

    private function saveTenantOverride(int $tenantId, int $flagId, bool $enabled, string $reason, int $actorId): void
    {
        TenantFeatureFlag::query()->updateOrCreate(
            ['tenant_id' => $tenantId, 'feature_flag_id' => $flagId],
            [
                'enabled' => $enabled,
                'reason' => $reason,
                'updated_by' => $actorId,
            ],
        );
    }

    private function assertUnchanged(array $current, array $expected): void
    {
        ksort($current);
        ksort($expected);
        if ($current !== $expected) {
            throw ValidationException::withMessages([
                'change' => ['The feature flag changed after this request; submit a new request using its current state.'],
            ]);
        }
    }
}
