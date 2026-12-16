<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\DiscountPolicy;
use App\Models\PosDiscountRequest;
use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Services\Pos\DiscountService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class PosDiscountController extends Controller
{
    use ChecksTenantAccess;

    public function policies(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage', 'pos.discount.approve']);

        return ApiResponse::success($discounts->listPolicies($tenant));
    }

    public function storePolicy(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        $data = $this->validatePolicy($request);

        return ApiResponse::success(
            $discounts->policyPayload($discounts->savePolicy($tenant, $request->user(), $data)),
            201,
        );
    }

    public function updatePolicy(
        Request $request,
        Tenant $tenant,
        DiscountPolicy $discountPolicy,
        DiscountService $discounts,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'pos.manage');
        $this->assertBelongsToTenant($tenant, $discountPolicy);
        $data = $this->validatePolicy($request, partial: true);

        return ApiResponse::success(
            $discounts->policyPayload($discounts->savePolicy($tenant, $request->user(), $data, $discountPolicy)),
        );
    }

    public function discountLimits(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage', 'pos.discount.approve', 'pos.discount.create']);

        return ApiResponse::success([
            'item_limit_percent' => $discounts->directItemLimitPercent($tenant),
            'member_limit_percent' => ($memberLimit = TenantMembership::query()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $request->user()->id)
                ->value('discount_limit_percent')) !== null ? (float) $memberLimit : null,
            'effective_item_limit_percent' => $discounts->directItemLimitPercent($tenant, $request->user()),
        ]);
    }

    public function updateDiscountLimits(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.manage');
        $data = $request->validate([
            'item_limit_percent' => ['present', 'nullable', 'numeric', 'min:0', 'max:100'],
        ]);
        $percent = $data['item_limit_percent'] === null || $data['item_limit_percent'] === ''
            ? null
            : (float) $data['item_limit_percent'];

        return ApiResponse::success(
            $discounts->updateDirectItemLimit($tenant, $request->user(), $percent),
        );
    }

    public function allowance(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage', 'pos.discount.create', 'pos.discount.approve']);
        $data = $request->validate([
            'terminal_id' => ['required', 'string', 'max:64'],
        ]);

        $terminal = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $data['terminal_id'])
            ->first();
        if ($terminal === null) {
            return ApiResponse::error('VALIDATION_FAILED', 'The selected terminal was not found.', 422, [
                'terminal_id' => ['Select a POS terminal belonging to this business.'],
            ]);
        }

        return ApiResponse::success(
            $discounts->allowanceState($tenant, $terminal, $request->user()),
        );
    }

    public function requests(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage', 'pos.discount.approve', 'pos.discount.create']);
        $filters = $request->validate([
            'status' => ['nullable', 'string', 'in:pending,approved,rejected,cancelled,expired,consumed'],
            'scope' => ['nullable', 'string', 'in:sale,line'],
            'terminal_id' => ['nullable', 'string', 'max:64'],
        ]);

        return ApiResponse::success($discounts->listRequests($tenant, $request->user(), $filters));
    }

    public function store(Request $request, Tenant $tenant, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.discount.create', 'pos.discount.approve', 'pos.manage']);
        $data = $request->validate([
            'terminal_id' => ['required', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'scope' => ['sometimes', 'string', 'in:sale,line'],
            'discount_type' => ['sometimes', 'string', 'in:percentage,fixed'],
            'value' => ['required', 'numeric', 'gt:0'],
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'variant_id' => ['nullable', 'string', 'max:64', 'required_if:scope,line'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.options' => ['sometimes', 'array', 'max:30'],
            'items.*.options.*' => ['string', 'max:80'],
            'items.*.unit_price' => ['nullable', 'numeric', 'gt:0', 'max:10000000'],
        ]);

        $terminal = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $data['terminal_id'])
            ->first();
        if ($terminal === null) {
            return ApiResponse::error('VALIDATION_FAILED', 'The selected terminal was not found.', 422, [
                'terminal_id' => ['Select a POS terminal belonging to this business.'],
            ]);
        }

        return ApiResponse::success(
            $discounts->requestPayload(
                $discounts->request($tenant, $terminal, $request->user(), $data),
            ),
            201,
        );
    }

    public function approve(Request $request, Tenant $tenant, PosDiscountRequest $discountRequest, DiscountService $discounts): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.discount.approve');
        $this->assertBelongsToTenant($tenant, $discountRequest);

        return ApiResponse::success(
            $discounts->requestPayload($discounts->approve($tenant, $discountRequest, $request->user())),
        );
    }

    public function reject(Request $request, Tenant $tenant, PosDiscountRequest $discountRequest, DiscountService $discounts): JsonResponse
    {
        $this->assertCan($request, $tenant, 'pos.discount.approve');
        $this->assertBelongsToTenant($tenant, $discountRequest);
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        return ApiResponse::success(
            $discounts->requestPayload(
                $discounts->reject($tenant, $discountRequest, $request->user(), $data['reason'] ?? null),
            ),
        );
    }

    public function cancel(Request $request, Tenant $tenant, PosDiscountRequest $discountRequest, DiscountService $discounts): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);
        $this->assertBelongsToTenant($tenant, $discountRequest);

        return ApiResponse::success(
            $discounts->requestPayload($discounts->cancel($tenant, $discountRequest, $request->user())),
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function validatePolicy(Request $request, bool $partial = false): array
    {
        $presence = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'name' => [$presence, 'string', 'max:200'],
            'status' => ['sometimes', 'string', 'in:active,inactive'],
            'discount_scope' => ['sometimes', 'string', 'in:sale,line'],
            'branch_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'activity_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'role_slug' => ['sometimes', 'nullable', 'string', 'max:60'],
            'product_category_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'product_id' => ['sometimes', 'nullable', 'string', 'max:64'],
            'starts_at' => ['sometimes', 'nullable', 'date'],
            'ends_at' => ['sometimes', 'nullable', 'date'],
            'max_percent' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100'],
            'max_amount' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'requires_approval' => ['sometimes', 'boolean'],
            'approval_threshold' => ['sometimes', 'nullable', 'numeric', 'min:0'],
            'priority' => ['sometimes', 'integer', 'min:0', 'max:1000'],
        ]);
    }
}
