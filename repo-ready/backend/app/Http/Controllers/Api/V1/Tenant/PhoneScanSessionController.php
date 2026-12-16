<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\PhoneScanEvent;
use App\Models\PhoneScanSession;
use App\Models\Tenant;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

final class PhoneScanSessionController extends Controller
{
    private const SESSION_TTL_HOURS = 12;

    public function store(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        $data = $request->validate([
            'mode' => ['sometimes', 'string', Rule::in(PhoneScanSession::MODES)],
            'label' => ['sometimes', 'nullable', 'string', 'max:60'],
        ]);

        // Opportunistic cleanup so relay tables never grow unbounded.
        PhoneScanSession::query()
            ->where('expires_at', '<', now()->subDay())
            ->delete();

        $session = PhoneScanSession::query()->create([
            'tenant_id' => $tenant->id,
            'user_id' => $request->user()->id,
            'token' => Str::random(48),
            'mode' => $data['mode'] ?? PhoneScanSession::MODE_POS,
            'label' => isset($data['label']) ? trim((string) $data['label']) ?: null : null,
            'expires_at' => now()->addHours(self::SESSION_TTL_HOURS),
        ]);

        return ApiResponse::success($this->payload($session), 201);
    }

    public function events(Request $request, Tenant $tenant, PhoneScanSession $scanSession): JsonResponse
    {
        abort_unless($scanSession->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'after_id' => ['sometimes', 'integer', 'min:0'],
        ]);
        $afterId = (int) ($data['after_id'] ?? 0);

        $events = PhoneScanEvent::query()
            ->where('session_id', $scanSession->id)
            ->where('id', '>', $afterId)
            ->orderBy('id')
            ->limit(200)
            ->get(['id', 'barcode', 'created_at']);

        $scanSession->forceFill(['last_seen_at' => now()])->save();

        return ApiResponse::success([
            'active' => $scanSession->isActive(),
            'expires_at' => $scanSession->expires_at->toIso8601String(),
            'events' => $events->map(fn (PhoneScanEvent $event) => [
                'id' => $event->id,
                'barcode' => $event->barcode,
                'created_at' => $event->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }

    public function destroy(Tenant $tenant, PhoneScanSession $scanSession): JsonResponse
    {
        abort_unless($scanSession->tenant_id === $tenant->id, 404);

        if ($scanSession->revoked_at === null) {
            $scanSession->forceFill(['revoked_at' => now()])->save();
        }

        return ApiResponse::success(['revoked' => true]);
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(PhoneScanSession $session): array
    {
        return [
            'id' => $session->uuid,
            'token' => $session->token,
            'mode' => $session->mode,
            'label' => $session->label,
            'active' => $session->isActive(),
            'expires_at' => $session->expires_at->toIso8601String(),
        ];
    }
}
