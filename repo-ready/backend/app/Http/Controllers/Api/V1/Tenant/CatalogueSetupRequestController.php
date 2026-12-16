<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\CatalogueSetupDocument;
use App\Models\CatalogueSetupRequest;
use App\Models\Tenant;
use App\Services\Catalogue\CatalogueSetupRequestService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogueSetupRequestController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');

        return ApiResponse::success($service->listForTenant($tenant));
    }

    public function store(Request $request, Tenant $tenant, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');

        $data = $request->validate([
            'estimated_items' => ['nullable', 'integer', 'min:1', 'max:1000000'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'files' => ['nullable', 'array', 'max:10'],
            'files.*' => ['file', 'max:20480', 'mimes:csv,txt,xlsx,xls,pdf,jpg,jpeg,png,webp'],
        ]);

        $files = $request->file('files', []);
        $setupRequest = $service->submit($tenant, $request->user(), $data, is_array($files) ? $files : [$files]);

        return ApiResponse::success($service->payload($setupRequest), 201);
    }

    public function show(Request $request, Tenant $tenant, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.view');
        abort_unless($setupRequest->tenant_id === $tenant->id, 404);

        return ApiResponse::success($service->payload($setupRequest->load('documents')));
    }

    public function acceptQuote(Request $request, Tenant $tenant, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.update');
        abort_unless($setupRequest->tenant_id === $tenant->id, 404);

        return ApiResponse::success($service->payload($service->acceptQuote($setupRequest, $request->user())));
    }

    public function submitPayment(Request $request, Tenant $tenant, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'finance.payment.record');
        abort_unless($setupRequest->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'method' => ['required', Rule::in(['mpesa', 'card', 'bank', 'manual'])],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);

        return ApiResponse::success($service->payload(
            $service->submitPayment($setupRequest, $request->user(), $data['method'], $data['reference'] ?? null),
        ));
    }

    public function cancel(Request $request, Tenant $tenant, CatalogueSetupRequest $setupRequest, CatalogueSetupRequestService $service): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.import');
        abort_unless($setupRequest->tenant_id === $tenant->id, 404);

        return ApiResponse::success($service->payload($service->cancel($setupRequest, $request->user())));
    }

    public function document(
        Request $request,
        Tenant $tenant,
        CatalogueSetupRequest $setupRequest,
        CatalogueSetupDocument $document,
        CatalogueSetupRequestService $service,
    ): StreamedResponse {
        $this->assertCan($request, $tenant, 'catalogue.view');
        abort_unless($setupRequest->tenant_id === $tenant->id, 404);

        return $service->document($setupRequest, $document);
    }
}
