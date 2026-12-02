<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\BusinessCapability;
use App\Models\Tenant;
use App\Models\TenantEntitlement;
use App\Services\Audit\AuditLogger;
use App\Services\Capabilities\EntitlementService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class PlatformEntitlementController extends Controller
{
    public function index(Tenant $tenant): JsonResponse
    {
        $entitlements = TenantEntitlement::query()
            ->where('tenant_id', $tenant->id)
            ->with('entitlement.capability')
            ->orderBy('id')
            ->get()
            ->map(fn (TenantEntitlement $entitlement): array => $this->payload($entitlement));

        return ApiResponse::success([
            'tenant' => ['id' => $tenant->uuid, 'name' => $tenant->name],
            'entitlements' => $entitlements,
        ]);
    }

    public function set(
        Request $request,
        Tenant $tenant,
        BusinessCapability $capability,
        EntitlementService $entitlements,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'status' => ['required', Rule::in(['active', 'suspended'])],
            'value' => ['sometimes', 'boolean'],
            'limits' => ['sometimes', 'nullable', 'array'],
            'starts_at' => ['sometimes', 'nullable', 'date'],
            'ends_at' => ['sometimes', 'nullable', 'date', 'after:starts_at'],
            'reason' => ['required', 'string', 'min:3', 'max:2000'],
        ]);

        $entitlement = $capability->entitlement;
        abort_if($entitlement === null, 404);
        if ($data['status'] === 'active') {
            $entitlements->assertGrantable($tenant, $capability);
        }

        $row = DB::transaction(function () use ($tenant, $entitlement, $data, $request): TenantEntitlement {
            return TenantEntitlement::query()->updateOrCreate(
                [
                    'tenant_id' => $tenant->id,
                    'capability_entitlement_id' => $entitlement->id,
                ],
                [
                    'status' => $data['status'],
                    'value' => $data['value'] ?? true,
                    'limits' => $data['limits'] ?? null,
                    'starts_at' => $data['starts_at'] ?? null,
                    'ends_at' => $data['ends_at'] ?? null,
                    'reason' => $data['reason'],
                    'granted_by' => $request->user()->id,
                ],
            );
        });
        $row->load('entitlement.capability');
        $audit->log(
            'tenant.entitlement.' . $row->status,
            $row,
            $row->reason,
            null,
            $this->payload($row),
            $tenant->id,
            $request->user()->id,
            false,
        );

        return ApiResponse::success($this->payload($row));
    }

    private function payload(TenantEntitlement $entitlement): array
    {
        $capability = $entitlement->entitlement?->capability;

        return [
            'id' => $entitlement->uuid,
            'capability' => [
                'id' => $capability?->uuid,
                'slug' => $capability?->slug,
                'name' => $capability?->name,
            ],
            'key' => $entitlement->entitlement?->key,
            'status' => $entitlement->status,
            'value' => $entitlement->value,
            'limits' => $entitlement->limits,
            'starts_at' => $entitlement->starts_at?->toIso8601String(),
            'ends_at' => $entitlement->ends_at?->toIso8601String(),
            'reason' => $entitlement->reason,
        ];
    }
}
