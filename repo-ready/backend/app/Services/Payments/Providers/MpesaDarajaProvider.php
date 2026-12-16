<?php

namespace App\Services\Payments\Providers;

use App\Models\Payment;
use App\Services\Payments\Contracts\PaymentProvider;
use App\Services\Payments\Contracts\ProviderCallback;
use App\Services\Payments\Contracts\ProviderInitiation;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Live M-Pesa Daraja provider.
 *
 * Implements the Safaricom Daraja API for real STK Push transactions.
 * Requires tenant-level or environment-level credentials.
 */
final class MpesaDarajaProvider implements PaymentProvider
{
    private const BASE_URL = 'https://api.safaricom.co.ke';

    private const SANDBOX_URL = 'https://sandbox.safaricom.co.ke';

    private string $baseUrl;

    public function __construct()
    {
        $this->baseUrl = config('payments.mpesa.daraja_sandbox', true)
            ? self::SANDBOX_URL
            : self::BASE_URL;
    }

    private function getBaseUrl(array $credentials): string
    {
        $environment = $credentials['environment'] ?? 'sandbox';

        return $environment === 'production' ? self::BASE_URL : self::SANDBOX_URL;
    }

    public function name(): string
    {
        return 'mpesa_daraja';
    }

    public function supports(string $method): bool
    {
        return $method === 'mpesa';
    }

    public function initiate(Payment $payment, array $context = []): ProviderInitiation
    {
        $credentials = $this->resolveCredentials($payment);
        $phone = $this->normalisePhone((string) ($context['phone'] ?? ''));
        $amount = (int) round($payment->amount);

        $token = $this->getAccessToken($credentials);

        $payload = [
            'BusinessShortCode' => $credentials['shortcode'],
            'Password' => $this->generatePassword($credentials),
            'Timestamp' => $this->generateTimestamp(),
            'TransactionType' => $credentials['transaction_type'] ?? 'CustomerPayBillOnline',
            'Amount' => $amount,
            'PartyA' => $phone,
            'PartyB' => $credentials['shortcode'],
            'PhoneNumber' => $phone,
            'CallBackURL' => $credentials['callback_url'] ?? config('payments.mpesa.callback_url'),
            'AccountReference' => $credentials['account_reference']
                ?? $payment->internal_reference
                ?? $payment->uuid,
            'TransactionDesc' => 'BrathaMatu stock take '.$payment->purpose,
        ];

        $response = Http::withToken($token)
            ->timeout(30)
            ->post($this->getBaseUrl($credentials).'/mpesa/stkpush/v1/processrequest', $payload);

        if (! $response->successful()) {
            throw new RuntimeException('M-Pesa STK Push failed: '.$response->body());
        }

        $data = $response->json();

        if (($data['ResponseCode'] ?? '') !== '0') {
            throw new RuntimeException(
                'M-Pesa STK Push rejected: '.($data['ResponseDescription'] ?? 'Unknown error')
            );
        }

        return new ProviderInitiation(
            status: 'processing',
            providerReference: $data['CheckoutRequestID'] ?? null,
            instructions: [
                'mode' => ($credentials['environment'] ?? 'sandbox') === 'production' ? 'live' : 'sandbox',
                'label' => 'M-Pesa STK Push',
                'message' => 'Check your phone for the M-Pesa prompt to complete payment.',
                'checkout_request_id' => $data['CheckoutRequestID'] ?? null,
                'merchant_request_id' => $data['MerchantRequestID'] ?? null,
                'phone' => $this->maskPhone($phone),
                'requires_provider_callback' => true,
            ],
            request: $payload,
            response: $data,
        );
    }

    public function parseCallback(array $payload): ProviderCallback
    {
        $stkCallback = $payload['Body']['stkCallback'] ?? [];
        $checkoutRequestId = $stkCallback['CheckoutRequestID'] ?? '';
        $resultCode = $stkCallback['ResultCode'] ?? null;
        $successful = (string) $resultCode === '0';

        $callbackMetadata = $stkCallback['CallbackMetadata']['Item'] ?? [];
        $items = collect($callbackMetadata)->keyBy('Name');

        $receipt = $items->get('MpesaReceiptNumber')['Value'] ?? null;
        $amount = $items->get('Amount')['Value'] ?? 0;
        $phone = $items->get('PhoneNumber')['Value'] ?? null;

        return new ProviderCallback(
            callbackId: $receipt ?? ($checkoutRequestId !== '' ? $checkoutRequestId : (string) Str::uuid()),
            providerReference: $checkoutRequestId !== '' ? $checkoutRequestId : null,
            transactionReference: $receipt,
            amount: round((float) $amount, 2),
            currency: 'KES',
            successful: $successful,
            message: $stkCallback['ResultDesc'] ?? '',
            payload: [
                'CheckoutRequestID' => $checkoutRequestId,
                'MerchantRequestID' => $stkCallback['MerchantRequestID'] ?? null,
                'ResultCode' => $resultCode,
                'ResultDesc' => $stkCallback['ResultDesc'] ?? null,
                'MpesaReceiptNumber' => $receipt,
                'Amount' => $amount,
                'PhoneNumber' => $phone ? $this->maskPhone((string) $phone) : null,
            ],
        );
    }

    /**
     * Query the status of an STK push directly with Daraja. Used to verify
     * unsigned stkCallback payloads before settling a payment — callbacks
     * carry no signature, so the provider query is the only trustworthy
     * confirmation that money actually moved.
     *
     * @return array<string, mixed> Raw Daraja response (ResultCode '0' = paid).
     */
    public function queryStkPush(Payment $payment, string $checkoutRequestId): array
    {
        $credentials = $this->resolveCredentials($payment);
        $timestamp = $this->generateTimestamp();

        $token = $this->getAccessToken($credentials);

        $response = Http::withToken($token)
            ->timeout(15)
            ->post($this->getBaseUrl($credentials).'/mpesa/stkpushquery/v1/query', [
                'BusinessShortCode' => $credentials['shortcode'],
                'Password' => base64_encode($credentials['shortcode'].$credentials['passkey'].$timestamp),
                'Timestamp' => $timestamp,
                'CheckoutRequestID' => $checkoutRequestId,
            ]);

        return $response->json() ?? ['errorCode' => 'transport', 'errorMessage' => 'Empty Daraja response.'];
    }

    /**
     * Query transaction status from Daraja.
     */
    public function queryTransactionStatus(string $checkoutRequestId, array $credentials = []): array
    {
        $token = $this->getAccessToken($credentials);

        $payload = [
            'Initiator' => $credentials['initiator'] ?? config('payments.mpesa.initiator'),
            'SecurityCredential' => $this->encryptCredential(
                $credentials['initiator_password'] ?? config('payments.mpesa.initiator_password')
            ),
            'CommandID' => 'TransactionStatusQuery',
            'TransactionID' => $checkoutRequestId,
            'PartyA' => $credentials['shortcode'],
            'IdentifierType' => '4',
            'ResultURL' => $credentials['result_url'] ?? config('payments.mpesa.result_url'),
            'QueueTimeOutURL' => $credentials['timeout_url'] ?? config('payments.mpesa.timeout_url'),
            'Remarks' => 'Status query',
            'Occasion' => 'StatusCheck',
        ];

        $response = Http::withToken($token)
            ->timeout(30)
            ->post($this->getBaseUrl($credentials).'/mpesa/transactionstatus/v1/query', $payload);

        return $response->json() ?? [];
    }

    /**
     * Request transaction reversal from Daraja.
     */
    public function reverseTransaction(string $transactionId, array $credentials = []): array
    {
        $token = $this->getAccessToken($credentials);

        $payload = [
            'Initiator' => $credentials['initiator'] ?? config('payments.mpesa.initiator'),
            'SecurityCredential' => $this->encryptCredential(
                $credentials['initiator_password'] ?? config('payments.mpesa.initiator_password')
            ),
            'CommandID' => 'TransactionReversal',
            'TransactionID' => $transactionId,
            'Amount' => '0',
            'ReceiverParty' => $credentials['receiver_party'] ?? '600984',
            'RecieverIdentifierType' => '11',
            'ResultURL' => $credentials['result_url'] ?? config('payments.mpesa.result_url'),
            'QueueTimeOutURL' => $credentials['timeout_url'] ?? config('payments.mpesa.timeout_url'),
            'Remarks' => 'Reversal request',
            'Occasion' => 'Reversal',
        ];

        $response = Http::withToken($token)
            ->timeout(30)
            ->post($this->getBaseUrl($credentials).'/mpesa/reversal/v1/request', $payload);

        return $response->json() ?? [];
    }

    private function resolveCredentials(Payment $payment): array
    {
        // Try tenant-level credentials first
        $tenantSettings = $payment->tenant?->paymentSettings;

        if ($tenantSettings) {
            $credentials = $tenantSettings->credentials ?? [];

            return [
                'consumer_key' => $credentials['consumer_key'] ?? config('payments.mpesa.consumer_key'),
                'consumer_secret' => $credentials['consumer_secret'] ?? config('payments.mpesa.consumer_secret'),
                'shortcode' => $tenantSettings->shortcode,
                'passkey' => $credentials['passkey'] ?? config('payments.mpesa.passkey'),
                'callback_url' => config('payments.mpesa.callback_url'),
                'initiator' => config('payments.mpesa.initiator'),
                'initiator_password' => config('payments.mpesa.initiator_password'),
                'environment' => $tenantSettings->environment ?? 'sandbox',
                'transaction_type' => $tenantSettings->transaction_type ?? 'CustomerPayBillOnline',
                'account_reference' => $credentials['account_reference'] ?? null,
            ];
        }

        // Fall back to environment credentials
        return [
            'consumer_key' => config('payments.mpesa.consumer_key'),
            'consumer_secret' => config('payments.mpesa.consumer_secret'),
            'shortcode' => config('payments.mpesa.shortcode'),
            'passkey' => config('payments.mpesa.passkey'),
            'callback_url' => config('payments.mpesa.callback_url'),
            'initiator' => config('payments.mpesa.initiator'),
            'initiator_password' => config('payments.mpesa.initiator_password'),
            'environment' => config('payments.sandbox') ? 'sandbox' : 'production',
            'transaction_type' => 'CustomerPayBillOnline',
        ];
    }

    private function getAccessToken(array $credentials): string
    {
        $cacheKey = 'mpesa_daraja_token_'.md5(
            $credentials['consumer_key'].$credentials['consumer_secret'].$this->getBaseUrl($credentials)
        );

        return Cache::remember($cacheKey, 3500, function () use ($credentials): string {
            $response = Http::withBasicAuth($credentials['consumer_key'], $credentials['consumer_secret'])
                ->timeout(30)
                ->get($this->getBaseUrl($credentials).'/oauth/v1/generate', ['grant_type' => 'client_credentials']);

            if (! $response->successful()) {
                throw new RuntimeException('Failed to get M-Pesa access token: '.$response->body());
            }

            $data = $response->json();

            if (! isset($data['access_token'])) {
                throw new RuntimeException('Invalid token response from M-Pesa');
            }

            return $data['access_token'];
        });
    }

    private function generatePassword(array $credentials): string
    {
        $timestamp = $this->generateTimestamp();
        $passkey = $credentials['passkey'] ?? config('payments.mpesa.passkey');

        return base64_encode($credentials['shortcode'].$passkey.$timestamp);
    }

    private function generateTimestamp(): string
    {
        return now('Africa/Nairobi')->format('YmdHis');
    }

    private function encryptCredential(string $password): string
    {
        $certificate = config('payments.mpesa.certificate_path');

        if ($certificate && file_exists($certificate)) {
            $publicKey = openssl_pkey_get_public(file_get_contents($certificate));

            if ($publicKey === false) {
                throw new RuntimeException('Invalid M-Pesa certificate');
            }

            openssl_public_encrypt($password, $encrypted, $publicKey, OPENSSL_PKCS1_PADDING);

            return base64_encode($encrypted);
        }

        // Fail closed outside local development: Daraja requires the
        // initiator password RSA-encrypted with their certificate. A bare
        // base64 fallback would send an effectively plaintext credential.
        if (! app()->environment(['local', 'testing'])) {
            throw new RuntimeException(
                'M-Pesa SecurityCredential requires MPESA_CERTIFICATE_PATH to be configured.'
            );
        }

        // Fallback for local sandbox/testing only.
        return base64_encode($password);
    }

    private function normalisePhone(string $phone): string
    {
        $digits = preg_replace('/\D+/', '', $phone) ?? '';

        if (str_starts_with($digits, '0')) {
            return '254'.substr($digits, 1);
        }

        if (str_starts_with($digits, '7') || str_starts_with($digits, '1')) {
            return '254'.$digits;
        }

        return $digits;
    }

    private function maskPhone(string $phone): string
    {
        return strlen($phone) >= 8 ? substr($phone, 0, 4).'****'.substr($phone, -3) : 'phone';
    }
}
