<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Deliverer;
use App\Models\DeliveryZone;
use App\Models\MarketplaceListing;
use App\Models\MarketplaceOrder;
use App\Models\Tenant;
use App\Services\Marketplace\MarketplaceService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class MarketplaceController extends Controller
{
    use ChecksTenantAccess;

    public function status(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['tenant.update', 'pos.manage']);

        return ApiResponse::success($marketplace->sellerStatus($tenant));
    }

    public function requestActivation(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'message' => ['nullable', 'string', 'max:2000'],
        ]);

        return ApiResponse::success($marketplace->requestActivation($tenant, $request->user(), $data['message'] ?? null));
    }

    public function listings(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['tenant.update', 'pos.manage']);
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'max:40'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
        ]);

        return ApiResponse::success($marketplace->sellerListings($tenant, $filters));
    }

    public function storeListing(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'variant_id' => ['nullable', 'string', 'max:64'],
            'title' => ['required', 'string', 'max:200'],
            'description' => ['nullable', 'string', 'max:5000'],
            'image_url' => ['nullable', 'string', 'max:2048'],
            'price' => ['required', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'stock_quantity' => ['nullable', 'numeric', 'min:0'],
            'advertisement_fee' => ['nullable', 'numeric', 'min:0'],
            'fee_currency' => ['sometimes', 'string', 'size:3'],
        ]);

        return ApiResponse::success($marketplace->createListing($tenant, $request->user(), $data), 201);
    }

    public function updateListing(Request $request, Tenant $tenant, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'title' => ['sometimes', 'string', 'max:200'],
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'image_url' => ['sometimes', 'nullable', 'string', 'max:2048'],
            'price' => ['sometimes', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'stock_quantity' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'advertisement_fee' => ['sometimes', 'numeric', 'min:0'],
            'fee_currency' => ['sometimes', 'string', 'size:3'],
        ]);

        return ApiResponse::success($marketplace->updateListing($tenant, $marketplaceListing, $data));
    }

    public function withdrawListing(Request $request, Tenant $tenant, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $marketplace->withdrawListing($tenant, $marketplaceListing);

        return ApiResponse::success(['withdrawn' => true]);
    }

    public function claimListingPayment(Request $request, Tenant $tenant, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'payment_reference' => ['required', 'string', 'max:120'],
        ]);

        return ApiResponse::success($marketplace->claimListingPayment($tenant, $marketplaceListing, $data['payment_reference']));
    }

    public function orders(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['tenant.update', 'pos.manage']);
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'max:40'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
        ]);

        return ApiResponse::success($marketplace->sellerOrders($tenant, $filters));
    }

    public function updateOrder(Request $request, Tenant $tenant, MarketplaceOrder $marketplaceOrder, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['tenant.update', 'pos.manage']);
        $data = $request->validate([
            'status' => ['sometimes', 'string', 'in:placed,confirmed,fulfilled,cancelled'],
            'deliverer_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'seller_note' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);

        return ApiResponse::success($marketplace->updateOrder($tenant, $marketplaceOrder, $data));
    }

    public function deliverySetup(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['tenant.update', 'pos.manage']);

        return ApiResponse::success($marketplace->deliverySetup($tenant));
    }

    public function storeZone(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'coverage' => ['nullable', 'string', 'max:2000'],
            'fee' => ['nullable', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->createZone($tenant, $data), 201);
    }

    public function updateZone(Request $request, Tenant $tenant, DeliveryZone $deliveryZone, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:160'],
            'coverage' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'fee' => ['sometimes', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->updateZone($tenant, $deliveryZone, $data));
    }

    public function destroyZone(Request $request, Tenant $tenant, DeliveryZone $deliveryZone, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $marketplace->deleteZone($tenant, $deliveryZone);

        return ApiResponse::success(['deleted' => true]);
    }

    public function storeDeliverer(Request $request, Tenant $tenant, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'],
            'phone' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:160'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->createDeliverer($tenant, $data), 201);
    }

    public function updateDeliverer(Request $request, Tenant $tenant, Deliverer $deliverer, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:160'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'email' => ['sometimes', 'nullable', 'email', 'max:160'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->updateDeliverer($tenant, $deliverer, $data));
    }

    public function destroyDeliverer(Request $request, Tenant $tenant, Deliverer $deliverer, MarketplaceService $marketplace): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.update');
        $marketplace->deleteDeliverer($tenant, $deliverer);

        return ApiResponse::success(['deleted' => true]);
    }
}
