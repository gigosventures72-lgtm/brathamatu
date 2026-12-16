<?php

namespace App\Services\Pos;

use App\Models\Branch;
use App\Models\DiscountPolicy;
use App\Models\PosDiscountRequest;
use App\Models\PosSale;
use App\Models\PosShift;
use App\Models\PosTerminal;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductVariant;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\TenantMembership;
use App\Models\TenantSetting;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Catalogue\ActivityCatalogueService;
use App\Services\Operations\ActivityContextResolver;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class DiscountService
{
    public const APPROVAL_TTL_MINUTES = 30;

    public const ALLOWANCE_MESSAGE = 'A discount is already authorised and awaiting checkout. Complete that sale or let the approval expire before requesting another discount.';

    public const DISCOUNT_LIMITS_KEY = 'pos.discount_limits';

    public function __construct(
        private readonly ActivityContextResolver $activityContext,
        private readonly ActivityCatalogueService $activityCatalogue,
        private readonly AuditLogger $audit,
        private readonly PosFraudDetectionService $fraud,
    ) {}

    /**
     * @param  array<string, mixed>  $data
     */
    public function request(Tenant $tenant, PosTerminal $terminal, User $user, array $data): PosDiscountRequest
    {
        $activity = $this->activityContext->resolve(
            $tenant,
            $terminal,
            isset($data['activity_id']) ? (string) $data['activity_id'] : null,
            $user,
        );

        $scope = (string) ($data['scope'] ?? 'sale');
        $type = (string) ($data['discount_type'] ?? 'percentage');
        $value = round((float) ($data['value'] ?? 0), 2);
        $reason = trim((string) ($data['reason'] ?? ''));

        if (! in_array($scope, ['sale', 'line'], true)) {
            throw ValidationException::withMessages(['scope' => ['Choose a sale or line discount.']]);
        }
        if (! in_array($type, ['percentage', 'fixed'], true)) {
            throw ValidationException::withMessages(['discount_type' => ['Choose a percentage or fixed discount.']]);
        }
        if ($value <= 0) {
            throw ValidationException::withMessages(['value' => ['Enter a discount greater than zero.']]);
        }
        if ($type === 'percentage' && $value > 100) {
            throw ValidationException::withMessages(['value' => ['A percentage discount cannot exceed 100%.']]);
        }
        if (mb_strlen($reason) < 3) {
            throw ValidationException::withMessages(['reason' => ['Explain why this discount is being requested.']]);
        }

        $variant = null;
        if ($scope === 'line') {
            $variant = ProductVariant::with('product')
                ->where('tenant_id', $tenant->id)
                ->where('uuid', (string) ($data['variant_id'] ?? ''))
                ->first();
            if ($variant === null) {
                throw ValidationException::withMessages(['variant_id' => ['Select a product line for this discount.']]);
            }
        }

        [$basis] = $this->calculateBasis($tenant, $activity, $data['items'] ?? [], $scope, $variant);
        $discountAmount = $type === 'percentage'
            ? round($basis * ($value / 100), 2)
            : $value;

        if ($discountAmount > $basis + 0.005) {
            throw ValidationException::withMessages(['value' => ['The discount cannot exceed the selected sale amount.']]);
        }

        $policy = $this->applicablePolicy($tenant, $terminal, $activity, $user, $scope, $variant);

        // Policy limits are self-service ceilings: discounts within them may be
        // applied directly, while anything above them must be authorised first.
        $exceedsLimit = $policy !== null && (
            ($policy->max_percent !== null && $type === 'percentage' && $value > (float) $policy->max_percent)
            || ($policy->max_amount !== null && $discountAmount > (float) $policy->max_amount + 0.005)
        );

        $canApprove = $user->hasPermission('pos.discount.approve', $tenant->id);
        $requiresApproval = ! $canApprove && (
            $exceedsLimit
            || $policy === null
            || $policy->requires_approval
            || ($policy->approval_threshold !== null && $discountAmount >= (float) $policy->approval_threshold)
        );

        return DB::transaction(function () use ($tenant, $terminal, $user, $activity, $scope, $type, $value, $reason, $variant, $basis, $discountAmount, $policy, $requiresApproval): PosDiscountRequest {
            $shift = $this->lockedOpenShift($tenant, $terminal);
            if ($shift !== null) {
                $this->assertDiscountAllowance($tenant, $shift, $user);
            }

            $request = PosDiscountRequest::create([
                'tenant_id' => $tenant->id,
                'terminal_id' => $terminal->id,
                'shift_id' => $shift?->id,
                'branch_id' => $terminal->branch_id,
                'activity_id' => $activity?->id,
                'requested_by' => $user->id,
                'policy_id' => $policy?->id,
                'variant_id' => $variant?->id,
                'scope' => $scope,
                'discount_type' => $type,
                'value' => $value,
                'basis_amount' => $basis,
                'discount_amount' => $discountAmount,
                'approved_amount' => $requiresApproval ? null : $discountAmount,
                'reason' => $reason,
                'status' => $requiresApproval ? 'pending' : 'approved',
                'requires_approval' => $requiresApproval,
                'approved_by' => $requiresApproval ? null : $user->id,
                'approved_at' => $requiresApproval ? null : now(),
                'expires_at' => now()->addMinutes(self::APPROVAL_TTL_MINUTES),
            ]);

            $this->audit->log(
                $requiresApproval ? 'pos.discount.requested' : 'pos.discount.auto_approved',
                $request,
                null,
                null,
                $request->only(['scope', 'discount_type', 'value', 'discount_amount', 'reason', 'status']),
                $tenant->id,
            );

            if ($request->status === 'approved') {
                try {
                    $this->fraud->afterDiscountRequest($request->fresh(['requester', 'approver', 'terminal']));
                } catch (\Throwable $exception) {
                    report($exception);
                }
            }

            return $request->fresh(['policy', 'variant']);
        });
    }

    public function approve(Tenant $tenant, PosDiscountRequest $request, User $approver): PosDiscountRequest
    {
        return DB::transaction(function () use ($tenant, $request, $approver): PosDiscountRequest {
            $terminalId = PosDiscountRequest::query()
                ->where('tenant_id', $tenant->id)
                ->whereKey($request->id)
                ->value('terminal_id');
            $requestTerminal = $terminalId !== null
                ? PosTerminal::query()->where('tenant_id', $tenant->id)->find($terminalId)
                : null;
            $shift = $requestTerminal !== null ? $this->lockedOpenShift($tenant, $requestTerminal) : null;

            $locked = $this->lockedRequest($tenant, $request->uuid);
            $this->assertPending($locked);

            if ($shift !== null && $locked->requester !== null) {
                $this->assertDiscountAllowance($tenant, $shift, $locked->requester, $locked->id);
            }

            // Approval authorises the requested amount: policy limits only gate
            // self-service discounts, so an approved over-limit request is
            // honoured in full (still capped by the sale basis).
            $amount = min(
                (float) $locked->discount_amount,
                (float) $locked->basis_amount,
            );

            $locked->update([
                'status' => 'approved',
                'approved_by' => $approver->id,
                'approved_at' => now(),
                'approved_amount' => round($amount, 2),
                'expires_at' => now()->addMinutes(self::APPROVAL_TTL_MINUTES),
            ]);

            $this->audit->log('pos.discount.approved', $locked, null, ['status' => 'pending'], [
                'status' => 'approved',
                'approved_amount' => round($amount, 2),
            ], $tenant->id);

            try {
                $this->fraud->afterDiscountRequest($locked->fresh(['requester', 'approver', 'terminal']));
            } catch (\Throwable $exception) {
                report($exception);
            }

            return $locked->fresh(['policy', 'variant']);
        });
    }

    public function reject(Tenant $tenant, PosDiscountRequest $request, User $approver, ?string $reason = null): PosDiscountRequest
    {
        return DB::transaction(function () use ($tenant, $request, $approver, $reason): PosDiscountRequest {
            $locked = $this->lockedRequest($tenant, $request->uuid);
            $this->assertPending($locked);

            $locked->update([
                'status' => 'rejected',
                'rejected_by' => $approver->id,
                'rejected_at' => now(),
                'rejection_reason' => $reason,
            ]);

            $this->audit->log('pos.discount.rejected', $locked, null, ['status' => 'pending'], [
                'status' => 'rejected',
                'rejection_reason' => $reason,
            ], $tenant->id);

            return $locked->fresh(['policy', 'variant']);
        });
    }

    public function cancel(Tenant $tenant, PosDiscountRequest $request, User $user): PosDiscountRequest
    {
        return DB::transaction(function () use ($tenant, $request, $user): PosDiscountRequest {
            $locked = $this->lockedRequest($tenant, $request->uuid);

            if (! in_array($locked->status, ['pending', 'approved'], true) || $locked->consumed_at !== null) {
                throw ValidationException::withMessages(['status' => ['This discount can no longer be cancelled.']]);
            }
            if ($locked->requested_by !== $user->id && ! $user->hasPermission('pos.manage', $tenant->id)) {
                abort(403, 'You can only cancel your own discount requests.');
            }

            $locked->update(['status' => 'cancelled']);

            $this->audit->log('pos.discount.cancelled', $locked, null, null, ['status' => 'cancelled'], $tenant->id);

            return $locked->fresh(['policy', 'variant']);
        });
    }

    /**
     * Validate an approved request against the final sale and return the server-calculated amounts.
     *
     * @param  list<array{variant_id: int, variant_uuid: string, line_total: float}>  $lines
     * @return array{request: PosDiscountRequest, sale_discount: float, line_discounts: array<int, float>, reason: string}
     */
    public function applyToSale(
        Tenant $tenant,
        PosTerminal $terminal,
        ?TenantActivity $activity,
        string $requestUuid,
        array $lines,
        float $subtotal,
    ): array {
        $request = PosDiscountRequest::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $requestUuid)
            ->with('policy')
            ->lockForUpdate()
            ->first();

        if ($request === null) {
            throw ValidationException::withMessages(['discount_request_id' => ['The discount request was not found.']]);
        }
        if ($request->terminal_id !== null && $request->terminal_id !== $terminal->id) {
            throw ValidationException::withMessages(['discount_request_id' => ['The discount request belongs to another terminal.']]);
        }
        if ($request->activity_id !== null && $request->activity_id !== $activity?->id) {
            throw ValidationException::withMessages(['discount_request_id' => ['The discount request belongs to another activity.']]);
        }
        if (! $request->isUsable()) {
            if ($request->status === 'approved' && $request->expires_at !== null && $request->expires_at->isPast()) {
                $request->update(['status' => 'expired']);
            }

            throw ValidationException::withMessages([
                'discount_request_id' => ['This discount is not approved, has expired, or was already used.'],
            ]);
        }

        $approvedAmount = round((float) $request->approved_amount, 2);
        // Policy amount caps constrain self-service discounts only; requests
        // that went through approval were explicitly authorised by a manager.
        $policyCap = $request->policy?->max_amount !== null && ! $request->requires_approval
            ? (float) $request->policy->max_amount
            : null;

        if ($request->scope === 'sale') {
            // The cart may change after approval (items added, held and resumed,
            // quantities adjusted): percentage discounts are recomputed against
            // the current subtotal while fixed amounts must still be covered.
            $effective = $this->effectiveDiscountAmount($request, $approvedAmount, $subtotal, $policyCap);

            return [
                'request' => $request,
                'sale_discount' => $effective,
                'line_discounts' => [],
                'reason' => $request->reason,
            ];
        }

        $matching = array_filter(
            $lines,
            fn (array $line): bool => $line['variant_id'] === $request->variant_id,
        );
        if ($matching === []) {
            throw ValidationException::withMessages([
                'discount_request_id' => ['The discounted product is no longer in the cart.'],
            ]);
        }

        $matchingTotal = round(array_sum(array_column($matching, 'line_total')), 2);
        $effective = $this->effectiveDiscountAmount($request, $approvedAmount, $matchingTotal, $policyCap);

        $remaining = $effective;
        $lineDiscounts = [];
        foreach ($matching as $index => $line) {
            if ($remaining <= 0.005) {
                break;
            }
            $amount = min($remaining, round($line['line_total'], 2));
            $lineDiscounts[$index] = round($amount, 2);
            $remaining = round($remaining - $amount, 2);
        }

        if ($remaining > 0.005 || array_sum($lineDiscounts) > $matchingTotal + 0.005) {
            throw ValidationException::withMessages([
                'discount_request_id' => ['The approved discount exceeds the discounted line.'],
            ]);
        }

        return [
            'request' => $request,
            'sale_discount' => 0.0,
            'line_discounts' => $lineDiscounts,
            'reason' => $request->reason,
        ];
    }

    /**
     * Discount value to apply against the cart's current basis. Percentage
     * discounts are recomputed so carts that changed after approval (items
     * added or removed, held and resumed) still honour the approved rate;
     * fixed amounts stay as approved and must remain covered by the basis.
     */
    private function effectiveDiscountAmount(
        PosDiscountRequest $request,
        float $approvedAmount,
        float $basis,
        ?float $policyCap,
    ): float {
        if ($request->discount_type === 'percentage') {
            $amount = round($basis * ((float) $request->value / 100), 2);
            if ($policyCap !== null) {
                $amount = min($amount, $policyCap);
            }

            return round(min($amount, $basis), 2);
        }

        if ($approvedAmount > $basis + 0.005) {
            throw ValidationException::withMessages([
                'discount_request_id' => ['The approved discount exceeds the current sale total. Remove items or request a new discount.'],
            ]);
        }

        return $approvedAmount;
    }

    public function consume(Tenant $tenant, PosDiscountRequest $request, PosSale $sale, User $user): void
    {
        $request->update([
            'status' => 'consumed',
            'sale_id' => $sale->id,
            'consumed_at' => now(),
        ]);

        $this->audit->log('pos.discount.consumed', $request, null, ['status' => 'approved'], [
            'status' => 'consumed',
            'sale_id' => $sale->uuid,
            'approved_amount' => (float) $request->approved_amount,
        ], $tenant->id);
    }

    /**
     * Authoritative one-discount-per-checkout check.
     *
     * The allowance is scoped to the checkout, not the shift: it is only held
     * while an approved discount request is still awaiting its sale. Once the
     * request is consumed (or cancelled/expired) the next checkout may carry
     * its own discount.
     *
     * The caller must hold a `lockForUpdate` on the shift row so concurrent
     * carts cannot both consume the allowance.
     */
    public function assertDiscountAllowance(
        Tenant $tenant,
        PosShift $shift,
        User $user,
        ?int $excludeRequestId = null,
    ): void {
        if ($this->discountAllowanceUsage($tenant, $shift, $user, $excludeRequestId, lock: true) !== null) {
            throw ValidationException::withMessages([
                'discount_request_id' => [self::ALLOWANCE_MESSAGE],
            ]);
        }
    }

    /**
     * Read-only allowance state for the POS UI.
     *
     * @return array{allowed: bool, used: bool, request_id: ?string, sale_reference: ?string, reason: ?string}
     */
    public function allowanceState(Tenant $tenant, PosTerminal $terminal, User $user): array
    {
        $shift = PosShift::query()
            ->where('tenant_id', $tenant->id)
            ->where('terminal_id', $terminal->id)
            ->where('status', 'open')
            ->first();

        if ($shift === null) {
            return [
                'allowed' => true,
                'used' => false,
                'request_id' => null,
                'sale_reference' => null,
                'reason' => null,
            ];
        }

        $usage = $this->discountAllowanceUsage($tenant, $shift, $user);

        return [
            'allowed' => $usage === null,
            'used' => $usage !== null,
            'request_id' => $usage['request_uuid'] ?? null,
            'sale_reference' => $usage['sale_reference'] ?? null,
            'reason' => $usage !== null ? self::ALLOWANCE_MESSAGE : null,
        ];
    }

    private function lockedOpenShift(Tenant $tenant, PosTerminal $terminal): ?PosShift
    {
        return PosShift::query()
            ->where('tenant_id', $tenant->id)
            ->where('terminal_id', $terminal->id)
            ->where('status', 'open')
            ->lockForUpdate()
            ->first();
    }

    /**
     * Returns the approved discount request still awaiting its checkout, or
     * null when the allowance is available for a new checkout.
     *
     * Consumed requests belong to completed sales and never hold the allowance;
     * neither do completed sales carrying direct (non-request) discounts.
     *
     * @return array{request_uuid?: string}|null
     */
    private function discountAllowanceUsage(
        Tenant $tenant,
        PosShift $shift,
        User $user,
        ?int $excludeRequestId = null,
        bool $lock = false,
    ): ?array {
        $requests = PosDiscountRequest::query()
            ->where('tenant_id', $tenant->id)
            ->where('terminal_id', $shift->terminal_id)
            ->where('requested_by', $user->id)
            ->where('status', 'approved')
            ->where(function ($query) use ($shift): void {
                $query->where('shift_id', $shift->id);
                if ($shift->opened_at !== null) {
                    // Requests predating the shift_id column fall back to the
                    // shift-open timestamp window.
                    $query->orWhere(fn ($legacy) => $legacy
                        ->whereNull('shift_id')
                        ->where('created_at', '>=', $shift->opened_at));
                }
            })
            ->where(function ($query): void {
                // Expired approvals can no longer be applied and must not hold
                // the allowance hostage.
                $query->whereNull('expires_at')
                    ->orWhere('expires_at', '>', now());
            })
            ->when($excludeRequestId !== null, fn ($query) => $query->where('id', '!=', $excludeRequestId))
            ->orderByDesc('created_at');

        if ($lock) {
            $requests->lockForUpdate();
        }

        $request = $requests->first();

        if ($request === null) {
            return null;
        }

        return ['request_uuid' => $request->uuid];
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array{0: float, 1: array<string, float>}
     */
    /**
     * Tenant-wide cap (percent of each item's line total) applied to direct
     * line and sale discounts entered by staff who hold only the
     * `pos.discount.create` grant. A per-member limit stored on the
     * membership can tighten this further but never loosen it. Null means
     * no cap is configured.
     */
    public function directItemLimitPercent(Tenant $tenant, ?User $user = null): ?float
    {
        $value = TenantSetting::query()
            ->where('tenant_id', $tenant->id)
            ->where('key', self::DISCOUNT_LIMITS_KEY)
            ->first()?->value ?? [];

        $limits = [];

        $tenantPercent = $value['item_limit_percent'] ?? null;
        if ($tenantPercent !== null) {
            $limits[] = (float) $tenantPercent;
        }

        if ($user !== null) {
            $memberPercent = TenantMembership::query()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $user->id)
                ->value('discount_limit_percent');
            if ($memberPercent !== null) {
                $limits[] = (float) $memberPercent;
            }
        }

        return $limits === [] ? null : min($limits);
    }

    /**
     * @return array{item_limit_percent: ?float}
     */
    public function updateDirectItemLimit(Tenant $tenant, User $user, ?float $percent): array
    {
        $value = [
            'item_limit_percent' => $percent === null ? null : round($percent, 2),
        ];

        $setting = TenantSetting::query()->firstOrNew([
            'tenant_id' => $tenant->id,
            'key' => self::DISCOUNT_LIMITS_KEY,
        ]);
        $before = $setting->value ?? [];
        $setting->value = $value;
        $setting->save();

        $this->audit->log(
            'pos.discount_limits.updated',
            $setting,
            null,
            $before ?: null,
            $value,
            $tenant->id,
            $user->id,
        );

        return $value;
    }

    public function calculateBasis(
        Tenant $tenant,
        ?TenantActivity $activity,
        array $items,
        string $scope = 'sale',
        ?ProductVariant $lineVariant = null,
    ): array {
        if ($items === []) {
            throw ValidationException::withMessages(['items' => ['Add at least one item before requesting a discount.']]);
        }

        $subtotal = 0.0;
        $byVariant = [];

        foreach ($items as $item) {
            $variant = ProductVariant::with(['product', 'baseUnit'])
                ->where('tenant_id', $tenant->id)
                ->where('uuid', (string) ($item['variant_id'] ?? ''))
                ->first();

            if ($variant === null || $variant->product === null) {
                throw ValidationException::withMessages(['items' => ['One of the selected products is not in this catalogue.']]);
            }
            if ($variant->status !== 'active' || $variant->product->status !== 'active') {
                throw ValidationException::withMessages(['items' => ['Only active catalogue products can be discounted.']]);
            }
            if ($activity !== null) {
                $this->activityCatalogue->assertAvailable($variant, $activity);
            }

            $quantity = (float) ($item['quantity'] ?? 0);
            if ($quantity <= 0) {
                throw ValidationException::withMessages(['items' => ['Item quantities must be greater than zero.']]);
            }

            $override = isset($item['unit_price']) && is_numeric($item['unit_price'])
                ? round((float) $item['unit_price'], 2)
                : null;
            $unitPrice = $override ?? $this->sellingPrice($variant, $activity);
            if ($unitPrice === null) {
                throw ValidationException::withMessages([
                    'items' => ["No selling price is configured for {$variant->product->name}."],
                ]);
            }

            $optionTotal = 0.0;
            foreach (($item['options'] ?? []) as $optionId) {
                $option = collect($variant->product->pos_options ?? [])->first(
                    fn ($configured): bool => is_array($configured) && ($configured['id'] ?? null) === $optionId,
                );
                if (! is_array($option) || ! is_numeric($option['price'] ?? null) || (float) $option['price'] < 0) {
                    throw ValidationException::withMessages([
                        'items' => ["The selected checkout option is unavailable for {$variant->product->name}."],
                    ]);
                }
                $optionTotal += (float) $option['price'];
            }

            $lineTotal = round($quantity * ($unitPrice + $optionTotal), 2);
            $subtotal += $lineTotal;
            $byVariant[$variant->uuid] = round(($byVariant[$variant->uuid] ?? 0) + $lineTotal, 2);
        }

        $subtotal = round($subtotal, 2);

        if ($scope === 'line') {
            if ($lineVariant === null) {
                throw ValidationException::withMessages(['variant_id' => ['Select a product line for this discount.']]);
            }
            $lineBasis = $byVariant[$lineVariant->uuid] ?? 0.0;
            if ($lineBasis <= 0) {
                throw ValidationException::withMessages(['variant_id' => ['The selected product is not in this sale.']]);
            }
            if ($lineBasis > $subtotal + 0.005) {
                throw ValidationException::withMessages(['variant_id' => ['The selected line does not belong to this sale.']]);
            }

            return [$lineBasis, $byVariant];
        }

        return [$subtotal, $byVariant];
    }

    public function policyPayload(DiscountPolicy $policy): array
    {
        return [
            'id' => $policy->uuid,
            'name' => $policy->name,
            'status' => $policy->status,
            'discount_scope' => $policy->discount_scope,
            'branch_id' => $policy->branch?->uuid,
            'branch_name' => $policy->branch?->name,
            'activity_id' => $policy->activity?->uuid,
            'activity_name' => $policy->activity?->name,
            'role_slug' => $policy->role_slug,
            'product_category_id' => $policy->productCategory?->uuid,
            'product_category_name' => $policy->productCategory?->name,
            'product_id' => $policy->product?->uuid,
            'product_name' => $policy->product?->name,
            'starts_at' => $policy->starts_at?->toIso8601String(),
            'ends_at' => $policy->ends_at?->toIso8601String(),
            'max_percent' => $policy->max_percent !== null ? (float) $policy->max_percent : null,
            'max_amount' => $policy->max_amount !== null ? (float) $policy->max_amount : null,
            'requires_approval' => (bool) $policy->requires_approval,
            'approval_threshold' => $policy->approval_threshold !== null ? (float) $policy->approval_threshold : null,
            'priority' => (int) $policy->priority,
        ];
    }

    public function requestPayload(PosDiscountRequest $request): array
    {
        return [
            'id' => $request->uuid,
            'terminal_id' => $request->terminal?->uuid,
            'activity_id' => $request->activity?->uuid,
            'activity_name' => $request->activity?->name,
            'requested_by' => $request->requester?->name,
            'sale_id' => $request->sale?->uuid,
            'scope' => $request->scope,
            'discount_type' => $request->discount_type,
            'value' => (float) $request->value,
            'basis_amount' => (float) $request->basis_amount,
            'discount_amount' => (float) $request->discount_amount,
            'approved_amount' => $request->approved_amount !== null ? (float) $request->approved_amount : null,
            'variant_id' => $request->variant?->uuid,
            'variant_name' => $request->variant?->product?->name,
            'reason' => $request->reason,
            'status' => $request->status,
            'requires_approval' => (bool) $request->requires_approval,
            'policy' => $request->policy !== null ? $request->policy->name : null,
            'approved_by' => $request->approver?->name,
            'approved_at' => $request->approved_at?->toIso8601String(),
            'rejection_reason' => $request->rejection_reason,
            'expires_at' => $request->expires_at?->toIso8601String(),
            'consumed_at' => $request->consumed_at?->toIso8601String(),
            'created_at' => $request->created_at?->toIso8601String(),
        ];
    }

    /**
     * @param  array<string, mixed>  $filters
     * @return array<int, array<string, mixed>>
     */
    public function listRequests(Tenant $tenant, User $user, array $filters = []): array
    {
        $canReview = $user->hasPermission('pos.discount.approve', $tenant->id)
            || $user->hasPermission('pos.manage', $tenant->id);

        // Expire stale pending requests so they leave the waiting queue instead
        // of lingering as un-actionable rows. Review attempts already flip the
        // status lazily via assertPending(); this keeps list views consistent.
        PosDiscountRequest::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'pending')
            ->whereNotNull('expires_at')
            ->where('expires_at', '<=', now())
            ->update(['status' => 'expired']);

        $query = PosDiscountRequest::query()
            ->where('tenant_id', $tenant->id)
            ->with(['policy', 'variant.product', 'terminal', 'activity', 'requester', 'approver', 'sale'])
            ->orderByDesc('created_at');

        if (! $canReview) {
            $query->where('requested_by', $user->id);
        }
        if (! empty($filters['status'])) {
            $query->where('status', (string) $filters['status']);
        }
        if (! empty($filters['scope'])) {
            $query->where('scope', (string) $filters['scope']);
        }
        if (! empty($filters['terminal_id'])) {
            $query->whereHas('terminal', fn ($terminal) => $terminal->where('uuid', (string) $filters['terminal_id']));
        }

        return $query->limit(100)->get()
            ->map(fn (PosDiscountRequest $request) => $this->requestPayload($request))
            ->all();
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    public function listPolicies(Tenant $tenant): array
    {
        return DiscountPolicy::query()
            ->where('tenant_id', $tenant->id)
            ->with(['branch', 'activity', 'productCategory', 'product'])
            ->orderByDesc('priority')
            ->orderBy('name')
            ->get()
            ->map(fn (DiscountPolicy $policy) => $this->policyPayload($policy))
            ->all();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function savePolicy(Tenant $tenant, User $user, array $data, ?DiscountPolicy $policy = null): DiscountPolicy
    {
        $policy ??= new DiscountPolicy(['tenant_id' => $tenant->id]);
        $policy->tenant_id = $tenant->id;

        $attributes = [
            'name' => $data['name'] ?? $policy->name,
            'status' => $data['status'] ?? $policy->status ?? 'active',
            'discount_scope' => $data['discount_scope'] ?? $policy->discount_scope ?? 'sale',
            'branch_id' => $this->resolvePolicyBranch($tenant, $data, $policy),
            'activity_id' => $this->resolvePolicyActivity($tenant, $data, $policy),
            'role_slug' => array_key_exists('role_slug', $data) ? $data['role_slug'] : $policy->role_slug,
            'product_category_id' => $this->resolvePolicyCategory($tenant, $data, $policy),
            'product_id' => $this->resolvePolicyProduct($tenant, $data, $policy),
            'starts_at' => $this->resolvePolicyDate($data, 'starts_at', $policy),
            'ends_at' => $this->resolvePolicyDate($data, 'ends_at', $policy),
            'max_percent' => array_key_exists('max_percent', $data) ? $data['max_percent'] : $policy->max_percent,
            'max_amount' => array_key_exists('max_amount', $data) ? $data['max_amount'] : $policy->max_amount,
            'requires_approval' => array_key_exists('requires_approval', $data)
                ? (bool) $data['requires_approval']
                : (bool) ($policy->requires_approval ?? true),
            'approval_threshold' => array_key_exists('approval_threshold', $data)
                ? $data['approval_threshold']
                : $policy->approval_threshold,
            'priority' => array_key_exists('priority', $data) ? (int) $data['priority'] : (int) ($policy->priority ?? 0),
        ];

        $policy->fill($attributes);
        $policy->created_by ??= $user->id;
        $policy->save();

        $this->audit->log('pos.discount_policy.saved', $policy, null, null, [
            'name' => $policy->name,
            'status' => $policy->status,
            'discount_scope' => $policy->discount_scope,
        ], $tenant->id);

        return $policy->fresh(['branch', 'activity', 'productCategory', 'product']);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolvePolicyBranch(Tenant $tenant, array $data, DiscountPolicy $policy): ?int
    {
        if (! array_key_exists('branch_id', $data)) {
            return $policy->branch_id;
        }
        if ($data['branch_id'] === null || $data['branch_id'] === '') {
            return null;
        }

        $branch = Branch::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', (string) $data['branch_id'])
            ->first();
        if ($branch === null) {
            throw ValidationException::withMessages(['branch_id' => ['Select a branch belonging to this business.']]);
        }

        return $branch->id;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolvePolicyActivity(Tenant $tenant, array $data, DiscountPolicy $policy): ?int
    {
        if (! array_key_exists('activity_id', $data)) {
            return $policy->activity_id;
        }
        if ($data['activity_id'] === null || $data['activity_id'] === '') {
            return null;
        }

        $activity = TenantActivity::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', (string) $data['activity_id'])
            ->first();
        if ($activity === null) {
            throw ValidationException::withMessages(['activity_id' => ['Select an activity belonging to this business.']]);
        }

        return $activity->id;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolvePolicyCategory(Tenant $tenant, array $data, DiscountPolicy $policy): ?int
    {
        if (! array_key_exists('product_category_id', $data)) {
            return $policy->product_category_id;
        }
        if ($data['product_category_id'] === null || $data['product_category_id'] === '') {
            return null;
        }

        $category = ProductCategory::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', (string) $data['product_category_id'])
            ->first();
        if ($category === null) {
            throw ValidationException::withMessages(['product_category_id' => ['Select a category belonging to this catalogue.']]);
        }

        return $category->id;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolvePolicyProduct(Tenant $tenant, array $data, DiscountPolicy $policy): ?int
    {
        if (! array_key_exists('product_id', $data)) {
            return $policy->product_id;
        }
        if ($data['product_id'] === null || $data['product_id'] === '') {
            return null;
        }

        $product = Product::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', (string) $data['product_id'])
            ->first();
        if ($product === null) {
            throw ValidationException::withMessages(['product_id' => ['Select a product belonging to this catalogue.']]);
        }

        return $product->id;
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function resolvePolicyDate(array $data, string $key, DiscountPolicy $policy): mixed
    {
        if (! array_key_exists($key, $data)) {
            return $policy->{$key};
        }
        if ($data[$key] === null || $data[$key] === '') {
            return null;
        }

        return $data[$key];
    }

    private function lockedRequest(Tenant $tenant, string $uuid): PosDiscountRequest
    {
        $request = PosDiscountRequest::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $uuid)
            ->with('policy')
            ->lockForUpdate()
            ->first();

        if ($request === null) {
            throw ValidationException::withMessages(['discount' => ['The discount request was not found.']]);
        }

        return $request;
    }

    private function assertPending(PosDiscountRequest $request): void
    {
        if ($request->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ['Only pending discount requests can be reviewed.']]);
        }
        if ($request->expires_at !== null && $request->expires_at->isPast()) {
            $request->update(['status' => 'expired']);

            throw ValidationException::withMessages(['status' => ['This discount request has expired.']]);
        }
    }

    private function applicablePolicy(
        Tenant $tenant,
        PosTerminal $terminal,
        ?TenantActivity $activity,
        User $user,
        string $scope,
        ?ProductVariant $variant,
    ): ?DiscountPolicy {
        $roles = $this->roleSlugs($tenant, $user);
        $categoryId = $variant?->product?->category_id;
        $productId = $variant?->product?->id;
        $now = now();

        return DiscountPolicy::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->where(fn ($query) => $query->whereNull('starts_at')->orWhere('starts_at', '<=', $now))
            ->where(fn ($query) => $query->whereNull('ends_at')->orWhere('ends_at', '>=', $now))
            ->where(function ($query) use ($terminal): void {
                $query->whereNull('branch_id');
                if ($terminal->branch_id !== null) {
                    $query->orWhere('branch_id', $terminal->branch_id);
                }
            })
            ->where(function ($query) use ($activity): void {
                $query->whereNull('activity_id');
                if ($activity !== null) {
                    $query->orWhere('activity_id', $activity->id);
                }
            })
            ->where(function ($query) use ($roles): void {
                $query->whereNull('role_slug');
                if ($roles->isNotEmpty()) {
                    $query->orWhereIn('role_slug', $roles);
                }
            })
            ->when(
                $scope === 'line',
                fn ($query) => $query->where(function ($inner) use ($categoryId, $productId): void {
                    if ($productId !== null) {
                        $inner->orWhere(fn ($product) => $product
                            ->whereNotNull('product_id')
                            ->where('product_id', $productId));
                    }
                    $inner->orWhere(function ($generic) use ($categoryId): void {
                        $generic->whereNull('product_id')->where(function ($category) use ($categoryId): void {
                            $category->whereNull('product_category_id');
                            if ($categoryId !== null) {
                                $category->orWhere('product_category_id', $categoryId);
                            }
                        });
                    });
                }),
                fn ($query) => $query->whereNull('product_category_id')->whereNull('product_id'),
            )
            ->where(fn ($query) => $query->whereNull('discount_scope')->orWhere('discount_scope', $scope))
            ->orderByDesc('priority')
            ->orderByRaw('CASE WHEN product_id IS NULL THEN 0 ELSE 1 END DESC')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * @return Collection<int, string>
     */
    private function roleSlugs(Tenant $tenant, User $user): Collection
    {
        return $user->roles()
            ->where('user_roles.tenant_id', $tenant->id)
            ->pluck('roles.slug');
    }

    private function sellingPrice(ProductVariant $variant, ?TenantActivity $activity): ?float
    {
        if ($activity !== null) {
            $override = $this->activityCatalogue->sellingPriceOverride($variant, $activity);
            if ($override !== null) {
                return $override;
            }
        }

        foreach (['retail_price', 'selling_price', 'unit_price', 'price'] as $key) {
            $raw = $variant->attributes[$key] ?? null;
            if (is_numeric($raw) && is_finite((float) $raw) && (float) $raw > 0) {
                return round((float) $raw, 2);
            }
        }

        return null;
    }
}
