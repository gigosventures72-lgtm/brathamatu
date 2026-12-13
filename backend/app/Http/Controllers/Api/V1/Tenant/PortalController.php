<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\PosCustomer;
use App\Models\PosSupplier;
use App\Models\Tenant;
use App\Services\Portal\PortalService;
use App\Services\Pos\PosService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PortalController extends Controller
{
    use ChecksTenantAccess;

    public function grantCustomerAccess(Request $request, Tenant $tenant, PosCustomer $customer, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        abort_unless($customer->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'email' => ['nullable', 'email', 'max:190'],
        ]);

        $result = $portal->grantAccess($tenant, $customer, 'customer', $data['email'] ?? null, $request->user());

        return ApiResponse::success($result, 201);
    }

    public function revokeCustomerAccess(Request $request, Tenant $tenant, PosCustomer $customer, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        abort_unless($customer->tenant_id === $tenant->id, 404);

        $portal->revokeAccess($tenant, $customer, 'customer');

        return ApiResponse::success(['revoked' => true]);
    }

    public function grantSupplierAccess(Request $request, Tenant $tenant, PosSupplier $supplier, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        abort_unless($supplier->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'email' => ['nullable', 'email', 'max:190'],
        ]);

        $result = $portal->grantAccess($tenant, $supplier, 'supplier', $data['email'] ?? null, $request->user());

        return ApiResponse::success($result, 201);
    }

    public function revokeSupplierAccess(Request $request, Tenant $tenant, PosSupplier $supplier, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        abort_unless($supplier->tenant_id === $tenant->id, 404);

        $portal->revokeAccess($tenant, $supplier, 'supplier');

        return ApiResponse::success(['revoked' => true]);
    }

    public function overview(Request $request, Tenant $tenant, PortalService $portal): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['portal.customer.access', 'portal.supplier.access']);

        return ApiResponse::success($portal->overview($tenant, $request->user()));
    }

    public function products(Request $request, Tenant $tenant, PortalService $portal, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['portal.customer.access', 'portal.supplier.access']);

        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
        ]);

        return ApiResponse::success($portal->products($tenant, $filters));
    }

    public function receipts(Request $request, Tenant $tenant, PortalService $portal): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['portal.customer.access', 'portal.supplier.access']);

        return ApiResponse::success($portal->receipts($tenant, $request->user()));
    }

    public function statement(Request $request, Tenant $tenant, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'portal.customer.access');

        return ApiResponse::success($portal->statement($tenant, $request->user()));
    }

    public function orderRequest(Request $request, Tenant $tenant, PortalService $portal): JsonResponse
    {
        $this->assertCan($request, $tenant, 'portal.customer.access');

        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.quantity' => ['required', 'numeric', 'min:0.001'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        return ApiResponse::success(
            $portal->orderRequest($tenant, $request->user(), $data['items'], $data['note'] ?? null),
            201,
        );
    }
}
