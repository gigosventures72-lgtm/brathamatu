<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MarketplaceListing;
use App\Services\Marketplace\MarketplaceService;
use App\Services\Tenancy\TenantContext;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

final class MarketplaceController extends Controller
{
    public function __construct(private readonly TenantContext $tenantContext) {}

    public function index(Request $request, MarketplaceService $marketplace): JsonResponse
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'tenant_id' => ['nullable', 'string', 'max:64'],
            'featured' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:48'],
        ]);

        return ApiResponse::success($marketplace->browse($filters));
    }

    public function show(MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        return ApiResponse::success($marketplace->listingDetail($marketplaceListing));
    }

    public function order(Request $request, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $data = $request->validate([
            'quantity' => ['required', 'numeric', 'min:0.001'],
            'delivery_zone_id' => ['nullable', 'string', 'max:64'],
            'buyer_note' => ['nullable', 'string', 'max:1000'],
        ]);

        $buyerTenant = $this->tenantContext->tenant();
        if ($buyerTenant === null) {
            throw ValidationException::withMessages(['tenant' => ['Select a business workspace before placing marketplace orders.']]);
        }

        return ApiResponse::success(
            $marketplace->placeOrder($request->user(), $buyerTenant, $marketplaceListing, $data),
            201,
        );
    }

    public function myOrders(Request $request, MarketplaceService $marketplace): JsonResponse
    {
        return ApiResponse::success($marketplace->buyerOrders($request->user()));
    }
}
