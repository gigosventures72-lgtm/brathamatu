<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\CatalogueSetupDocument;
use App\Models\CatalogueSetupRequest;
use App\Services\Catalogue\CatalogueSetupRequestService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class PlatformCatalogueSetupRequestController extends Controller
{
    public function index(Request $request, CatalogueSetupRequestService $service): JsonResponse
    {
        $result = $service->listForPlatform($request->only(['status', 'search']));

        return ApiResponse::success($result['data'], 200, $result['meta']);
    }

    public function show(CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        return ApiResponse::success($service->payload($setupRequest->load(['tenant', 'requestedBy', 'documents']), true));
    }

    public function issueQuote(Request $request, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $data = $request->validate([
            'price' => ['required', 'numeric', 'min:0'],
            'setup_hours' => ['required', 'integer', 'min:1', 'max:2000'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        return ApiResponse::success($service->payload(
            $service->issueQuote($setupRequest, $request->user(), (float) $data['price'], (int) $data['setup_hours'], $data['note'] ?? null),
            true,
        ));
    }

    public function reject(Request $request, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        return ApiResponse::success($service->payload(
            $service->reject($setupRequest, $request->user(), $data['reason'] ?? null),
            true,
        ));
    }

    public function markPaid(CatalogueSetupRequest $setupRequest, Request $request, CatalogueSetupRequestService $service): JsonResponse
    {
        return ApiResponse::success($service->payload($service->markPaid($setupRequest, $request->user()), true));
    }

    public function start(CatalogueSetupRequest $setupRequest, Request $request, CatalogueSetupRequestService $service): JsonResponse
    {
        return ApiResponse::success($service->payload($service->start($setupRequest, $request->user()), true));
    }

    public function complete(CatalogueSetupRequest $setupRequest, Request $request, CatalogueSetupRequestService $service): JsonResponse
    {
        return ApiResponse::success($service->payload($service->complete($setupRequest, $request->user()), true));
    }

    public function document(
        CatalogueSetupRequest $setupRequest,
        CatalogueSetupDocument $document,
        CatalogueSetupRequestService $service,
    ): StreamedResponse {
        return $service->document($setupRequest, $document);
    }
}
