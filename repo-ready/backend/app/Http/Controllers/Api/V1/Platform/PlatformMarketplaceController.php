<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\MarketplaceListing;
use App\Models\MarketplaceSellerEnrollment;
use App\Services\Marketplace\MarketplaceService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PlatformMarketplaceController extends Controller
{
    public function enrollments(Request $request, MarketplaceService $marketplace): JsonResponse
    {
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'max:40'],
        ]);

        return ApiResponse::success($marketplace->platformEnrollments($filters));
    }

    public function reviewEnrollment(Request $request, MarketplaceSellerEnrollment $enrollment, MarketplaceService $marketplace): JsonResponse
    {
        $data = $request->validate([
            'decision' => ['required', 'string', 'in:approve,reject'],
            'reason' => ['nullable', 'string', 'max:2000'],
        ]);

        return ApiResponse::success($marketplace->reviewEnrollment(
            $enrollment,
            $request->user(),
            $data['decision'],
            $data['reason'] ?? null,
        ));
    }

    public function listings(Request $request, MarketplaceService $marketplace): JsonResponse
    {
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'max:40'],
        ]);

        return ApiResponse::success($marketplace->platformListings($filters));
    }

    public function reviewListing(Request $request, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $data = $request->validate([
            'decision' => ['required', 'string', 'in:approve,reject'],
            'reason' => ['nullable', 'string', 'max:2000'],
            'featured' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->reviewListing(
            $marketplaceListing,
            $request->user(),
            $data['decision'],
            $data['reason'] ?? null,
            (bool) ($data['featured'] ?? false),
        ));
    }

    public function featureListing(Request $request, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $data = $request->validate([
            'featured' => ['required', 'boolean'],
        ]);

        return ApiResponse::success($marketplace->setListingFeatured($marketplaceListing, $request->user(), $data['featured']));
    }

    public function suspendListing(Request $request, MarketplaceListing $marketplaceListing, MarketplaceService $marketplace): JsonResponse
    {
        $data = $request->validate([
            'suspend' => ['required', 'boolean'],
            'reason' => ['nullable', 'string', 'max:2000'],
        ]);

        return ApiResponse::success($marketplace->suspendListing(
            $marketplaceListing,
            $request->user(),
            $data['suspend'],
            $data['reason'] ?? null,
        ));
    }
}
