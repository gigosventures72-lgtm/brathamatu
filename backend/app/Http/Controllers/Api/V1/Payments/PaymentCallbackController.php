<?php

namespace App\Http\Controllers\Api\V1\Payments;

use App\Http\Controllers\Controller;
use App\Services\Payments\PaymentService;
use App\Services\Pos\PosMpesaService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\IpUtils;

/**
 * Public provider callbacks. A callback is only accepted when its HMAC
 * signature matches and the referenced payment instruction exists.
 */
final class PaymentCallbackController extends Controller
{
    public function mpesa(Request $request, PaymentService $payments, PosMpesaService $posMpesa): JsonResponse
    {
        $payload = json_decode($request->getContent(), true);

        // Real Daraja callbacks carry Body.stkCallback and no HMAC signature.
        if (is_array($payload) && isset($payload['Body']['stkCallback'])) {
            $allowedIps = (array) config('payments.mpesa.callback_allowed_ips', []);
            if ($allowedIps !== [] && ! IpUtils::checkIp((string) $request->ip(), $allowedIps)) {
                Log::warning('POS M-Pesa callback rejected: source IP not allowlisted', [
                    'ip' => $request->ip(),
                ]);

                return ApiResponse::error('FORBIDDEN', 'Callback source is not allowed.', 403);
            }

            $posMpesa->handleDarajaCallback($payload);

            return response()->json(['ResultCode' => 0, 'ResultDesc' => 'Accepted'], 200)
                ->header('Content-Type', 'application/json');
        }

        return $this->handle('mpesa_sandbox', $request, $payments);
    }

    public function card(Request $request, PaymentService $payments): JsonResponse
    {
        return $this->handle('card_sandbox', $request, $payments);
    }

    private function handle(string $provider, Request $request, PaymentService $payments): JsonResponse
    {
        $raw = $request->getContent();
        $payload = json_decode($raw, true);

        if (! is_array($payload)) {
            return ApiResponse::success(['status' => 'rejected', 'message' => 'Malformed callback payload.'], 202);
        }

        $header = (string) config('payments.callbacks.signature_header', 'X-Brathamatu-Signature');
        $signature = strtolower((string) $request->header($header));
        $secret = (string) config('payments.callbacks.sandbox_secret', '');

        // Fail closed in production when the sandbox secret was never
        // configured — the shipped default is public knowledge, so it must
        // never be accepted as a valid signing key outside local dev.
        $weakSecret = $secret === ''
            || $secret === 'local-sandbox-secret'
            || $secret === 'local-sandbox-signature';

        if ($weakSecret && app()->environment('production')) {
            Log::warning('Payment callback rejected: sandbox secret is unset or a shipped default in production.');
        }

        $valid = ! ($weakSecret && app()->environment('production'))
            && $secret !== '' && $signature !== ''
            && hash_equals(hash_hmac('sha256', $raw, $secret), $signature);

        $result = $payments->handleCallback($provider, $payload, $valid, $valid ? '' : 'Invalid or missing signature.');

        return ApiResponse::success($result, 202);
    }
}
