<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\StocktakeJob;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Count\AdaptiveCountProfileService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class AdaptiveStocktakeProfileController extends Controller
{
    use ChecksTenantAccess;

    public function profiles(AdaptiveCountProfileService $profiles): JsonResponse
    {
        return ApiResponse::success($profiles->listProfiles());
    }

    public function assigned(
        Request $request,
        Tenant $tenant,
        StocktakeJob $job,
        AdaptiveCountProfileService $profiles,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'stocktake.request.create');
        abort_unless($job->tenant_id === $tenant->id, 404);
        $assignment = $profiles->forJob($job);

        return ApiResponse::success($assignment ? [
            'id' => $assignment->profile?->uuid,
            'key' => $assignment->snapshot['profile_key'] ?? $assignment->profile?->key,
            'name' => $assignment->snapshot['profile_name'] ?? $assignment->profile?->name,
            'version' => $assignment->snapshot['profile_version'] ?? null,
            'configuration' => $assignment->snapshot['configuration'] ?? [],
            'cutoff_at' => $assignment->cutoff_at?->toIso8601String(),
        ] : null);
    }

    public function assign(
        Request $request,
        Tenant $tenant,
        StocktakeJob $job,
        AdaptiveCountProfileService $profiles,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'stocktake.request.submit');
        abort_unless($job->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'profile_key' => ['required', 'string', 'max:100'],
            'cutoff_at' => ['nullable', 'date'],
        ]);
        $assignment = $profiles->assign(
            $job,
            $data['profile_key'],
            $request->user(),
            $data['cutoff_at'] ?? null,
        );
        $audit->log(
            'stocktake.count.profile.assigned',
            $assignment,
            null,
            null,
            $assignment->snapshot,
            $tenant->id,
        );

        return ApiResponse::success([
            'id' => $assignment->profile?->uuid,
            'key' => $assignment->snapshot['profile_key'],
            'name' => $assignment->snapshot['profile_name'],
            'version' => $assignment->snapshot['profile_version'],
            'configuration' => $assignment->snapshot['configuration'],
            'cutoff_at' => $assignment->cutoff_at?->toIso8601String(),
        ]);
    }
}
