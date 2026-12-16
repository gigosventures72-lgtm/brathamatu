<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\BusinessCapability;
use App\Models\CapabilityEntitlement;
use App\Models\ConfigurationChangeLog;
use App\Models\ConfigurationPack;
use App\Models\ConfigurationPackVersion;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Services\Audit\AuditLogger;
use App\Services\Capabilities\CapabilityRegistryService;
use App\Services\Configuration\ConfigurationPackService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

final class PlatformCapabilityController extends Controller
{
    public function capabilities(): JsonResponse
    {
        $capabilities = BusinessCapability::query()
            ->with('entitlement')
            ->orderBy('name')
            ->get()
            ->map(fn (BusinessCapability $capability): array => $this->capabilityPayload($capability));

        return ApiResponse::success($capabilities);
    }

    public function storeCapability(
        Request $request,
        CapabilityRegistryService $registry,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $this->validatedCapability($request);
        $capability = DB::transaction(function () use ($data, $registry): BusinessCapability {
            $capability = BusinessCapability::query()->create([
                'slug' => $data['slug'],
                'name' => $data['name'],
                'description' => $data['description'] ?? null,
                'status' => $data['status'] ?? 'active',
                'risk_level' => $data['risk_level'] ?? 'low',
                'metadata' => $data['metadata'] ?? null,
            ]);
            CapabilityEntitlement::query()->create([
                'business_capability_id' => $capability->id,
                'key' => $capability->slug,
                'value_type' => 'boolean',
                'description' => $capability->description,
            ]);

            if (array_key_exists('relations', $data)) {
                $registry->syncRelations($capability, $data['relations'] ?? []);
            }

            return $capability->load('entitlement');
        });

        $audit->log('capability.created', $capability, null, null, $this->capabilityPayload($capability), null, $request->user()->id, false);

        return ApiResponse::success($this->capabilityPayload($capability), 201);
    }

    public function updateCapability(
        Request $request,
        BusinessCapability $capability,
        CapabilityRegistryService $registry,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $this->validatedCapability($request, $capability);
        $before = $this->capabilityPayload($capability->load('entitlement'));

        DB::transaction(function () use ($capability, $data, $registry): void {
            $capability->update(collect($data)->except('relations')->all());
            if (array_key_exists('relations', $data)) {
                $registry->syncRelations($capability, $data['relations'] ?? []);
            }
        });
        $capability->refresh()->load('entitlement');
        $after = $this->capabilityPayload($capability);
        $audit->log('capability.updated', $capability, null, $before, $after, null, $request->user()->id, false);

        return ApiResponse::success($after);
    }

    public function packs(): JsonResponse
    {
        $packs = ConfigurationPack::query()
            ->with(['versions.capabilities', 'versions'])
            ->orderBy('name')
            ->get()
            ->map(fn (ConfigurationPack $pack): array => [
                'id' => $pack->uuid,
                'slug' => $pack->slug,
                'name' => $pack->name,
                'description' => $pack->description,
                'industry_category_key' => $pack->industry_category_key,
                'status' => $pack->status,
                'versions' => $pack->versions
                    ->sortByDesc('version')
                    ->values()
                    ->map(fn (ConfigurationPackVersion $version): array => $this->versionPayload($version)),
            ]);

        return ApiResponse::success($packs);
    }

    public function storePack(Request $request, AuditLogger $audit): JsonResponse
    {
        $data = $request->validate([
            'slug' => ['required', 'string', 'max:100', 'regex:/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/', Rule::unique('configuration_packs', 'slug')],
            'name' => ['required', 'string', 'max:160'],
            'description' => ['nullable', 'string', 'max:2000'],
            'industry_category_key' => ['nullable', 'string', 'max:100', 'exists:industry_categories,stable_key'],
        ]);
        $pack = ConfigurationPack::query()->create([
            ...$data,
            'status' => 'active',
            'created_by' => $request->user()->id,
        ]);
        $payload = [
            'id' => $pack->uuid,
            'slug' => $pack->slug,
            'name' => $pack->name,
            'description' => $pack->description,
            'industry_category_key' => $pack->industry_category_key,
            'status' => $pack->status,
            'versions' => [],
        ];
        $audit->log('configuration.pack.created', $pack, null, null, $payload, null, $request->user()->id, false);

        return ApiResponse::success($payload, 201);
    }

    public function storePackVersion(
        Request $request,
        ConfigurationPack $pack,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'configuration' => ['sometimes', 'array'],
            'changelog' => ['nullable', 'string', 'max:2000'],
            'capabilities' => ['required', 'array', 'min:1'],
            'capabilities.*.slug' => ['required', 'string', 'distinct', 'exists:business_capabilities,slug'],
            'capabilities.*.is_required' => ['required', 'boolean'],
        ]);
        $version = DB::transaction(function () use ($pack, $data): ConfigurationPackVersion {
            if ($pack->status !== 'active') {
                throw ValidationException::withMessages([
                    'pack' => ['Versions cannot be added to an inactive configuration pack.'],
                ]);
            }
            $version = $pack->versions()->create([
                'version' => (int) $pack->versions()->max('version') + 1,
                'status' => 'draft',
                'configuration' => $data['configuration'] ?? [],
                'changelog' => $data['changelog'] ?? null,
            ]);
            $capabilities = BusinessCapability::query()
                ->whereIn('slug', collect($data['capabilities'])->pluck('slug'))
                ->get()
                ->keyBy('slug');
            $sync = [];
            foreach ($data['capabilities'] as $entry) {
                $capability = $capabilities->get($entry['slug']);
                if ($capability === null) {
                    throw ValidationException::withMessages([
                        'capabilities' => ["The capability {$entry['slug']} is not registered."],
                    ]);
                }
                $sync[$capability->id] = ['is_required' => $entry['is_required']];
            }
            $version->capabilities()->sync($sync);

            return $version->load(['pack', 'capabilities']);
        });
        $audit->log(
            'configuration.pack.version.created',
            $version,
            $version->changelog,
            null,
            $this->versionPayload($version),
            null,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->versionPayload($version), 201);
    }

    public function publishPackVersion(
        ConfigurationPack $pack,
        ConfigurationPackVersion $version,
        CapabilityRegistryService $registry,
        AuditLogger $audit,
    ): JsonResponse {
        abort_unless($version->configuration_pack_id === $pack->id, 404);
        if ($version->status !== 'draft') {
            throw ValidationException::withMessages([
                'version' => ['Only draft configuration-pack versions can be published.'],
            ]);
        }

        $registry->assertPackCompatible($version);
        $before = ['status' => $version->status];
        $version->update([
            'status' => 'published',
            'published_by' => request()->user()->id,
            'published_at' => now(),
        ]);
        $audit->log(
            'configuration.pack.version.published',
            $version,
            $version->changelog,
            $before,
            ['status' => $version->status, 'version' => $version->version],
            null,
            request()->user()->id,
            false,
        );

        return ApiResponse::success($this->versionPayload($version->refresh()->load(['pack', 'capabilities'])));
    }

    public function assignPack(
        Request $request,
        Tenant $tenant,
        TenantActivity $activity,
        ConfigurationPackVersion $version,
        ConfigurationPackService $packs,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'priority' => ['sometimes', 'integer', 'min:0', 'max:65535'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        abort_unless($activity->tenant_id === $tenant->id, 404);
        $change = $packs->proposeAssignment(
            $tenant,
            $activity,
            $version,
            $data['priority'] ?? 100,
            $data['reason'],
            $request->user()->id,
        );
        $audit->log(
            'configuration.pack.assignment.requested',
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

    public function activities(Tenant $tenant): JsonResponse
    {
        $activities = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->with('category')
            ->orderByDesc('is_primary')
            ->orderBy('name')
            ->get()
            ->map(fn (TenantActivity $activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'status' => $activity->status,
                'is_primary' => $activity->is_primary,
                'category_slug' => $activity->category?->slug,
                'category_key' => $activity->category?->stable_key,
            ]);

        return ApiResponse::success($activities);
    }

    private function validatedCapability(Request $request, ?BusinessCapability $capability = null): array
    {
        $slugRule = Rule::unique('business_capabilities', 'slug');
        if ($capability !== null) {
            $slugRule->ignore($capability->id);
        }

        return $request->validate([
            'slug' => $capability
                ? ['prohibited']
                : ['required', 'string', 'max:100', 'regex:/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/', $slugRule],
            'name' => [$capability ? 'sometimes' : 'required', 'string', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'status' => ['sometimes', Rule::in(['active', 'inactive'])],
            'risk_level' => ['sometimes', Rule::in(['low', 'medium', 'high', 'critical'])],
            'metadata' => ['sometimes', 'nullable', 'array'],
            'relations' => ['sometimes', 'array'],
            'relations.*.slug' => ['required', 'string', 'distinct', 'exists:business_capabilities,slug'],
            'relations.*.relationship' => ['required', Rule::in(['requires', 'conflicts', 'includes'])],
        ]);
    }

    private function capabilityPayload(BusinessCapability $capability): array
    {
        $relations = DB::table('capability_relations')
            ->join('business_capabilities as related', 'related.id', '=', 'capability_relations.related_capability_id')
            ->where('capability_relations.capability_id', $capability->id)
            ->orderBy('related.slug')
            ->get(['related.slug', 'capability_relations.relationship'])
            ->map(fn ($relation): array => [
                'slug' => $relation->slug,
                'relationship' => $relation->relationship,
            ]);

        return [
            'id' => $capability->uuid,
            'slug' => $capability->slug,
            'name' => $capability->name,
            'description' => $capability->description,
            'status' => $capability->status,
            'risk_level' => $capability->risk_level,
            'metadata' => $capability->metadata,
            'entitlement_key' => $capability->entitlement?->key,
            'relations' => $relations,
        ];
    }

    private function versionPayload(ConfigurationPackVersion $version): array
    {
        return [
            'id' => $version->uuid,
            'version' => $version->version,
            'status' => $version->status,
            'configuration' => $version->configuration ?? [],
            'changelog' => $version->changelog,
            'published_at' => $version->published_at?->toIso8601String(),
            'capabilities' => $version->capabilities
                ->map(fn (BusinessCapability $capability): array => [
                    'slug' => $capability->slug,
                    'name' => $capability->name,
                    'is_required' => (bool) $capability->pivot->is_required,
                ])
                ->values(),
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
