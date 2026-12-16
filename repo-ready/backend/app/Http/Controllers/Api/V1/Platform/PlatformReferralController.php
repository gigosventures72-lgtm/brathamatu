<?php

namespace App\Http\Controllers\Api\V1\Platform;

use App\Http\Controllers\Controller;
use App\Models\TenantReferral;
use App\Services\Audit\AuditLogger;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PlatformReferralController extends Controller
{
    private const STATUSES = ['signed_up', 'rewarded', 'voided'];

    public function index(Request $request): JsonResponse
    {
        $query = TenantReferral::query()
            ->with([
                'referrer:id,name,slug',
                'referred:id,name,slug',
            ]);

        if ($search = $request->string('search')->trim()->toString()) {
            $query->where(function ($q) use ($search): void {
                $q->whereHas('referrer', fn ($r) => $r
                    ->where('name', 'like', "%{$search}%")
                    ->orWhere('slug', 'like', "%{$search}%"))
                    ->orWhereHas('referred', fn ($r) => $r
                        ->where('name', 'like', "%{$search}%")
                        ->orWhere('slug', 'like', "%{$search}%"));
            });
        }

        if ($status = $request->string('status')->trim()->toString()) {
            if (in_array($status, self::STATUSES, true)) {
                $query->where('status', $status);
            }
        }

        $paginator = $query->latest('created_at')->paginate(50)->withQueryString();

        return ApiResponse::success(
            $paginator->getCollection()->map(fn (TenantReferral $referral): array => [
                'uuid' => $referral->uuid,
                'referral_code' => $referral->referral_code,
                'status' => $referral->status,
                'created_at' => $referral->created_at?->toIso8601String(),
                'referrer' => $referral->referrer ? [
                    'id' => $referral->referrer->uuid,
                    'name' => $referral->referrer->name,
                    'slug' => $referral->referrer->slug,
                ] : null,
                'referred' => $referral->referred ? [
                    'id' => $referral->referred->uuid,
                    'name' => $referral->referred->name,
                    'slug' => $referral->referred->slug,
                ] : null,
            ])->all(),
            200,
            [
                'current_page' => $paginator->currentPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
                'last_page' => $paginator->lastPage(),
                'stats' => [
                    'total' => TenantReferral::count(),
                    'signed_up' => TenantReferral::where('status', 'signed_up')->count(),
                    'rewarded' => TenantReferral::where('status', 'rewarded')->count(),
                    'voided' => TenantReferral::where('status', 'voided')->count(),
                    'this_month' => TenantReferral::where('created_at', '>=', now()->startOfMonth())->count(),
                ],
            ],
        );
    }

    public function update(
        Request $request,
        TenantReferral $referral,
        AuditLogger $audit,
    ): JsonResponse {
        $data = $request->validate([
            'status' => ['required', 'string', Rule::in(self::STATUSES)],
        ]);

        $before = $referral->status;
        $referral->forceFill(['status' => $data['status']])->save();

        $audit->log(
            'platform.referral.updated',
            $referral,
            null,
            ['status' => $before],
            ['status' => $referral->status],
            null,
            $request->user()->id,
            false,
        );

        return ApiResponse::success([
            'uuid' => $referral->uuid,
            'status' => $referral->status,
        ]);
    }
}
