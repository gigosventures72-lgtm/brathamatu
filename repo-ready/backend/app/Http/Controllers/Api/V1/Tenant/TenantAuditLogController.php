<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Tenant;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class TenantAuditLogController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.audit.view');

        $query = AuditLog::query()
            ->where('tenant_id', $tenant->id)
            ->with('user')
            ->latest('id');

        if ($action = $request->string('action')->trim()->toString()) {
            $query->where('action', 'like', "%{$action}%");
        }

        if ($actor = $request->string('actor')->trim()->toString()) {
            $query->whereHas('user', fn ($user) => $user->where('name', 'like', "%{$actor}%"));
        }

        if ($from = $request->string('from')->trim()->toString()) {
            $query->where('created_at', '>=', $from);
        }

        if ($to = $request->string('to')->trim()->toString()) {
            $query->where('created_at', '<=', $to.' 23:59:59');
        }

        $paginator = $query->paginate(min(max((int) $request->integer('per_page', 50), 1), 100))->withQueryString();

        return ApiResponse::success(
            collect($paginator->items())->map(fn (AuditLog $log) => [
                'id' => $log->uuid,
                'action' => $log->action,
                'actor' => $log->user?->name,
                'actor_email' => $log->user?->email,
                'tenant_id' => $log->tenant_id,
                'subject_type' => $log->subject_type,
                'subject_id' => $log->subject_id,
                'reason' => $log->reason,
                'request_id' => $log->request_id,
                'created_at' => $log->created_at?->toIso8601String(),
            ])->values(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
            ],
        );
    }
}
