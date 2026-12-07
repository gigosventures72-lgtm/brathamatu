<?php

namespace App\Support;

/**
 * Generates tenant workspace URLs. Tenants are database-managed path links
 * under the application domain (https://app.example/{slug}), not DNS
 * subdomains, so URLs are always built server-side from the configured
 * application URL and the tenant slug.
 */
final class TenantUrl
{
    public static function for(string $slug): string
    {
        return rtrim((string) config('app.url'), '/').'/'.rawurlencode(strtolower(trim($slug)));
    }

    public static function forTenant(mixed $tenant): ?string
    {
        $slug = $tenant?->slug;

        return is_string($slug) && $slug !== '' ? self::for($slug) : null;
    }
}
