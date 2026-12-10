<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Referrals\ReferralService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class ReferralController extends Controller
{
    /**
     * Public endpoint used by the registration page to resolve a ?ref= code
     * into the referrer's business name.
     */
    public function lookup(string $code, ReferralService $referrals): JsonResponse
    {
        $result = $referrals->publicLookup($code);

        if ($result === null) {
            return ApiResponse::error('REFERRAL_NOT_FOUND', 'Unknown referral code.', 404);
        }

        return ApiResponse::success($result);
    }

    public function index(Request $request, Tenant $tenant, ReferralService $referrals): JsonResponse
    {
        $this->authorize('view', $tenant);

        return ApiResponse::success($referrals->overview($tenant));
    }

    public function regenerate(Request $request, Tenant $tenant, ReferralService $referrals, AuditLogger $audit): JsonResponse
    {
        $this->authorize('update', $tenant);

        $before = $tenant->referral_code;
        $code = $referrals->regenerateCode($tenant);

        $audit->log(
            'tenant.referral_code.regenerated',
            $tenant,
            null,
            ['referral_code' => $before],
            ['referral_code' => $code],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success([
            'code' => $code,
            'share_url' => $referrals->shareUrl($code),
        ]);
    }
}
