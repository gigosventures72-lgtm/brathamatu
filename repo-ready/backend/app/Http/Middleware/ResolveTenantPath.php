<?php

namespace App\Http\Middleware;

use App\Models\TenantDomain;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Resolves the tenant workspace slug from the first URL path segment.
 *
 * Tenant workspaces are database-managed links under the application domain:
 * https://app.example/{slug}/... — there are no tenant subdomains. When the
 * first segment matches an allocated tenant domain whose tenant is active, the
 * tenant is bound to the request via the same `tenant_host_id` attribute used
 * by subdomain resolution, so TenantContext enforces identical membership
 * rules for both URL styles.
 */
final class ResolveTenantPath
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->attributes->has('tenant_host_id')) {
            return $next($request);
        }

        $path = trim($request->path(), '/');
        if ($path === '' || str_starts_with($path, 'api/')) {
            return $next($request);
        }

        $slug = strtolower(explode('/', $path, 2)[0]);
        if ($slug === '' || in_array($slug, config('tenancy.reserved_paths', []), true)) {
            return $next($request);
        }

        $domain = TenantDomain::query()
            ->where('slug', $slug)
            ->where('status', 'allocated')
            ->whereHas('tenant', fn ($query) => $query->where('status', 'active'))
            ->first();

        if ($domain === null) {
            return $next($request);
        }

        $request->attributes->set('tenant_host_id', $domain->tenant_id);
        $request->attributes->set('tenant_slug', $slug);

        return $next($request);
    }
}
