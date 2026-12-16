<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\Catalogue\BarcodeGenerator;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class BarcodeController extends Controller
{
    use ChecksTenantAccess;

    public function __construct(
        private readonly BarcodeGenerator $generator,
    ) {}

    public function generate(Request $request, Tenant $tenant): JsonResponse
    {
        $this->assertCan($request, $tenant, 'catalogue.update');

        $count = $this->generator->generateForTenant($tenant);

        return ApiResponse::success([
            'generated' => $count,
            'message' => $count > 0
                ? "Generated {$count} barcodes for products that were missing them."
                : "All products already have barcodes.",
        ]);
    }
}
