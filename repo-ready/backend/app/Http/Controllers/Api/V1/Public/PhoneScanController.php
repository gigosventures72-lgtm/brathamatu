<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Models\PhoneScanEvent;
use App\Models\PhoneScanSession;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class PhoneScanController extends Controller
{
    /**
     * Session info shown on the phone before scanning starts.
     */
    public function show(string $token): JsonResponse
    {
        $session = $this->findActiveSession($token);

        return ApiResponse::success([
            'business' => $session->tenant?->name ?? 'BrathaMatu',
            'mode' => $session->mode,
            'label' => $session->label,
            'active' => true,
            'expires_at' => $session->expires_at->toIso8601String(),
        ]);
    }

    /**
     * Relay one scanned barcode from the phone to the originating till.
     */
    public function store(Request $request, string $token): JsonResponse
    {
        $session = $this->findActiveSession($token);

        $data = $request->validate([
            'barcode' => ['required', 'string', 'min:1', 'max:190'],
        ]);

        PhoneScanEvent::query()->create([
            'session_id' => $session->id,
            'barcode' => trim($data['barcode']),
        ]);

        $session->forceFill(['last_seen_at' => now()])->save();

        return ApiResponse::success(['received' => true], 201);
    }

    private function findActiveSession(string $token): PhoneScanSession
    {
        $session = PhoneScanSession::query()
            ->where('token', $token)
            ->with('tenant:id,name')
            ->first();

        if ($session === null) {
            throw new HttpException(404, 'This scanner link is invalid or has expired.');
        }
        if (! $session->isActive()) {
            throw new HttpException(410, 'This scanner session has ended. Ask the till to show a new QR code.');
        }

        return $session;
    }
}
