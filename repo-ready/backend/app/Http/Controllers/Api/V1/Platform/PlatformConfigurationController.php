<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\ConfigurationChangeLog;
use App\Models\ConfigurationRule;
use App\Models\ConfigurationVersion;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Configuration\ConfigurationService;
use App\Services\Configuration\ConfigurationRiskPolicy;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class PlatformConfigurationController extends Controller
{
    public function rules(): JsonResponse
    {
        $rules = ConfigurationRule::query()->orderBy('key')->get();

        return ApiResponse::success($rules->map(fn (ConfigurationRule $rule): array => $this->rulePayload($rule)));
    }

    public function storeRule(
        Request $request,
        AuditLogger $audit,
        ConfigurationRiskPolicy $riskPolicy,
    ): JsonResponse
    {
        $data = $this->validatedRule($request);
        $riskLevel = $data['risk_level'] ?? 'low';
        if (($riskLevel !== 'low' || $riskPolicy->isSensitive($data['key'])) && ($data['auto_apply'] ?? false)) {
            throw ValidationException::withMessages([
                'auto_apply' => ['Sensitive or non-low-risk configuration rules cannot be auto-applied.'],
            ]);
        }
        if ($riskPolicy->isSensitive($data['key']) && $riskLevel === 'low') {
            throw ValidationException::withMessages([
                'risk_level' => ['Sensitive configuration keys must be classified as high risk or critical.'],
            ]);
        }

        $rule = DB::transaction(function () use ($data): ConfigurationRule {
            $dependencies = $data['dependencies'] ?? [];
            unset($data['dependencies']);
            $rule = ConfigurationRule::query()->create([
                ...$data,
                'is_system' => false,
                'is_active' => true,
            ]);

            foreach ($dependencies as $dependency) {
                $related = ConfigurationRule::query()->where('key', $dependency['key'])->first();
                if ($related === null) {
                    throw ValidationException::withMessages([
                        'dependencies' => ["The configuration key {$dependency['key']} is not registered."],
                    ]);
                }
                if ($related->id === $rule->id) {
                    throw ValidationException::withMessages([
                        'dependencies' => ['A configuration rule cannot depend on itself.'],
                    ]);
                }
                DB::table('configuration_rule_dependencies')->insert([
                    'configuration_rule_id' => $rule->id,
                    'depends_on_configuration_rule_id' => $related->id,
                    'relationship' => $dependency['relationship'],
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
            if ($this->hasRequiredDependencyCycle()) {
                throw ValidationException::withMessages([
                    'dependencies' => ['Required configuration-rule dependencies cannot contain a cycle.'],
                ]);
            }

            return $rule;
        });
        $audit->log('configuration.rule.created', $rule, null, null, $this->rulePayload($rule));

        return ApiResponse::success($this->rulePayload($rule), 201);
    }

    public function effective(
        Request $request,
        Tenant $tenant,
        ConfigurationService $configuration,
    ): JsonResponse {
        $context = $request->validate([
            'activity' => ['sometimes', 'nullable', 'string', 'max:26'],
            'branch' => ['sometimes', 'nullable', 'string', 'max:26'],
            'department' => ['sometimes', 'nullable', 'string', 'max:26'],
            'terminal' => ['sometimes', 'nullable', 'string', 'max:26'],
        ]);

        return ApiResponse::success([
            'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
            ...$configuration->resolve($tenant, $context),
        ]);
    }

    public function propose(
        Request $request,
        ConfigurationService $configuration,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'tenant_id' => ['sometimes', 'nullable', 'string', 'exists:tenants,uuid'],
            'scope_type' => ['required', Rule::in(['platform', 'industry', 'tenant', 'activity', 'branch', 'department', 'terminal'])],
            'scope_id' => ['required', 'string', 'max:120'],
            'values' => ['required', 'array', 'min:1'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $tenant = isset($data['tenant_id'])
            ? Tenant::query()->where('uuid', $data['tenant_id'])->firstOrFail()
            : null;
        $change = $configuration->propose(
            $tenant,
            $data['scope_type'],
            $data['scope_id'],
            $data['values'],
            $data['reason'],
            $request->user()->id,
        );
        $audit->log(
            'configuration.change.requested',
            $change,
            $change->reason,
            $change->before,
            $change->after,
            $tenant?->id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($change), $change->status === 'pending' ? 202 : 200);
    }

    public function changes(Request $request): JsonResponse
    {
        $data = $request->validate([
            'status' => ['sometimes', Rule::in(['pending', 'applied', 'approved', 'rejected'])],
            'tenant_id' => ['sometimes', 'nullable', 'string', 'exists:tenants,uuid'],
            'limit' => ['sometimes', 'integer', 'min:1', 'max:200'],
        ]);
        $query = ConfigurationChangeLog::query()->latest('created_at');
        if (isset($data['status'])) {
            $query->where('status', $data['status']);
        }
        if (array_key_exists('tenant_id', $data) && $data['tenant_id'] !== null) {
            $tenantId = Tenant::query()->where('uuid', $data['tenant_id'])->value('id');
            $query->where('tenant_id', $tenantId);
        }

        return ApiResponse::success(
            $query->limit($data['limit'] ?? 100)->get()->map(fn (ConfigurationChangeLog $change): array => $this->changePayload($change)),
        );
    }

    public function approve(
        ConfigurationChangeLog $change,
        ConfigurationService $configuration,
        AuditLogger $audit,
        Request $request,
    ): JsonResponse {
        $result = $configuration->approve($change, $request->user()->id);
        $audit->log(
            'configuration.change.approved',
            $result,
            $result->reason,
            $result->before,
            $result->after,
            $result->tenant_id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($result));
    }

    public function reject(
        Request $request,
        ConfigurationChangeLog $change,
        ConfigurationService $configuration,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $result = $configuration->reject($change, $request->user()->id, $data['reason']);
        $audit->log(
            'configuration.change.rejected',
            $result,
            $data['reason'],
            $result->before,
            $result->after,
            $result->tenant_id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($result));
    }

    public function versions(Request $request): JsonResponse
    {
        $data = $request->validate([
            'tenant_id' => ['sometimes', 'nullable', 'string', 'exists:tenants,uuid'],
            'scope_type' => ['sometimes', Rule::in(['platform', 'industry', 'tenant', 'activity', 'branch', 'department', 'terminal'])],
            'scope_id' => ['sometimes', 'string', 'max:120'],
            'limit' => ['sometimes', 'integer', 'min:1', 'max:200'],
        ]);
        $query = ConfigurationVersion::query()->latest('created_at');
        if (isset($data['tenant_id']) && $data['tenant_id'] !== null) {
            $query->where('tenant_id', Tenant::query()->where('uuid', $data['tenant_id'])->value('id'));
        }
        if (isset($data['scope_type'])) {
            $query->where('scope_type', $data['scope_type']);
        }
        if (isset($data['scope_id'])) {
            $query->where('scope_id', $data['scope_id']);
        }

        return ApiResponse::success(
            $query->limit($data['limit'] ?? 100)->get()->map(fn (ConfigurationVersion $version): array => $this->versionPayload($version)),
        );
    }

    public function rollback(
        Request $request,
        ConfigurationVersion $version,
        ConfigurationService $configuration,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $change = $configuration->rollback($version, $request->user()->id, $data['reason']);
        $audit->log(
            'configuration.version.rollback.requested',
            $change,
            $data['reason'],
            $change->before,
            $change->after,
            $change->tenant_id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($change), $change->status === 'pending' ? 202 : 200);
    }

    private function validatedRule(Request $request): array
    {
        return $request->validate([
            'key' => ['required', 'string', 'max:160', 'regex:/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/', Rule::unique('configuration_rules', 'key')],
            'name' => ['required', 'string', 'max:160'],
            'value_type' => ['required', Rule::in(['boolean', 'integer', 'number', 'string', 'array', 'object'])],
            'allowed_scopes' => ['required', 'array', 'min:1'],
            'allowed_scopes.*' => ['required', 'distinct', Rule::in(['platform', 'industry', 'tenant', 'activity', 'branch', 'department', 'terminal'])],
            'risk_level' => ['sometimes', Rule::in(['low', 'medium', 'high', 'critical'])],
            'auto_apply' => ['sometimes', 'boolean'],
            'validation' => ['sometimes', 'nullable', 'array'],
            'dependencies' => ['sometimes', 'array'],
            'dependencies.*.key' => ['required', 'string', 'distinct'],
            'dependencies.*.relationship' => ['required', Rule::in(['requires', 'conflicts'])],
        ]);
    }

    private function rulePayload(ConfigurationRule $rule): array
    {
        $dependencies = DB::table('configuration_rule_dependencies')
            ->join('configuration_rules as related', 'related.id', '=', 'configuration_rule_dependencies.depends_on_configuration_rule_id')
            ->where('configuration_rule_dependencies.configuration_rule_id', $rule->id)
            ->orderBy('related.key')
            ->get(['related.key', 'configuration_rule_dependencies.relationship'])
            ->map(fn ($dependency): array => [
                'key' => $dependency->key,
                'relationship' => $dependency->relationship,
            ]);

        return [
            'id' => $rule->uuid,
            'key' => $rule->key,
            'name' => $rule->name,
            'value_type' => $rule->value_type,
            'allowed_scopes' => $rule->allowed_scopes,
            'risk_level' => $rule->risk_level,
            'auto_apply' => $rule->auto_apply,
            'validation' => $rule->validation,
            'is_system' => $rule->is_system,
            'is_active' => $rule->is_active,
            'dependencies' => $dependencies,
        ];
    }

    private function changePayload(ConfigurationChangeLog $change): array
    {
        return [
            'id' => $change->uuid,
            'tenant_id' => $change->tenant_id === null ? null : Tenant::query()->find($change->tenant_id)?->uuid,
            'entity_type' => $change->entity_type,
            'scope_type' => $change->scope_type,
            'scope_id' => $change->scope_id,
            'status' => $change->status,
            'risk_level' => $change->risk_level,
            'before' => $change->before,
            'after' => $change->after,
            'reason' => $change->reason,
            'requested_by' => $change->requested_by,
            'approved_by' => $change->approved_by,
            'reviewed_at' => $change->reviewed_at?->toIso8601String(),
            'decision_reason' => $change->decision_reason,
            'created_at' => $change->created_at?->toIso8601String(),
            'applied_version_id' => $change->appliedVersion?->uuid,
        ];
    }

    private function versionPayload(ConfigurationVersion $version): array
    {
        return [
            'id' => $version->uuid,
            'tenant_id' => $version->tenant_id === null ? null : Tenant::query()->find($version->tenant_id)?->uuid,
            'scope_type' => $version->scope_type,
            'scope_id' => $version->scope_id,
            'version' => $version->version,
            'snapshot' => $version->snapshot,
            'reason' => $version->reason,
            'rollback_of_version_id' => $version->rollbackOf?->uuid,
            'created_at' => $version->created_at?->toIso8601String(),
        ];
    }

    private function hasRequiredDependencyCycle(): bool
    {
        $graph = DB::table('configuration_rule_dependencies')
            ->where('relationship', 'requires')
            ->get(['configuration_rule_id', 'depends_on_configuration_rule_id'])
            ->groupBy('configuration_rule_id')
            ->map(fn ($items) => $items->pluck('depends_on_configuration_rule_id')->all())
            ->all();
        $visiting = [];
        $visited = [];

        $visit = function (int $node) use (&$visit, &$visiting, &$visited, $graph): bool {
            if (isset($visiting[$node])) {
                return true;
            }
            if (isset($visited[$node])) {
                return false;
            }

            $visiting[$node] = true;
            foreach ($graph[$node] ?? [] as $dependency) {
                if ($visit((int) $dependency)) {
                    return true;
                }
            }
            unset($visiting[$node]);
            $visited[$node] = true;

            return false;
        };

        foreach (array_keys($graph) as $node) {
            if ($visit((int) $node)) {
                return true;
            }
        }

        return false;
    }
}
