<?php

namespace App\Services\Pos;

use App\Models\Payment;
use App\Models\PosSale;
use App\Models\PosSalePayment;
use App\Services\Payments\Providers\MpesaDarajaProvider;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Real M-Pesa STK Push for POS tenders.
 *
 * POS sales are not stocktake-job payments, so they cannot reuse the
 * `payments` table (job_id is required). Instead each mpesa tender row on
 * `pos_sale_payments` carries the Daraja CheckoutRequestID and moves through
 * recorded → pending → confirmed|failed as Daraja callbacks arrive.
 */
final class PosMpesaService
{
    public function __construct(private readonly MpesaDarajaProvider $provider) {}

    /**
     * Whether the tenant has usable Daraja credentials configured.
     */
    public function isConfigured(PosSale $sale): bool
    {
        $settings = $sale->tenant?->paymentSettings;
        if ($settings === null) {
            return false;
        }

        $credentials = $settings->credentials ?? [];

        return filled($settings->shortcode)
            && filled($credentials['consumer_key'] ?? null)
            && filled($credentials['consumer_secret'] ?? null)
            && filled($credentials['passkey'] ?? null);
    }

    /**
     * Push an STK prompt for every recorded mpesa tender on the sale.
     *
     * @return array<string, mixed>|null Instructions payload for the API response.
     */
    public function pushForSale(PosSale $sale, ?string $phone): ?array
    {
        $tenders = PosSalePayment::query()
            ->where('tenant_id', $sale->tenant_id)
            ->where('sale_id', $sale->id)
            ->where('method', 'mpesa')
            ->where('status', 'recorded')
            ->where(fn ($query) => $query
                ->whereNull('mpesa_channel')
                ->orWhere('mpesa_channel', 'stk'))
            ->get();

        if ($tenders->isEmpty() || ! $this->isConfigured($sale)) {
            return null;
        }

        if ($phone === null || trim($phone) === '') {
            foreach ($tenders as $tender) {
                $tender->update(['status' => 'failed']);
            }

            return [
                'status' => 'failed',
                'message' => 'An M-Pesa phone number is required to send the STK push.',
            ];
        }

        $instructions = [];
        foreach ($tenders as $tender) {
            $instructions[] = $this->pushTender($sale, $tender, $phone);
        }

        return count($instructions) === 1 ? $instructions[0] : ['pushes' => $instructions];
    }

    /**
     * Handle an unsigned Daraja stkCallback for a POS tender.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public function handleDarajaCallback(array $payload): array
    {
        try {
            $callback = $this->provider->parseCallback($payload);
        } catch (Throwable $e) {
            Log::warning('POS M-Pesa callback parse failed', ['error' => $e->getMessage()]);

            return ['matched' => false, 'message' => 'Malformed callback payload.'];
        }

        $checkoutRequestId = $callback->providerReference;
        if ($checkoutRequestId === null || $checkoutRequestId === '') {
            return ['matched' => false, 'message' => 'Callback has no CheckoutRequestID.'];
        }

        $tender = PosSalePayment::query()
            ->where('provider', 'mpesa_daraja')
            ->where('provider_reference', $checkoutRequestId)
            ->first();

        if ($tender === null) {
            return ['matched' => false, 'message' => 'No POS tender matches this CheckoutRequestID.'];
        }

        // Idempotent replay guard: a tender already in a final state ignores
        // repeated callbacks so replays cannot flip or re-stamp the record.
        if (in_array($tender->status, ['confirmed', 'failed'], true)) {
            return [
                'matched' => true,
                'status' => $tender->status,
                'duplicate' => true,
                'message' => 'Callback already processed.',
            ];
        }

        if ($callback->amount > 0
            && abs($callback->amount - (float) $tender->amount) > 0.005) {
            Log::warning('POS M-Pesa callback amount mismatch', [
                'tender' => $tender->uuid,
                'expected' => (float) $tender->amount,
                'received' => $callback->amount,
            ]);

            return ['matched' => false, 'message' => 'Callback amount does not match the tender.'];
        }

        // stkCallback payloads are unsigned — anyone who learns a
        // CheckoutRequestID could forge a "paid" callback. Confirm the
        // outcome with Daraja's STK push query before settling the tender.
        $verification = $this->verifyWithDaraja($tender, $checkoutRequestId);

        if ($verification === 'unknown') {
            return [
                'matched' => true,
                'status' => 'pending',
                'message' => 'Callback received; Daraja verification is inconclusive. The tender stays pending.',
            ];
        }

        if ($verification === 'failed') {
            $tender->update(['status' => 'failed']);

            return [
                'matched' => true,
                'status' => 'failed',
                'message' => 'Daraja reports the STK push did not complete.',
            ];
        }

        $tender->update([
            'status' => 'confirmed',
            'reference' => $callback->transactionReference ?? $tender->reference,
        ]);

        return [
            'matched' => true,
            'status' => 'confirmed',
            'message' => 'Payment confirmed with Daraja.',
        ];
    }

    /**
     * Ask Daraja whether the STK push actually completed. Callbacks carry
     * no signature, so the provider query is the only trusted confirmation.
     * Returns 'paid', 'failed', or 'unknown' (inconclusive — stay pending).
     */
    private function verifyWithDaraja(PosSalePayment $tender, string $checkoutRequestId): string
    {
        $sale = $tender->sale()->with('tenant')->first();

        if (! $sale || ! $sale->tenant) {
            return 'unknown';
        }

        // Unsaved stub — resolveCredentials only reads tenant_id + tenant.
        $stub = new Payment;
        $stub->tenant_id = $sale->tenant_id;
        $stub->setRelation('tenant', $sale->tenant);

        try {
            $result = $this->provider->queryStkPush($stub, $checkoutRequestId);
        } catch (Throwable $e) {
            Log::warning('POS M-Pesa Daraja verification failed', [
                'tender' => $tender->uuid,
                'checkout_request_id' => $checkoutRequestId,
                'error' => $e->getMessage(),
            ]);

            return 'unknown';
        }

        $resultCode = (string) ($result['ResultCode'] ?? '');

        if ($resultCode === '0') {
            return 'paid';
        }

        // 1032 = user cancelled; other codes (1037 timeout, transport errors)
        // are inconclusive — the customer may still complete the prompt.
        if ($resultCode === '1032') {
            return 'failed';
        }

        return 'unknown';
    }

    /**
     * @return array<string, mixed>
     */
    private function pushTender(PosSale $sale, PosSalePayment $tender, string $phone): array
    {
        // The payments table is stocktake-scoped, so the provider gets an
        // unsaved stub carrying only the fields initiate() reads.
        $stub = new Payment;
        $stub->tenant_id = $sale->tenant_id;
        $stub->setRelation('tenant', $sale->tenant);
        $stub->amount = (float) $tender->amount;
        $stub->internal_reference = $sale->reference;
        $stub->uuid = $tender->uuid;
        $stub->purpose = 'pos_sale';

        try {
            $initiation = $this->provider->initiate($stub, ['phone' => $phone]);
        } catch (Throwable $e) {
            Log::warning('POS M-Pesa STK push failed', [
                'sale' => $sale->uuid,
                'payment' => $tender->uuid,
                'error' => $e->getMessage(),
            ]);
            $tender->update(['status' => 'failed']);

            return [
                'status' => 'failed',
                'payment_id' => $tender->uuid,
                'amount' => (float) $tender->amount,
                'message' => 'M-Pesa STK push could not be sent: '.$e->getMessage(),
            ];
        }

        $tender->update([
            'provider' => 'mpesa_daraja',
            'provider_reference' => $initiation->providerReference,
            'status' => 'pending',
            'phone' => $phone,
        ]);

        return [
            'status' => 'pending',
            'payment_id' => $tender->uuid,
            'amount' => (float) $tender->amount,
            'checkout_request_id' => $initiation->providerReference,
            'message' => 'STK push sent. Check the phone for the M-Pesa prompt.',
        ];
    }
}
