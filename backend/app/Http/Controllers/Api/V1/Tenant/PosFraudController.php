<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\PosFraudIncident;
use App\Models\Tenant;
use App\Services\Pos\PosFraudDetectionService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PosFraudController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);

        $data = $request->validate([
            'status' => ['sometimes', 'string', Rule::in(PosFraudIncident::STATUSES)],
            'severity' => ['sometimes', 'string', Rule::in(PosFraudIncident::SEVERITIES)],
            'rule_key' => ['sometimes', 'string', 'max:60'],
            'q' => ['sometimes', 'string', 'max:120'],
            'per_page' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $query = PosFraudIncident::query()
            ->with(['actor:id,name,email', 'terminal:id,uuid,name', 'acknowledgedBy:id,name', 'resolvedBy:id,name'])
            ->orderByDesc('last_seen_at')
            ->orderByDesc('id');

        if (! empty($data['status'])) {
            $query->where('status', $data['status']);
        }
        if (! empty($data['severity'])) {
            $query->where('severity', $data['severity']);
        }
        if (! empty($data['rule_key'])) {
            $query->where('rule_key', $data['rule_key']);
        }
        if (! empty($data['q'])) {
            $term = '%'.str_replace(['%', '_'], ['\\%', '\\_'], $data['q']).'%';
            $query->where(function ($inner) use ($term): void {
                $inner->where('title', 'like', $term)
                    ->orWhere('summary', 'like', $term)
                    ->orWhereHas('actor', fn ($actor) => $actor->where('name', 'like', $term));
            });
        }

        $perPage = (int) ($data['per_page'] ?? 20);
        $paginator = $query->paginate($perPage);

        return ApiResponse::success(
            collect($paginator->items())->map(fn (PosFraudIncident $fraudIncident) => $this->payload($fraudIncident))->values(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'rules' => PosFraudDetectionService::RULES,
                'summary' => $this->summary($tenant),
            ],
        );
    }

    public function show(Request $request, Tenant $tenant, PosFraudIncident $fraudIncident): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($fraudIncident->tenant_id === $tenant->id, 404);

        return ApiResponse::success(
            $this->payload($fraudIncident->load(['actor:id,name,email', 'terminal:id,uuid,name', 'acknowledgedBy:id,name', 'resolvedBy:id,name']))
        );
    }

    public function acknowledge(Request $request, Tenant $tenant, PosFraudIncident $fraudIncident): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($fraudIncident->tenant_id === $tenant->id, 404);

        if ($fraudIncident->status === 'open') {
            $fraudIncident->update([
                'status' => 'acknowledged',
                'acknowledged_by' => $request->user()->id,
                'acknowledged_at' => now(),
            ]);
        }

        return ApiResponse::success($this->payload($fraudIncident->fresh()));
    }

    public function resolve(Request $request, Tenant $tenant, PosFraudIncident $fraudIncident): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($fraudIncident->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $fraudIncident->update([
            'status' => 'resolved',
            'resolved_by' => $request->user()->id,
            'resolved_at' => now(),
            'resolution_note' => $data['note'] ?? null,
        ]);

        return ApiResponse::success($this->payload($fraudIncident->fresh()));
    }

    public function dismiss(Request $request, Tenant $tenant, PosFraudIncident $fraudIncident): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($fraudIncident->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $fraudIncident->update([
            'status' => 'dismissed',
            'resolved_by' => $request->user()->id,
            'resolved_at' => now(),
            'resolution_note' => $data['note'] ?? null,
        ]);

        return ApiResponse::success($this->payload($fraudIncident->fresh()));
    }

    /**
     * @return array<string, int>
     */
    private function summary(Tenant $tenant): array
    {
        $rows = PosFraudIncident::query()
            ->where('tenant_id', $tenant->id)
            ->selectRaw('status, severity, COUNT(*) as cnt')
            ->groupBy('status', 'severity')
            ->get();

        $summary = [
            'open' => 0,
            'acknowledged' => 0,
            'resolved' => 0,
            'dismissed' => 0,
            'high_or_critical_open' => 0,
            'critical_open' => 0,
            'today' => 0,
        ];

        foreach ($rows as $row) {
            $summary[$row->status] = ($summary[$row->status] ?? 0) + (int) $row->cnt;
            if (in_array($row->status, ['open', 'acknowledged'], true)
                && in_array($row->severity, ['high', 'critical'], true)) {
                $summary['high_or_critical_open'] += (int) $row->cnt;
            }
            if ($row->status === 'open' && $row->severity === 'critical') {
                $summary['critical_open'] += (int) $row->cnt;
            }
        }

        $summary['today'] = PosFraudIncident::query()
            ->where('tenant_id', $tenant->id)
            ->where('last_seen_at', '>=', today())
            ->where('last_seen_at', '<', today()->addDay())
            ->count();

        return $summary;
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(PosFraudIncident $fraudIncident): array
    {
        return [
            'id' => $fraudIncident->uuid,
            'rule_key' => $fraudIncident->rule_key,
            'rule_label' => PosFraudDetectionService::RULES[$fraudIncident->rule_key] ?? $fraudIncident->rule_key,
            'severity' => $fraudIncident->severity,
            'status' => $fraudIncident->status,
            'title' => $fraudIncident->title,
            'summary' => $fraudIncident->summary,
            'details' => $fraudIncident->details,
            'references' => $fraudIncident->references,
            'occurrence_count' => $fraudIncident->occurrence_count,
            'actor' => $fraudIncident->actor ? [
                'id' => $fraudIncident->actor->uuid ?? $fraudIncident->actor->id,
                'name' => $fraudIncident->actor->name,
                'email' => $fraudIncident->actor->email,
            ] : null,
            'terminal' => $fraudIncident->terminal ? [
                'id' => $fraudIncident->terminal->uuid,
                'name' => $fraudIncident->terminal->name,
            ] : null,
            'acknowledged_by' => $fraudIncident->acknowledgedBy?->name,
            'acknowledged_at' => $fraudIncident->acknowledged_at?->toIso8601String(),
            'resolved_by' => $fraudIncident->resolvedBy?->name,
            'resolved_at' => $fraudIncident->resolved_at?->toIso8601String(),
            'resolution_note' => $fraudIncident->resolution_note,
            'first_seen_at' => $fraudIncident->first_seen_at?->toIso8601String(),
            'last_seen_at' => $fraudIncident->last_seen_at?->toIso8601String(),
            'created_at' => $fraudIncident->created_at?->toIso8601String(),
        ];
    }
}
