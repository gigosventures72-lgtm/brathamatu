<?php

return [
    // Canonical platform host. Defaults to the host of APP_URL so tenant URLs,
    // subdomain labels and path workspaces can never drift onto different
    // domains; TENANT_BASE_DOMAIN remains available as an explicit override.
    'base_domain' => env('TENANT_BASE_DOMAIN')
        ?: (parse_url((string) env('APP_URL', ''), PHP_URL_HOST) ?: 'brathamatu.co.ke'),
    // Platform hosts plus subdomains already used by other applications on the
    // hosting account — none of these may ever resolve to or be allocated as
    // a tenant workspace.
    'platform_subdomains' => [
        'www', 'api', 'app', 'admin', 'mail', 'support', 'status',
        'communitynet', 'ecosystem', 'kuku', 'onlineconsole',
    ],
    // Tenant workspaces are reachable at https://{slug}.{base_domain} once the
    // hosting panel has created the matching subdomain. TenantUrl emits the
    // subdomain form only while this is enabled.
    'subdomains_enabled' => (bool) env('TENANT_SUBDOMAINS_ENABLED', false),
    // cPanel UAPI provisioning runs on the hosting account itself; disabled
    // automatically when the uapi binary is unavailable.
    'cpanel_provisioning' => (bool) env('CPANEL_SUBDOMAIN_PROVISIONING', true),
    // First URL path segments that can never be tenant workspace slugs. Tenant
    // workspaces live at /{slug}/... on the application domain, so these
    // segments (platform routes, marketing pages and SPA routes) are reserved.
    'reserved_paths' => [
        'api', 'up', 'tenants', 'auth', 'login', 'logout', 'register', 'signup',
        'verify', 'verification', 'forgot-password', 'reset-password',
        'change-initial-password', 'onboarding', 'app', 'dashboard', 'platform',
        'business', 'workforce', 'invitations', 'pos', 'profile', 'settings',
        'notifications', 'support', 'resources', 'forms', 'media', 'download',
        'pwa-install', 'robots.txt', 'sitemap.xml', 'rss.xml', 'storage',
    ],
    'domain_reservation_minutes' => (int) env('DOMAIN_RESERVATION_MINUTES', 30),
    'minimum_slug_length' => (int) env('TENANT_SLUG_MIN_LENGTH', 2),
    'maximum_slug_length' => (int) env('TENANT_SLUG_MAX_LENGTH', 63),
    'suggestion_number_limit' => (int) env('TENANT_SLUG_SUGGESTION_NUMBER_LIMIT', 10),
    'suggestion_descriptors' => ['shop', 'mart', 'retail', 'market', 'store', 'supplies'],
    'registration' => [
        'verification_expiry_minutes' => (int) env('REGISTRATION_VERIFICATION_MINUTES', 15),
        'verification_max_attempts' => (int) env('REGISTRATION_VERIFICATION_MAX_ATTEMPTS', 5),
        'resend_cooldown_seconds' => (int) env('REGISTRATION_RESEND_COOLDOWN_SECONDS', 60),
        'max_resends' => (int) env('REGISTRATION_MAX_RESENDS', 5),
    ],
];
