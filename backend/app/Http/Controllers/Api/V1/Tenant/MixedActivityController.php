<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantActivityConflict;
use App\Services\Operations\MixedActivityService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class MixedActivityController extends Controller
{
    use ChecksTenantAccess;

    public function summary(
        Request $request,
        Tenant $tenant,
        MixedActivityService $mixed,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.view');

        return ApiResponse::success($mixed->summary($tenant));
    }

    public function assignTerminal(
        Request $request,
        Tenant $tenant,
        TenantActivity $activity,
        string $terminal,
        MixedActivityService $mixed,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        abort_unless($activity->tenant_id === $tenant->id, 404);
        $terminalModel = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $terminal)
            ->first();
        abort_if($terminalModel === null, 404);
        $terminal = $terminalModel;

        $assignment = $mixed->assignTerminal($tenant, $activity, $terminal, $request->user());

        return ApiResponse::success([
            'activity_id' => $activity->uuid,
            'terminal_id' => $terminal->uuid,
            'status' => $assignment->status,
        ]);
    }

    public function unassignTerminal(
        Request $request,
        Tenant $tenant,
        TenantActivity $activity,
        string $terminal,
        MixedActivityService $mixed,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        abort_unless($activity->tenant_id === $tenant->id, 404);
        $terminalModel = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $terminal)
            ->first();
        abort_if($terminalModel === null, 404);

        $mixed->unassignTerminal($tenant, $activity, $terminalModel);

        return ApiResponse::success([
            'activity_id' => $activity->uuid,
            'terminal_id' => $terminalModel->uuid,
            'status' => 'revoked',
        ]);
    }

    public function cataloguePolicy(
        Request $request,
        Tenant $tenant,
        TenantActivity $activity,
        MixedActivityService $mixed,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        abort_unless($activity->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'catalogue_scope' => ['required', 'string', 'in:shared,separated'],
            'configuration' => ['sometimes', 'nullable', 'array'],
        ]);

        $policy = $mixed->setCataloguePolicy(
            $tenant,
            $activity,
            $data['catalogue_scope'],
            $data['configuration'] ?? [],
            $request->user(),
        );

        return ApiResponse::success([
            'activity_id' => $activity->uuid,
            'catalogue_scope' => $policy->catalogue_scope,
            'configuration' => $policy->configuration,
        ]);
    }

    public function resolveConflict(
        Request $request,
        Tenant $tenant,
        TenantActivityConflict $conflict,
        MixedActivityService $mixed,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'resolution' => ['required', 'string', 'min:3', 'max:2000'],
        ]);
        $resolved = $mixed->resolveConflict($tenant, $conflict, $request->user(), $data['resolution']);

        return ApiResponse::success([
            'id' => $resolved->uuid,
            'status' => $resolved->status,
            'resolution' => $resolved->resolution,
        ]);
    }
}
