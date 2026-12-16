<?php

return [
    /*
    | Sandbox mode is the default until live provider credentials are supplied.
    | Sandbox adapters simulate provider behaviour but never mark a payment as
    | successful from a browser redirect.
    */
    'sandbox' => (bool) env('PAYMENTS_SANDBOX', true),
    'default_currency' => env('PAYMENTS_CURRENCY', 'KES'),

    'callbacks' => [
        'signature_header' => 'X-Brathamatu-Signature',
        'sandbox_secret' => env('PAYMENTS_SANDBOX_SECRET', 'local-sandbox-secret'),
    ],

    'mpesa' => [
        'shortcode' => env('MPESA_SHORTCODE', '174379'),
        'paybill' => env('MPESA_PAYBILL', '174379'),
        'till' => env('MPESA_TILL'),
        'callback_url' => env('MPESA_CALLBACK_URL', 'http://127.0.0.1:8000/api/v1/payments/mpesa/callback'),
        'daraja_sandbox' => (bool) env('MPESA_DARAJA_SANDBOX', true),
        'consumer_key' => env('MPESA_CONSUMER_KEY'),
        'consumer_secret' => env('MPESA_CONSUMER_SECRET'),
        'passkey' => env('MPESA_PASSKEY'),
        'initiator' => env('MPESA_INITIATOR'),
        'initiator_password' => env('MPESA_INITIATOR_PASSWORD'),
        'certificate_path' => env('MPESA_CERTIFICATE_PATH'),
        'result_url' => env('MPESA_RESULT_URL'),
        'timeout_url' => env('MPESA_TIMEOUT_URL'),
        // Optional comma-separated IPs/CIDRs allowed to deliver Daraja stk
        // callbacks. Empty = accept from any source (Daraja publishes no
        // stable callback IP list, so this is opt-in hardening).
        'callback_allowed_ips' => array_values(array_filter(array_map(
            'trim',
            explode(',', (string) env('MPESA_DARAJA_CALLBACK_IPS', '')),
        ))),
    ],

    'card' => [
        'gateway' => env('CARD_GATEWAY', 'sandbox-card'),
        'callback_url' => env('CARD_CALLBACK_URL', 'http://127.0.0.1:8000/api/v1/payments/card/callback'),
    ],

    'bank' => [
        'name' => env('BANK_NAME', 'BrathaMatu Sandbox Bank'),
        'account_name' => env('BANK_ACCOUNT_NAME', 'BrathaMatu Ltd'),
        'account_number' => env('BANK_ACCOUNT_NUMBER', '0000000000'),
        'branch' => env('BANK_BRANCH', 'Nairobi'),
    ],
];
