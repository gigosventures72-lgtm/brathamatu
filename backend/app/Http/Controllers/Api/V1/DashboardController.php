<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Catalogue;
use App\Models\PosSale;
use App\Models\Tenant;
use App\Services\Tenancy\TenantContext;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

final class DashboardController extends Controller
{
    public function __invoke(Request $request, TenantContext $tenantContext): JsonResponse
    {
        $user = $request->user();
        $tenant = $tenantContext->tenant();

        $platformRoles = $user->roles()
            ->where('scope', 'platform')
            ->whereNull('user_roles.tenant_id')
            ->pluck('slug')
            ->values();
        $workerRoles = $user->roles()
            ->whereIn('scope', ['workforce'])
            ->pluck('slug')
            ->values();
        $agentRoles = $user->roles()
            ->where('scope', 'agent')
            ->pluck('slug')
            ->values();
        $tenantRoles = $tenant
            ? $user->roles()->wherePivot('tenant_id', $tenant->id)->pluck('slug')->values()
            : collect();

        $canViewTeam = $tenant !== null && $user->hasPermission('tenant.users.manage', $tenant->id);
        $canViewBranches = $tenant !== null && (
            $user->hasPermission('branch.view', $tenant->id)
            || $user->hasPermission('branch.create', $tenant->id)
            || $user->hasPermission('branch.update', $tenant->id)
        );
        $canViewCatalogue = $tenant !== null && $user->hasPermission('catalogue.view', $tenant->id);
        $activeBranchId = $tenant !== null ? $user->activeBranchId($tenant->id) : null;

        $catalogue = $canViewCatalogue
            ? Catalogue::query()->where('tenant_id', $tenant->id)->latest('id')->first()
            : null;
        $catalogueReady = $catalogue !== null
            && $catalogue->currentVersion !== null
            && $catalogue->currentVersion->product_count > 0;

        $discountedSalesToday = $tenant !== null && $tenant->hasRequestedModule('pos')
            ? PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->when($activeBranchId !== null, fn ($query) => $query->where('branch_id', $activeBranchId))
                ->where('created_at', '>=', Carbon::today())
                ->where('created_at', '<', Carbon::today()->addDay())
                ->whereIn('status', ['completed', 'partially_returned', 'returned'])
                ->where('discount_amount', '>', 0)
                ->selectRaw('COUNT(*) AS sales_count, COALESCE(SUM(discount_amount), 0) AS discount_total')
                ->first()
            : null;

        return ApiResponse::success([
            'workspace' => match (true) {
                $platformRoles->isNotEmpty() => 'platform',
                $workerRoles->isNotEmpty() => 'workforce',
                $tenant !== null => 'tenant',
                $agentRoles->isNotEmpty() => 'agent',
                default => 'onboarding',
            },
            'platform_roles' => $platformRoles,
            'agent_roles' => $agentRoles,
            'tenant_roles' => $tenantRoles,
            'worker_roles' => $workerRoles,
            'tenant' => $tenant ? [
                'id' => $tenant->uuid,
                'name' => $tenant->name,
                'status' => $tenant->status,
                'operating_mode' => $tenant->operating_mode,
                'requested_modules' => $tenant->requestedModules(),
            ] : null,
            'stats' => [
                'accessible_tenants' => $user->isPlatformAdmin()
                    ? Tenant::count()
                    : $user->memberships()->where('status', 'active')->count(),
                'tenant_members' => $canViewTeam ? $tenant->memberships()->where('status', 'active')->count() : 0,
                'pending_invitations' => $canViewTeam ? $tenant->invitations()->where('status', 'pending')->count() : 0,
                'unread_notifications' => 0,
                'branches' => $canViewBranches ? $tenant->branches()->where('status', 'active')->count() : 0,
                'catalogue_products' => $catalogue?->currentVersion?->product_count ?? 0,
                'discounts_given_today' => round((float) ($discountedSalesToday->discount_total ?? 0), 2),
                'discounted_sales_today' => (int) ($discountedSalesToday->sales_count ?? 0),
            ],
            'onboarding' => [
                'has_tenant' => $user->memberships()->where('status', 'active')->exists(),
                'email_verified' => $user->email_verified_at !== null,
                'catalogue_ready' => $canViewCatalogue && $catalogueReady,
            ],
        ]);
    }
}
