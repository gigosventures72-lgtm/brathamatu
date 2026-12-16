<?php

namespace App\Support;

/**
 * Generates tenant workspace URLs.
 *
 * When `tenancy.subdomains_enabled` is on, workspaces live at
 * https://{slug}.{base_domain} — real subdomains provisioned on the hosting
 * account. Otherwise they fall back to database-managed path links under the
 * application domain (https://app.example/{slug}).
 */
final class TenantUrl
{
    public static function for(string $slug): string
    {
        $slug = rawurlencode(strtolower(trim($slug)));

        if (config('tenancy.subdomains_enabled')) {
            $base = trim((string) config('tenancy.base_domain'), '.');
            $scheme = parse_url((string) config('app.url'), PHP_URL_SCHEME) ?: 'https';

            return $scheme.'://'.$slug.'.'.$base;
        }

        return rtrim((string) config('app.url'), '/').'/'.$slug;
    }

    public static function forTenant(mixed $tenant): ?string
    {
        $slug = $tenant?->slug;

        return is_string($slug) && $slug !== '' ? self::for($slug) : null;
    }
}
