<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\FeatureFlag;
use App\Models\ConfigurationChangeLog;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Configuration\ConfigurationRiskPolicy;
use App\Services\Configuration\FeatureFlagService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PlatformFeatureFlagController extends Controller
{
    public function index(): JsonResponse
    {
        $flags = FeatureFlag::query()
            ->withCount('tenantOverrides')
            ->orderBy('key')
            ->get()
            ->map(fn (FeatureFlag $flag): array => $this->payload($flag));

        return ApiResponse::success($flags);
    }

    public function store(
        Request $request,
        AuditLogger $audit,
        ConfigurationRiskPolicy $riskPolicy,
    ): JsonResponse
    {
        $data = $request->validate([
            'key' => ['required', 'string', 'max:120', 'regex:/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/', Rule::unique('feature_flags', 'key')],
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:2000'],
            'risk_level' => ['required', Rule::in(['low', 'medium', 'high', 'critical'])],
        ]);
        if ($riskPolicy->isSensitive($data['key']) && $data['risk_level'] === 'low') {
            throw \Illuminate\Validation\ValidationException::withMessages([
                'risk_level' => ['Sensitive feature flags must be classified as high risk or critical.'],
            ]);
        }
        $flag = FeatureFlag::query()->create([
            ...$data,
            'enabled' => false,
            'rollout_percent' => 0,
            'is_active' => true,
            'created_by' => $request->user()->id,
        ]);
        $audit->log('feature_flag.created', $flag, null, null, $this->payload($flag), null, $request->user()->id, false);

        return ApiResponse::success($this->payload($flag), 201);
    }

    public function update(Request $request, FeatureFlag $flag, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'is_active' => ['sometimes', 'boolean'],
        ]);
        $before = $this->payload($flag);
        $flag->update($data);
        $flag->refresh();
        $after = $this->payload($flag);
        $audit->log('feature_flag.updated', $flag, null, $before, $after, null, $request->user()->id, false);

        return ApiResponse::success($after);
    }

    public function setGlobalState(
        Request $request,
        FeatureFlag $flag,
        FeatureFlagService $featureFlags,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'enabled' => ['sometimes', 'boolean'],
            'rollout_percent' => ['sometimes', 'integer', 'min:0', 'max:100'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $state = collect($data)->only(['enabled', 'rollout_percent'])->all();
        abort_if($state === [], 422, 'At least one feature-flag state value is required.');

        $change = $featureFlags->proposeGlobalChange($flag, $state, $data['reason'], $request->user()->id);
        $audit->log(
            'feature_flag.state.requested',
            $change,
            $change->reason,
            $change->before,
            $change->after,
            null,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($change), $change->status === 'pending' ? 202 : 200);
    }

    public function setTenantOverride(
        Request $request,
        FeatureFlag $flag,
        Tenant $tenant,
        FeatureFlagService $featureFlags,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $change = $featureFlags->proposeTenantOverride(
            $tenant,
            $flag,
            $data['enabled'],
            $data['reason'],
            $request->user()->id,
        );
        $audit->log(
            'feature_flag.tenant_override.requested',
            $change,
            $change->reason,
            $change->before,
            $change->after,
            $tenant->id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->changePayload($change), $change->status === 'pending' ? 202 : 200);
    }

    public function evaluate(
        Request $request,
        FeatureFlag $flag,
        FeatureFlagService $featureFlags,
    ): JsonResponse {
        $data = $request->validate([
            'tenant_id' => ['sometimes', 'nullable', 'string', 'exists:tenants,uuid'],
        ]);
        $tenant = isset($data['tenant_id'])
            ? Tenant::query()->where('uuid', $data['tenant_id'])->firstOrFail()
            : null;

        return ApiResponse::success([
            'key' => $flag->key,
            'enabled' => $featureFlags->isEnabled($flag->key, $tenant),
            'tenant_id' => $tenant?->uuid,
        ]);
    }

    private function payload(FeatureFlag $flag): array
    {
        return [
            'id' => $flag->uuid,
            'key' => $flag->key,
            'name' => $flag->name,
            'description' => $flag->description,
            'enabled' => $flag->enabled,
            'rollout_percent' => $flag->rollout_percent,
            'risk_level' => $flag->risk_level,
            'is_active' => $flag->is_active,
            'tenant_override_count' => $flag->tenant_overrides_count ?? null,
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
}
