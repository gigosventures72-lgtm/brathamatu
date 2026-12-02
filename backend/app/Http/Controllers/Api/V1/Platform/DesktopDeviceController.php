<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\DesktopDevice;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class DesktopDeviceController extends Controller
{
    public function __construct(private readonly AuditLogger $audit) {}

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'tenant' => ['nullable', 'string', 'size:26'],
        ]);

        $query = DesktopDevice::query()->with([
            'tenant:id,uuid,name',
            'user:id,uuid,name,email',
        ]);

        if (! empty($filters['tenant'])) {
            $tenant = Tenant::query()->where('uuid', $filters['tenant'])->first();
            if (! $tenant) {
                throw ValidationException::withMessages([
                    'tenant' => ['The selected tenant does not exist.'],
                ]);
            }
            $query->where('tenant_id', $tenant->id);
        }

        $summaryQuery = clone $query;
        $summary = [
            'total_devices' => (clone $summaryQuery)->count(),
            'active_devices' => (clone $summaryQuery)->whereNull('revoked_at')->count(),
            'revoked_devices' => (clone $summaryQuery)->whereNotNull('revoked_at')->count(),
            'update_failures' => (int) (clone $summaryQuery)->sum('update_failure_count'),
            'by_platform' => (clone $summaryQuery)
                ->selectRaw('platform, COUNT(*) as total')
                ->groupBy('platform')
                ->orderBy('platform')
                ->get()
                ->map(fn ($row) => ['platform' => $row->platform, 'total' => (int) $row->total])
                ->all(),
            'by_version' => (clone $summaryQuery)
                ->selectRaw('app_version, COUNT(*) as total')
                ->groupBy('app_version')
                ->orderBy('app_version')
                ->get()
                ->map(fn ($row) => ['version' => $row->app_version, 'total' => (int) $row->total])
                ->all(),
        ];

        $devices = $query
            ->orderByRaw('last_seen_at IS NULL')
            ->orderByDesc('last_seen_at')
            ->paginate(100);

        return ApiResponse::success([
            'summary' => $summary,
            'devices' => $devices->getCollection()
                ->map(fn (DesktopDevice $device) => $this->payload($device))
                ->all(),
            'pagination' => [
                'current_page' => $devices->currentPage(),
                'last_page' => $devices->lastPage(),
                'per_page' => $devices->perPage(),
                'total' => $devices->total(),
            ],
        ]);
    }

    public function revoke(DesktopDevice $device, Request $request): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        DB::transaction(function () use ($device, $request, $data): void {
            $device = DesktopDevice::query()->lockForUpdate()->findOrFail($device->id);
            $before = [
                'revoked_at' => $device->revoked_at?->toIso8601String(),
                'reauth_required' => $device->reauth_required,
            ];
            $device->forceFill([
                'revoked_at' => now(),
                'reauth_required' => true,
                'revoked_by' => $request->user()->id,
            ])->save();

            $device->user()->firstOrFail()->tokens()
                ->where('name', 'brathamatu-desktop:'.$device->installation_id)
                ->delete();

            $this->audit->log(
                'desktop_device.revoked',
                $device,
                $data['reason'],
                $before,
                ['revoked_at' => $device->revoked_at?->toIso8601String(), 'reauth_required' => true],
                tenantId: $device->tenant_id,
                useContextTenant: false,
            );
        });

        $freshDevice = DesktopDevice::query()
            ->with(['tenant:id,uuid,name', 'user:id,uuid,name,email'])
            ->findOrFail($device->id);

        return ApiResponse::success(['device' => $this->payload($freshDevice)]);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(DesktopDevice $device): array
    {
        return [
            'id' => $device->uuid,
            'tenant' => $device->tenant ? [
                'id' => $device->tenant->uuid,
                'name' => $device->tenant->name,
            ] : null,
            'user' => [
                'id' => $device->user->uuid,
                'name' => $device->user->name,
                'email' => $device->user->email,
            ],
            'platform' => $device->platform,
            'architecture' => $device->architecture,
            'app_version' => $device->app_version,
            'last_seen_at' => $device->last_seen_at?->toIso8601String(),
            'last_sync_at' => $device->last_sync_at?->toIso8601String(),
            'update_failure_count' => $device->update_failure_count,
            'last_update_failure_code' => $device->last_update_failure_code,
            'last_update_failed_at' => $device->last_update_failed_at?->toIso8601String(),
            'reauth_required' => $device->reauth_required,
            'revoked_at' => $device->revoked_at?->toIso8601String(),
        ];
    }
}
