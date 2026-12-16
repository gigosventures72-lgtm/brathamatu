<?php

namespace App\Services\Configuration;

use App\Models\Branch;
use App\Models\ConfigurationChangeLog;
use App\Models\ConfigurationRule;
use App\Models\ConfigurationVersion;
use App\Models\Department;
use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantConfiguration;
use App\Models\TenantConfigurationPackAssignment;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ConfigurationService
{
    private const SCOPE_TYPES = ['platform', 'industry', 'tenant', 'activity', 'branch', 'department', 'terminal'];

    public function __construct(
        private readonly FeatureFlagService $featureFlags,
        private readonly ConfigurationPackService $configurationPacks,
        private readonly ConfigurationRiskPolicy $riskPolicy,
    ) {}

    /**
     * @param array<string, mixed> $values
     */
    public function validateValues(string $scopeType, array $values, bool $validateDependencies = true): void
    {
        if (! in_array($scopeType, self::SCOPE_TYPES, true)) {
            throw ValidationException::withMessages([
                'scope_type' => ['The configuration scope is not supported.'],
            ]);
        }

        $rules = [];
        foreach ($values as $key => $value) {
            if (! is_string($key) || $key === '') {
                throw ValidationException::withMessages([
                    'values' => ['Configuration keys must be non-empty strings.'],
                ]);
            }

            $rule = ConfigurationRule::query()->where('key', $key)->where('is_active', true)->first();
            if ($rule === null) {
                throw ValidationException::withMessages([
                    'values' => ["The configuration key {$key} is not registered or active."],
                ]);
            }
            if (! in_array($scopeType, $rule->allowed_scopes ?? [], true)) {
                throw ValidationException::withMessages([
                    'values' => ["The configuration key {$key} is not allowed at {$scopeType} scope."],
                ]);
            }
            $this->validateValue($rule, $value);
            $rules[$key] = $rule;
        }

        if ($validateDependencies) {
            $this->validateRuleDependencies($values, $rules);
        }
    }

    /**
     * @param array<string, mixed> $changes
     */
    public function propose(
        ?Tenant $tenant,
        string $scopeType,
        string $scopeId,
        array $changes,
        string $reason,
        int $actorId,
        bool $replace = false,
        ?ConfigurationVersion $rollbackOf = null,
    ): ConfigurationChangeLog {
        $this->assertScope($tenant, $scopeType, $scopeId);
        $this->validateValues($scopeType, $changes, false);

        return DB::transaction(function () use ($tenant, $scopeType, $scopeId, $changes, $reason, $actorId, $replace, $rollbackOf): ConfigurationChangeLog {
            $scopeKey = self::scopeKey($scopeType, $scopeId);
            $before = $this->snapshot($scopeKey);
            $after = $replace ? $changes : array_replace($before, $changes);
            $this->validateValues($scopeType, $after);

            $changedKeys = $this->changedKeys($before, $after);
            if ($changedKeys === []) {
                throw ValidationException::withMessages([
                    'values' => ['The proposed configuration does not change the active values.'],
                ]);
            }
            $rules = ConfigurationRule::query()->whereIn('key', $changedKeys)->get()->keyBy('key');
            $riskLevel = $this->highestRisk($rules->pluck('risk_level')->all());
            $hasSensitiveSetting = collect($changedKeys)->contains(
                fn (string $key): bool => $this->riskPolicy->isSensitive($key),
            );
            if ($hasSensitiveSetting && $riskLevel === 'low') {
                $riskLevel = 'high';
            }
            $autoApply = ! $hasSensitiveSetting
                && $riskLevel === 'low'
                && $rules->isNotEmpty()
                && $rules->every(fn (ConfigurationRule $rule): bool => $rule->auto_apply);

            $change = ConfigurationChangeLog::query()->create([
                'tenant_id' => $tenant?->id,
                'entity_type' => 'configuration',
                'scope_type' => $scopeType,
                'scope_id' => $scopeId,
                'scope_key' => $scopeKey,
                'status' => $autoApply ? 'applied' : 'pending',
                'risk_level' => $riskLevel,
                'before' => $before,
                'after' => $after,
                'reason' => $reason,
                'requested_by' => $actorId,
                'rollback_of_version_id' => $rollbackOf?->id,
            ]);

            if ($autoApply) {
                $version = $this->writeVersion(
                    $tenant?->id,
                    $scopeType,
                    $scopeId,
                    $scopeKey,
                    $after,
                    $reason,
                    $actorId,
                    null,
                    $rollbackOf?->id,
                );
                $change->update(['applied_version_id' => $version->id]);
            }

            return $change->refresh();
        });
    }

    /**
     * Resolve settings in increasing precedence: platform, industry defaults,
     * activity packs, tenant, activity, branch, department, terminal.
     *
     * @param array{activity?: string|null, branch?: string|null, department?: string|null, terminal?: string|null} $context
     * @return array{effective: array<string, mixed>, sources: array<string, string>, precedence: array<int, string>}
     */
    public function resolve(Tenant $tenant, array $context = []): array
    {
        $activity = $this->findScopedModel(TenantActivity::class, $tenant, $context['activity'] ?? null, 'activity');
        $branch = $this->findScopedModel(Branch::class, $tenant, $context['branch'] ?? null, 'branch');
        $department = $this->findScopedModel(Department::class, $tenant, $context['department'] ?? null, 'department');
        $terminal = $this->findScopedModel(PosTerminal::class, $tenant, $context['terminal'] ?? null, 'terminal');

        if ($department !== null && $branch !== null && $department->branch_id !== $branch->id) {
            throw ValidationException::withMessages([
                'department' => ['The department does not belong to the selected branch.'],
            ]);
        }
        if ($activity !== null && $branch !== null && ! DB::table('branch_activities')
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->where('tenant_activity_id', $activity->id)
            ->exists()) {
            throw ValidationException::withMessages([
                'branch' => ['The selected branch is not associated with the activity.'],
            ]);
        }
        if ($activity !== null && $department !== null && ! DB::table('department_activities')
            ->where('tenant_id', $tenant->id)
            ->where('department_id', $department->id)
            ->where('tenant_activity_id', $activity->id)
            ->exists()) {
            throw ValidationException::withMessages([
                'department' => ['The selected department is not associated with the activity.'],
            ]);
        }
        if ($terminal !== null && $branch !== null && $terminal->branch_id !== $branch->id) {
            throw ValidationException::withMessages([
                'terminal' => ['The terminal does not belong to the selected branch.'],
            ]);
        }
        if ($activity !== null && $terminal !== null && $terminal->branch_id !== null && ! DB::table('branch_activities')
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $terminal->branch_id)
            ->where('tenant_activity_id', $activity->id)
            ->exists()) {
            throw ValidationException::withMessages([
                'terminal' => ['The terminal branch is not associated with the activity.'],
            ]);
        }

        $effective = [];
        $sources = [];
        $precedence = [];
        $apply = function (string $type, string $id, ?int $tenantId, string $label) use (&$effective, &$sources, &$precedence): void {
            $scopeKey = self::scopeKey($type, $id);
            foreach ($this->snapshot($scopeKey, $tenantId) as $key => $value) {
                $effective[$key] = $value;
                $sources[$key] = $label;
            }
            $precedence[] = $label;
        };

        $apply('platform', 'platform', null, 'platform');

        $industryKey = $activity?->category?->stable_key;
        if ($industryKey !== null) {
            $apply('industry', $industryKey, null, 'industry');
        }
        if ($activity !== null) {
            $assignments = TenantConfigurationPackAssignment::query()
                ->where('tenant_id', $tenant->id)
                ->where('tenant_activity_id', $activity->id)
                ->where('status', 'active')
                ->with('packVersion')
                ->orderBy('priority')
                ->orderBy('id')
                ->get();
            foreach ($assignments as $assignment) {
                foreach ($assignment->packVersion?->configuration ?? [] as $key => $value) {
                    $effective[$key] = $value;
                    $sources[$key] = 'pack:' . $assignment->packVersion->pack?->slug;
                }
                $precedence[] = 'pack:' . $assignment->packVersion?->pack?->slug;
            }
        }

        $apply('tenant', $tenant->uuid, $tenant->id, 'tenant');
        if ($activity !== null) {
            $apply('activity', $activity->uuid, $tenant->id, 'activity');
        }
        if ($branch !== null) {
            $apply('branch', $branch->uuid, $tenant->id, 'branch');
        }
        if ($department !== null) {
            $apply('department', $department->uuid, $tenant->id, 'department');
        }
        if ($terminal !== null) {
            $apply('terminal', $terminal->uuid, $tenant->id, 'terminal');
        }

        return [
            'effective' => $effective,
            'sources' => $sources,
            'precedence' => $precedence,
        ];
    }

    public function approve(ConfigurationChangeLog $change, int $actorId): ConfigurationChangeLog
    {
        if ($change->status !== 'pending') {
            throw ValidationException::withMessages([
                'change' => ['Only pending configuration changes can be approved.'],
            ]);
        }
        if ($change->requested_by === $actorId) {
            throw ValidationException::withMessages([
                'change' => ['The requester cannot approve their own change.'],
            ]);
        }
        if (in_array($change->entity_type, ['feature_flag', 'tenant_feature_flag'], true)) {
            return $this->featureFlags->approve($change, $actorId);
        }
        if ($change->entity_type === 'pack_assignment') {
            return $this->configurationPacks->approve($change, $actorId);
        }
        if ($change->entity_type !== 'configuration') {
            throw ValidationException::withMessages([
                'change' => ['This change type cannot be approved by the configuration workflow.'],
            ]);
        }

        return DB::transaction(function () use ($change, $actorId): ConfigurationChangeLog {
            $current = $this->snapshot($change->scope_key);
            if (! $this->sameSnapshot($current, $change->before ?? [])) {
                throw ValidationException::withMessages([
                    'change' => ['The configuration changed after this request; submit a new request based on the latest version.'],
                ]);
            }

            $tenant = $change->tenant_id === null ? null : Tenant::query()->findOrFail($change->tenant_id);
            $this->assertScope($tenant, $change->scope_type, $change->scope_id);
            $this->validateValues($change->scope_type, $change->after ?? []);
            $version = $this->writeVersion(
                $change->tenant_id,
                $change->scope_type,
                $change->scope_id,
                $change->scope_key,
                $change->after ?? [],
                $change->reason,
                $actorId,
                null,
                $change->rollback_of_version_id,
            );
            $change->update([
                'status' => 'approved',
                'approved_by' => $actorId,
                'reviewed_at' => now(),
                'applied_version_id' => $version->id,
            ]);

            return $change->refresh();
        });
    }

    public function reject(ConfigurationChangeLog $change, int $actorId, string $reason): ConfigurationChangeLog
    {
        if ($change->status !== 'pending') {
            throw ValidationException::withMessages([
                'change' => ['Only pending configuration changes can be rejected.'],
            ]);
        }

        $change->update([
            'status' => 'rejected',
            'approved_by' => $actorId,
            'reviewed_at' => now(),
            'decision_reason' => $reason,
        ]);

        return $change->refresh();
    }

    public function rollback(ConfigurationVersion $version, int $actorId, string $reason): ConfigurationChangeLog
    {
        $tenant = $version->tenant_id === null ? null : Tenant::query()->findOrFail($version->tenant_id);
        $this->assertScope($tenant, $version->scope_type, $version->scope_id);

        return $this->propose(
            $tenant,
            $version->scope_type,
            $version->scope_id,
            $version->snapshot ?? [],
            $reason,
            $actorId,
            true,
            $version,
        );
    }

    public static function scopeKey(string $scopeType, string $scopeId): string
    {
        return $scopeType . ':' . $scopeId;
    }

    /**
     * @return array<string, mixed>
     */
    public function snapshot(string $scopeKey, ?int $tenantId = null): array
    {
        $query = TenantConfiguration::query()->where('scope_key', $scopeKey);
        if ($tenantId !== null) {
            $query->where('tenant_id', $tenantId);
        }

        return $query->orderBy('configuration_key')
            ->get()
            ->mapWithKeys(fn (TenantConfiguration $row): array => [$row->configuration_key => $row->value])
            ->all();
    }

    private function writeVersion(
        ?int $tenantId,
        string $scopeType,
        string $scopeId,
        string $scopeKey,
        array $snapshot,
        string $reason,
        int $actorId,
        ?int $packVersionId,
        ?int $rollbackOfVersionId,
    ): ConfigurationVersion {
        $latest = ConfigurationVersion::query()
            ->where('scope_key', $scopeKey)
            ->lockForUpdate()
            ->orderByDesc('version')
            ->first();

        $version = ConfigurationVersion::query()->create([
            'tenant_id' => $tenantId,
            'scope_type' => $scopeType,
            'scope_id' => $scopeId,
            'scope_key' => $scopeKey,
            'version' => ($latest?->version ?? 0) + 1,
            'snapshot' => $snapshot,
            'source_pack_version_id' => $packVersionId,
            'rollback_of_version_id' => $rollbackOfVersionId,
            'created_by' => $actorId,
            'reason' => $reason,
        ]);

        TenantConfiguration::query()->where('scope_key', $scopeKey)->delete();
        foreach ($snapshot as $key => $value) {
            TenantConfiguration::query()->create([
                'tenant_id' => $tenantId,
                'scope_type' => $scopeType,
                'scope_id' => $scopeId,
                'scope_key' => $scopeKey,
                'configuration_key' => $key,
                'value' => $value,
                'configuration_version_id' => $version->id,
                'updated_by' => $actorId,
            ]);
        }

        return $version;
    }

    private function assertScope(?Tenant $tenant, string $scopeType, string $scopeId): void
    {
        if (! in_array($scopeType, self::SCOPE_TYPES, true)) {
            throw ValidationException::withMessages([
                'scope_type' => ['The configuration scope is not supported.'],
            ]);
        }

        if ($scopeType === 'platform') {
            if ($tenant !== null || $scopeId !== 'platform') {
                throw ValidationException::withMessages([
                    'scope_id' => ['Platform configuration must use the platform scope.'],
                ]);
            }

            return;
        }

        if ($scopeType === 'industry') {
            if ($tenant !== null || ! DB::table('industry_categories')->where('stable_key', $scopeId)->exists()) {
                throw ValidationException::withMessages([
                    'scope_id' => ['Select a valid industry category for industry configuration.'],
                ]);
            }

            return;
        }

        if ($tenant === null) {
            throw ValidationException::withMessages([
                'tenant_id' => ['A tenant is required for this configuration scope.'],
            ]);
        }

        if ($scopeType === 'tenant') {
            if ($tenant->uuid !== $scopeId) {
                throw ValidationException::withMessages([
                    'scope_id' => ['The tenant scope does not match the selected tenant.'],
                ]);
            }

            return;
        }

        $model = match ($scopeType) {
            'activity' => TenantActivity::class,
            'branch' => Branch::class,
            'department' => Department::class,
            'terminal' => PosTerminal::class,
        };

        $exists = $model::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $scopeId)
            ->exists();
        if (! $exists) {
            throw ValidationException::withMessages([
                'scope_id' => ["The {$scopeType} does not belong to the selected tenant."],
            ]);
        }
    }

    private function findScopedModel(string $model, Tenant $tenant, ?string $uuid, string $field): ?object
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        $instance = $model::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $uuid)
            ->first();
        if ($instance === null) {
            throw ValidationException::withMessages([
                $field => ["The selected {$field} does not belong to the tenant."],
            ]);
        }

        return $instance;
    }

    private function validateValue(ConfigurationRule $rule, mixed $value): void
    {
        $validType = match ($rule->value_type) {
            'boolean' => is_bool($value),
            'integer' => is_int($value),
            'number' => is_int($value) || is_float($value),
            'string' => is_string($value),
            'array' => is_array($value) && array_is_list($value),
            'object' => is_array($value) && (! array_is_list($value) || $value === []),
            default => false,
        };
        if (! $validType) {
            throw ValidationException::withMessages([
                'values' => ["The value for {$rule->key} must have type {$rule->value_type}."],
            ]);
        }

        $validation = $rule->validation ?? [];
        if (isset($validation['enum']) && ! in_array($value, $validation['enum'], true)) {
            throw ValidationException::withMessages([
                'values' => ["The value for {$rule->key} is not an allowed option."],
            ]);
        }
        if (is_numeric($value)) {
            if (isset($validation['min']) && $value < $validation['min']) {
                throw ValidationException::withMessages([
                    'values' => ["The value for {$rule->key} is below its minimum."],
                ]);
            }
            if (isset($validation['max']) && $value > $validation['max']) {
                throw ValidationException::withMessages([
                    'values' => ["The value for {$rule->key} exceeds its maximum."],
                ]);
            }
        }
    }

    /**
     * @param array<string, mixed> $values
     * @param array<string, ConfigurationRule> $rules
     */
    private function validateRuleDependencies(array $values, array $rules): void
    {
        if ($values === []) {
            return;
        }

        $ids = array_map(fn (ConfigurationRule $rule): int => $rule->id, $rules);
        $dependencies = DB::table('configuration_rule_dependencies')
            ->whereIn('configuration_rule_id', $ids)
            ->get(['configuration_rule_id', 'depends_on_configuration_rule_id', 'relationship']);
        $rulesById = [];
        foreach ($rules as $rule) {
            $rulesById[$rule->id] = $rule;
        }
        $relatedRules = ConfigurationRule::query()
            ->whereIn('id', $dependencies->pluck('depends_on_configuration_rule_id')->unique())
            ->get()
            ->keyBy('id');

        foreach ($dependencies as $dependency) {
            $rule = $rulesById[$dependency->configuration_rule_id] ?? null;
            $related = $relatedRules->get($dependency->depends_on_configuration_rule_id);
            if ($rule === null || $related === null) {
                continue;
            }

            $hasRelatedValue = array_key_exists($related->key, $values) && $values[$related->key] !== null && $values[$related->key] !== false;
            $hasCurrentValue = array_key_exists($rule->key, $values) && $values[$rule->key] !== null && $values[$rule->key] !== false;
            if ($dependency->relationship === 'requires' && $hasCurrentValue && ! $hasRelatedValue) {
                throw ValidationException::withMessages([
                    'values' => ["{$rule->key} requires {$related->key}."],
                ]);
            }
            if ($dependency->relationship === 'conflicts' && $hasCurrentValue && $hasRelatedValue) {
                throw ValidationException::withMessages([
                    'values' => ["{$rule->key} conflicts with {$related->key}."],
                ]);
            }
        }
    }

    /**
     * @param array<int, string> $levels
     */
    private function highestRisk(array $levels): string
    {
        $rank = ['low' => 0, 'medium' => 1, 'high' => 2, 'critical' => 3];
        $highest = 'low';
        foreach ($levels as $level) {
            if (($rank[$level] ?? 2) > $rank[$highest]) {
                $highest = $level;
            }
        }

        return $highest;
    }

    private function sameSnapshot(array $left, array $right): bool
    {
        ksort($left);
        ksort($right);

        return $left === $right;
    }

    /**
     * @return array<int, string>
     */
    private function changedKeys(array $before, array $after): array
    {
        $keys = array_unique(array_merge(array_keys($before), array_keys($after)));

        return array_values(array_filter(
            $keys,
            fn (string $key): bool => ! array_key_exists($key, $before)
                || ! array_key_exists($key, $after)
                || $before[$key] !== $after[$key],
        ));
    }
}
