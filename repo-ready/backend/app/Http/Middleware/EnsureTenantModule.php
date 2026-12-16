<?php

namespace App\Http\Middleware;

use App\Models\Tenant;
use App\Services\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class EnsureTenantModule
{
    public function __construct(private readonly TenantContext $tenantContext) {}

    public function handle(Request $request, Closure $next, string $module): Response
    {
        $routeTenant = $request->route('tenant');
        if ($routeTenant instanceof Tenant) {
            $tenant = $routeTenant;
        } elseif (is_string($routeTenant) && $routeTenant !== '') {
            $tenant = Tenant::query()->where('uuid', $routeTenant)->first();
        } else {
            $tenantId = $this->tenantContext->id();
            $tenant = $tenantId === null ? null : Tenant::query()->find($tenantId);
        }

        if ($tenant === null || ! $tenant->hasRequestedModule($module)) {
            abort(403, 'This module is not included in the tenant registration.');
        }

        return $next($request);
    }
}
