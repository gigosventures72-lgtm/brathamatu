<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Support\ApiResponse;
use App\Support\DeployStatus;
use Illuminate\Http\JsonResponse;

final class DeployStatusController extends Controller
{
    public function __invoke(): JsonResponse
    {
        return ApiResponse::success(DeployStatus::read())
            ->header('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
}
