<?php

namespace App\Http\Controllers\Api\V1\Public;

use App\Http\Controllers\Controller;
use App\Services\PublicDesktopReleaseCatalog;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;

final class DesktopReleaseController extends Controller
{
    public function index(PublicDesktopReleaseCatalog $catalog): JsonResponse
    {
        return ApiResponse::success(['release' => $catalog->latestStable()]);
    }
}
