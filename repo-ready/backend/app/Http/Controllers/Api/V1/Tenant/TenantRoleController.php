<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Role;
use App\Models\Tenant;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class TenantRoleController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.view');
        $isOwner = $request->user()->roles()
            ->wherePivot('tenant_id', $tenant->id)
            ->where('slug', 'business-owner')
            ->exists();

        return ApiResponse::success(
            Role::where('scope', 'tenant')
                ->when(! $isOwner, fn ($query) => $query->where('slug', '!=', 'business-owner'))
                ->with('permissions')
                ->orderBy('name')
                ->get()
                ->map(fn (Role $role) => [
                    'slug' => $role->slug,
                    'name' => $role->name,
                    'description' => $this->description($role->slug),
                    'permissions' => $role->permissions->pluck('slug')->sort()->values(),
                ])
                ->values()
        );
    }

    private function description(string $slug): string
    {
        return match ($slug) {
            'business-owner' => 'Full access to this business, its staff, configuration, finances, inventory and stock-taking.',
            'business-admin' => 'Manage business settings, staff, branches, catalogue, inventory, requests and reporting.',
            'business-finance-manager' => 'Manage invoices, record payments, accept quotes and review financial reports.',
            'branch-manager' => 'Manage branch operations, inventory, staff scopes, stock-taking requests and results.',
            'inventory-manager' => 'Manage products, catalogue imports, inventory movements, adjustments and snapshots.',
            'stock-controller' => 'View the catalogue and inventory and record stock movements.',
            'department-manager' => 'View assigned branch, catalogue, inventory and stock-count information.',
            'job-requester' => 'Create and submit stock-taking requests and view the catalogue and branches.',
            'results-reviewer' => 'Review and accept stock-taking results, request recounts and raise disputes.',
            'tenant-auditor' => 'Read-only access to business, catalogue, stock-count and reporting information.',
            'pos-manager' => 'Manage POS operations, sales, shifts, refunds and POS-related stock-taking.',
            'pos-cashier' => 'Process POS sales, refunds and shifts with catalogue lookup.',
            'tenant-read-only' => 'Read-only access to basic business, branch, catalogue and report information.',
            default => 'A preset set of permissions for this business role.',
        };
    }
}
