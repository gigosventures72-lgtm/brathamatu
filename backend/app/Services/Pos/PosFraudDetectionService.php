<?php

namespace App\Services\Pos;

use App\Models\PosDiscountRequest;
use App\Models\PosFraudIncident;
use App\Models\PosReturn;
use App\Models\PosSale;
use App\Models\PosShift;
use App\Models\PosTerminal;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Notifications\NotificationService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * POS fraud detection engine.
 *
 * Entry points (afterSale / afterReturn / afterDiscountRequest /
 * afterShiftClose / afterOperatingHoursBlock) are invoked after the
 * underlying transaction commits, so incident recording and admin
 * notifications can never roll back a completed till operation.
 *
 * Every rule produces a deduplicated incident: repeat occurrences bump
 * occurrence_count/last_seen_at instead of creating noise, and admins are
 * notified only when an incident is first created or its severity
 * escalates.
 */
final class PosFraudDetectionService
{
    private const SEVERITY_RANK = ['low' => 0, 'medium' => 1, 'high' => 2, 'critical' => 3];

    private const ADMIN_ROLE_SLUGS = ['business-owner', 'business-admin', 'pos-manager'];

    /** Rule catalogue — surfaced to the admin UI as human labels. */
    public const RULES = [
        'manual_price_override' => 'Manual price override',
        'discount_anomaly' => 'Unusual discount on sale',
        'high_value_cash_sale' => 'High-value cash sale',
        'unidentified_large_sale' => 'Large sale without customer',
        'bulk_quantity_sale' => 'Bulk quantity sale',
        'refund_method_mismatch' => 'Refund method mismatch',
        'large_refund' => 'Large refund',
        'excessive_returns' => 'Excessive returns by cashier',
        'same_day_full_return' => 'Same-day full return',
        'self_approved_discount' => 'Self-approved discount',
        'large_discount' => 'Large approved discount',
        'repeated_discounting' => 'Repeated discounting pattern',
        'cash_shortage' => 'Cash drawer shortage',
        'cash_overage' => 'Cash drawer overage',
        'repeated_cash_shortages' => 'Repeated cash shortages',
        'after_hours_attempt' => 'POS use outside operating hours',
    ];

    /** Human-facing alert names shown in admin notifications, per rule. */
    private const ALERT_LABELS = [
        'manual_price_override' => 'POS Price Override Alert',
        'discount_anomaly' => 'POS Discount Alert',
        'high_value_cash_sale' => 'POS High-Value Sale Alert',
        'unidentified_large_sale' => 'POS Unidentified Sale Alert',
        'bulk_quantity_sale' => 'POS Bulk Sale Alert',
        'refund_method_mismatch' => 'POS Refund Method Alert',
        'large_refund' => 'POS Large Refund Alert',
        'excessive_returns' => 'POS Excessive Returns Alert',
        'same_day_full_return' => 'POS Same-Day Return Alert',
        'self_approved_discount' => 'POS Discount Approval Alert',
        'large_discount' => 'POS Large Discount Alert',
        'repeated_discounting' => 'POS Discount Pattern Alert',
        'cash_shortage' => 'POS Shortage Alert',
        'cash_overage' => 'POS Overage Alert',
        'repeated_cash_shortages' => 'POS Repeated Shortage Alert',
        'after_hours_attempt' => 'POS Hours Violation Alert',
    ];

    // Thresholds (KES unless noted). Chosen conservatively so routine trade
    // does not page admins; tune here as tenants grow.
    private const HIGH_VALUE_CASH_MEDIUM = 50_000.0;

    private const HIGH_VALUE_CASH_HIGH = 200_000.0;

    private const UNIDENTIFIED_SALE_THRESHOLD = 20_000.0;

    private const DISCOUNT_MEDIUM_PCT = 20.0;

    private const DISCOUNT_HIGH_PCT = 40.0;

    private const BULK_QUANTITY = 1_000.0;

    private const LARGE_REFUND_MEDIUM = 20_000.0;

    private const LARGE_REFUND_HIGH = 50_000.0;

    private const RETURN_WINDOW_HOURS = 24;

    private const EXCESSIVE_RETURNS_MEDIUM = 3;

    private const EXCESSIVE_RETURNS_HIGH = 6;

    private const OVERRIDE_ITEMS_MEDIUM = 3;

    private const LARGE_DISCOUNT_AMOUNT = 20_000.0;

    private const REPEATED_DISCOUNT_COUNT = 3;

    private const REPEATED_DISCOUNT_TOTAL = 30_000.0;

    private const CASH_SHORTAGE_MEDIUM = 500.0;

    private const CASH_SHORTAGE_HIGH = 2_000.0;

    private const CASH_SHORTAGE_HIGH_PCT = 0.02;

    private const CASH_OVERAGE_LOW = 500.0;

    private const REPEATED_SHORTAGE_COUNT = 2;

    private const REPEATED_SHORTAGE_WINDOW_DAYS = 7;

    public function __construct(
        private readonly NotificationService $notifications,
    ) {}

    public function afterSale(PosSale $sale): void
    {
        $sale->loadMissing(['items', 'user', 'terminal', 'customer', 'discountRequest']);
        $tenant = $sale->tenant;
        if ($tenant === null) {
            return;
        }

        $total = (float) $sale->total_amount;
        $subtotal = (float) $sale->subtotal;
        $discount = (float) $sale->discount_amount;
        $references = $this->references('sale', $sale->reference, $sale->uuid);

        // Manual price overrides on sale lines.
        $overridden = $sale->items->filter(fn ($item) => (bool) $item->price_overridden);
        if ($overridden->isNotEmpty()) {
            $this->record(
                $tenant,
                'manual_price_override',
                $overridden->count() >= self::OVERRIDE_ITEMS_MEDIUM ? 'medium' : 'low',
                'Manual price override on sale '.$sale->reference,
                $overridden->count().' line(s) sold at a manually overridden price.',
                [
                    'overridden_items' => $overridden->take(10)->map(fn ($item) => [
                        'product' => $item->product_name,
                        'sku' => $item->sku,
                        'quantity' => (float) $item->quantity,
                        'unit_price' => (float) $item->unit_price,
                    ])->values()->all(),
                ],
                $sale->user,
                $sale->terminal,
                $references,
                'manual_price_override:'.$sale->uuid,
            );
        }

        // Discount sized against the pre-discount subtotal.
        if ($discount > 0 && $subtotal > 0) {
            $pct = ($discount / $subtotal) * 100;
            if ($pct >= self::DISCOUNT_HIGH_PCT) {
                $severity = 'high';
            } elseif ($pct >= self::DISCOUNT_MEDIUM_PCT) {
                $severity = 'medium';
            } else {
                $severity = null;
            }

            if ($severity !== null) {
                $this->record(
                    $tenant,
                    'discount_anomaly',
                    $severity,
                    'Large discount on sale '.$sale->reference,
                    sprintf('Discount of KES %s (%.1f%% of subtotal) applied to sale %s.',
                        number_format($discount, 2), $pct, $sale->reference),
                    [
                        'discount_amount' => $discount,
                        'subtotal' => $subtotal,
                        'discount_percent' => round($pct, 2),
                        'total_amount' => $total,
                        'discount_request' => $sale->discount_request_id,
                    ],
                    $sale->user,
                    $sale->terminal,
                    $sale->discountRequest !== null
                        ? $references + ['discount_request' => ['uuid' => $sale->discountRequest->uuid]]
                        : $references,
                    'discount_anomaly:'.$sale->uuid,
                );
            }
        }

        // High-value cash takings — the classic till-skimming exposure.
        $method = (string) ($sale->payment_method ?? '');
        if ($method === 'cash' && $total >= self::HIGH_VALUE_CASH_MEDIUM) {
            $this->record(
                $tenant,
                'high_value_cash_sale',
                $total >= self::HIGH_VALUE_CASH_HIGH ? 'high' : 'medium',
                'High-value cash sale '.$sale->reference,
                sprintf('Cash sale of KES %s completed on %s.', number_format($total, 2), $sale->terminal?->name ?? 'a terminal'),
                ['total_amount' => $total, 'payment_method' => $method, 'cash_tendered' => $sale->cash_tendered !== null ? (float) $sale->cash_tendered : null],
                $sale->user,
                $sale->terminal,
                $references,
                'high_value_cash_sale:'.$sale->uuid,
            );
        }

        // Big walk-in sale with no customer record — harder to trace later.
        if ($sale->customer_id === null && $total >= self::UNIDENTIFIED_SALE_THRESHOLD) {
            $this->record(
                $tenant,
                'unidentified_large_sale',
                'low',
                'Large sale without a customer record',
                sprintf('Sale %s for KES %s has no linked customer.', $sale->reference, number_format($total, 2)),
                ['total_amount' => $total],
                $sale->user,
                $sale->terminal,
                $references,
                'unidentified_large_sale:'.$sale->uuid,
            );
        }

        // Single line with an extreme quantity.
        $maxQty = (float) $sale->items->max('quantity');
        if ($maxQty >= self::BULK_QUANTITY) {
            $this->record(
                $tenant,
                'bulk_quantity_sale',
                'low',
                'Bulk quantity on sale '.$sale->reference,
                sprintf('A single line on sale %s has quantity %s.', $sale->reference, rtrim(rtrim(number_format($maxQty, 3), '0'), '.')),
                ['max_line_quantity' => $maxQty],
                $sale->user,
                $sale->terminal,
                $references,
                'bulk_quantity_sale:'.$sale->uuid,
            );
        }
    }

    public function afterReturn(PosReturn $return): void
    {
        $return->loadMissing(['sale.items', 'user', 'sale.user', 'sale.terminal']);
        $tenant = $return->tenant;
        $sale = $return->sale;
        if ($tenant === null || $sale === null) {
            return;
        }

        $total = (float) $return->total_amount;
        $references = $this->references('return', $return->reference, $return->uuid)
            + $this->references('sale', $sale->reference, $sale->uuid);

        // Cash refund against a non-cash original tender — classic skim:
        // customer was paid digitally but the drawer "refunded" cash.
        $refundMethod = strtolower((string) ($return->refund_method ?? ''));
        $saleMethod = strtolower((string) ($sale->payment_method ?? ''));
        $digitalMethods = ['mpesa', 'card', 'bank', 'mobile', 'ussd', 'airtel', 'equitel'];
        if ($refundMethod === 'cash' && in_array($saleMethod, $digitalMethods, true)) {
            $this->record(
                $tenant,
                'refund_method_mismatch',
                'high',
                'Cash refund against '.$saleMethod.' sale',
                sprintf('Return %s refunded KES %s in cash although sale %s was paid via %s.',
                    $return->reference, number_format($total, 2), $sale->reference, strtoupper($saleMethod)),
                [
                    'refund_method' => $return->refund_method,
                    'sale_payment_method' => $sale->payment_method,
                    'refund_amount' => $total,
                ],
                $return->user,
                $sale->terminal,
                $references,
                'refund_method_mismatch:'.$return->uuid,
            );
        }

        if ($total >= self::LARGE_REFUND_MEDIUM) {
            $this->record(
                $tenant,
                'large_refund',
                $total >= self::LARGE_REFUND_HIGH ? 'high' : 'medium',
                'Large refund '.$return->reference,
                sprintf('Return %s refunded KES %s.', $return->reference, number_format($total, 2)),
                ['refund_amount' => $total, 'reason' => $return->reason],
                $return->user,
                $sale->terminal,
                $references,
                'large_refund:'.$return->uuid,
            );
        }

        // Same cashier returning the entire sale within a day.
        if ($return->user_id !== null && $return->user_id === $sale->user_id
            && $return->created_at !== null && $sale->created_at !== null
            && $return->created_at->diffInHours($sale->created_at) <= self::RETURN_WINDOW_HOURS
            && $this->isFullReturn($return, $sale)) {
            $this->record(
                $tenant,
                'same_day_full_return',
                'medium',
                'Same-day full return by the selling cashier',
                sprintf('Cashier processed return %s covering the full value of sale %s within %d hours.',
                    $return->reference, $sale->reference, self::RETURN_WINDOW_HOURS),
                ['refund_amount' => $total, 'sale_reference' => $sale->reference],
                $return->user,
                $sale->terminal,
                $references,
                'same_day_full_return:'.$return->uuid,
            );
        }

        // Rolling 24h return count per cashier.
        if ($return->user_id !== null) {
            $count = PosReturn::query()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $return->user_id)
                ->where('status', 'completed')
                ->where('created_at', '>=', Carbon::now()->subHours(self::RETURN_WINDOW_HOURS))
                ->count();

            if ($count >= self::EXCESSIVE_RETURNS_MEDIUM) {
                $this->record(
                    $tenant,
                    'excessive_returns',
                    $count >= self::EXCESSIVE_RETURNS_HIGH ? 'high' : 'medium',
                    'Cashier processed '.$count.' returns in 24 hours',
                    sprintf('%s has completed %d returns in the last %d hours — review for refund abuse.',
                        $return->user?->name ?? 'A cashier', $count, self::RETURN_WINDOW_HOURS),
                    [
                        'returns_last_24h' => $count,
                        'latest_return' => $return->reference,
                        'latest_amount' => $total,
                    ],
                    $return->user,
                    $sale->terminal,
                    $references,
                    'excessive_returns:'.$return->user_id.':'.Carbon::now()->toDateString(),
                );
            }
        }
    }

    /**
     * Called when a discount request reaches `approved` — either auto-approved
     * at creation or approved by a manager.
     */
    public function afterDiscountRequest(PosDiscountRequest $request): void
    {
        if ($request->status !== 'approved') {
            return;
        }

        $tenant = $request->tenant;
        if ($tenant === null) {
            return;
        }

        $request->loadMissing(['requester', 'approver', 'terminal']);
        $amount = (float) ($request->approved_amount ?? $request->discount_amount);
        $references = $this->references('discount_request', null, $request->uuid);

        // A request that required approval being approved by its own requester.
        if ($request->requires_approval
            && $request->requested_by !== null
            && $request->approved_by !== null
            && $request->requested_by === $request->approved_by) {
            $this->record(
                $tenant,
                'self_approved_discount',
                'high',
                'Discount self-approved by requester',
                sprintf('Discount request %s (KES %s) was approved by the same user who requested it.',
                    $request->uuid, number_format($amount, 2)),
                [
                    'discount_amount' => $amount,
                    'discount_type' => $request->discount_type,
                    'value' => $request->value !== null ? (float) $request->value : null,
                    'scope' => $request->scope,
                ],
                $request->requester,
                $request->terminal,
                $references,
                'self_approved_discount:'.$request->uuid,
            );
        }

        if ($amount >= self::LARGE_DISCOUNT_AMOUNT) {
            $this->record(
                $tenant,
                'large_discount',
                'medium',
                'Large approved discount of KES '.number_format($amount, 2),
                sprintf('Discount request approved for KES %s (%s %s).',
                    number_format($amount, 2), $request->discount_type, $request->value !== null ? (string) $request->value : ''),
                [
                    'approved_amount' => $amount,
                    'discount_type' => $request->discount_type,
                    'value' => $request->value !== null ? (float) $request->value : null,
                    'scope' => $request->scope,
                    'reason' => $request->reason,
                ],
                $request->requester,
                $request->terminal,
                $references,
                'large_discount:'.$request->uuid,
            );
        }

        // Rolling 24h approved-discount activity per requester.
        if ($request->requested_by !== null) {
            $stats = PosDiscountRequest::query()
                ->where('tenant_id', $tenant->id)
                ->where('requested_by', $request->requested_by)
                ->where('status', 'approved')
                ->where('created_at', '>=', Carbon::now()->subHours(self::RETURN_WINDOW_HOURS))
                ->selectRaw('COUNT(*) as cnt, COALESCE(SUM(COALESCE(approved_amount, discount_amount)), 0) as total')
                ->first();

            $count = (int) ($stats->cnt ?? 0);
            $dayTotal = (float) ($stats->total ?? 0);

            if ($count >= self::REPEATED_DISCOUNT_COUNT || $dayTotal >= self::REPEATED_DISCOUNT_TOTAL) {
                $this->record(
                    $tenant,
                    'repeated_discounting',
                    $dayTotal >= self::REPEATED_DISCOUNT_TOTAL ? 'high' : 'medium',
                    'Repeated discount approvals for '.$request->requester?->name,
                    sprintf('%s has had %d discounts approved totalling KES %s in the last %d hours.',
                        $request->requester?->name ?? 'A staff member',
                        $count, number_format($dayTotal, 2), self::RETURN_WINDOW_HOURS),
                    [
                        'approved_count_24h' => $count,
                        'approved_total_24h' => $dayTotal,
                        'latest_request' => $request->uuid,
                    ],
                    $request->requester,
                    $request->terminal,
                    $references,
                    'repeated_discounting:'.$request->requested_by.':'.Carbon::now()->toDateString(),
                );
            }
        }
    }

    public function afterShiftClose(PosShift $shift): void
    {
        $tenant = $shift->tenant;
        if ($tenant === null) {
            return;
        }

        $shift->loadMissing(['terminal', 'closedBy']);
        $variance = $shift->cash_variance !== null ? (float) $shift->cash_variance : null;
        $expected = (float) ($shift->expected_cash ?? 0);

        if ($variance === null) {
            return;
        }

        $references = $this->references('shift', null, $shift->uuid);
        $actor = $shift->closedBy;

        if ($variance < 0) {
            $shortage = abs($variance);
            $severity = ($shortage >= self::CASH_SHORTAGE_HIGH
                || ($expected > 0 && $shortage / $expected >= self::CASH_SHORTAGE_HIGH_PCT))
                ? 'high'
                : 'medium';

            if ($shortage >= self::CASH_SHORTAGE_MEDIUM) {
                $this->record(
                    $tenant,
                    'cash_shortage',
                    $severity,
                    'Cash drawer shortage of KES '.number_format($shortage, 2),
                    sprintf('Shift on %s closed KES %s short (expected KES %s, counted KES %s).',
                        $shift->terminal?->name ?? 'a terminal',
                        number_format($shortage, 2),
                        number_format($expected, 2),
                        number_format((float) $shift->actual_cash, 2)),
                    [
                        'expected_cash' => $expected,
                        'actual_cash' => $shift->actual_cash !== null ? (float) $shift->actual_cash : null,
                        'cash_variance' => $variance,
                        'shortage_amount' => $shortage,
                    ],
                    $actor,
                    $shift->terminal,
                    $references,
                    'cash_shortage:'.$shift->uuid,
                );
            }

            // Escalate when the same person keeps closing short.
            if ($shift->closed_by !== null) {
                $shortCloses = PosShift::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('closed_by', $shift->closed_by)
                    ->where('status', 'in', ['closed', 'reconciled'])
                    ->where('closed_at', '>=', Carbon::now()->subDays(self::REPEATED_SHORTAGE_WINDOW_DAYS))
                    ->where('cash_variance', '<', -self::CASH_SHORTAGE_MEDIUM)
                    ->count();

                if ($shortCloses >= self::REPEATED_SHORTAGE_COUNT) {
                    $this->record(
                        $tenant,
                        'repeated_cash_shortages',
                        'high',
                        'Repeated cash shortages by '.$actor?->name,
                        sprintf('%s has closed %d shifts with cash shortages in the last %d days.',
                            $actor?->name ?? 'A staff member', $shortCloses, self::REPEATED_SHORTAGE_WINDOW_DAYS),
                        [
                            'short_shifts_last_7d' => $shortCloses,
                            'latest_shift' => $shift->uuid,
                            'latest_variance' => $variance,
                        ],
                        $actor,
                        $shift->terminal,
                        $references,
                        'repeated_cash_shortages:'.$shift->closed_by.':'.Carbon::now()->toDateString(),
                    );
                }
            }
        } elseif ($variance > self::CASH_OVERAGE_LOW) {
            $this->record(
                $tenant,
                'cash_overage',
                'low',
                'Cash drawer overage of KES '.number_format($variance, 2),
                sprintf('Shift on %s counted KES %s more than expected — could be an error or unrecorded takings.',
                    $shift->terminal?->name ?? 'a terminal', number_format($variance, 2)),
                [
                    'expected_cash' => $expected,
                    'actual_cash' => $shift->actual_cash !== null ? (float) $shift->actual_cash : null,
                    'cash_variance' => $variance,
                ],
                $actor,
                $shift->terminal,
                $references,
                'cash_overage:'.$shift->uuid,
            );
        }
    }

    /**
     * POS use attempted while outside configured operating hours.
     */
    public function afterOperatingHoursBlock(
        Tenant $tenant,
        string $action,
        ?User $actor,
        ?PosTerminal $terminal,
        string $message,
    ): void {
        $this->record(
            $tenant,
            'after_hours_attempt',
            'medium',
            'POS access attempted outside operating hours',
            sprintf('%s tried to %s on %s while the POS was closed (%s).',
                $actor?->name ?? 'A staff member',
                $action,
                $terminal?->name ?? 'a terminal',
                $message),
            ['action' => $action, 'blocked_message' => $message],
            $actor,
            $terminal,
            [],
            'after_hours_attempt:'.$tenant->id.':'.Carbon::now()->toDateString(),
        );
    }

    /**
     * Record (or increment) a fraud incident and alert admins when warranted.
     *
     * @param  array<string, mixed>  $details
     * @param  array<string, mixed>  $references
     */
    private function record(
        Tenant $tenant,
        string $rule,
        string $severity,
        string $title,
        ?string $summary,
        array $details,
        ?User $actor,
        ?PosTerminal $terminal,
        array $references,
        string $dedupeKey,
    ): void {
        $incident = PosFraudIncident::query()
            ->where('tenant_id', $tenant->id)
            ->where('dedupe_key', $dedupeKey)
            ->first();

        $now = now();

        if ($incident !== null) {
            $escalated = self::SEVERITY_RANK[$severity] > self::SEVERITY_RANK[$incident->severity];
            $incident->update([
                'occurrence_count' => $incident->occurrence_count + 1,
                'last_seen_at' => $now,
                'severity' => $escalated ? $severity : $incident->severity,
                'status' => in_array($incident->status, ['resolved', 'dismissed'], true) && $escalated
                    ? 'open'
                    : $incident->status,
            ]);

            if ($escalated) {
                $this->notifyAdmins($incident->fresh(), true);
            }

            return;
        }

        $incident = PosFraudIncident::create([
            'tenant_id' => $tenant->id,
            'rule_key' => $rule,
            'severity' => $severity,
            'status' => 'open',
            'title' => $title,
            'summary' => $summary,
            'details' => $details ?: null,
            'references' => $references ?: null,
            'actor_user_id' => $actor?->id,
            'terminal_id' => $terminal?->id,
            'occurrence_count' => 1,
            'first_seen_at' => $now,
            'last_seen_at' => $now,
            'dedupe_key' => $dedupeKey,
        ]);

        // Low-severity signals are recorded silently; medium+ alerts admins.
        if (self::SEVERITY_RANK[$severity] >= self::SEVERITY_RANK['medium']) {
            $this->notifyAdmins($incident, false);
        }
    }

    private function notifyAdmins(PosFraudIncident $incident, bool $escalation): void
    {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $incident->tenant_id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $incident->tenant_id)
                ->whereIn('roles.slug', self::ADMIN_ROLE_SLUGS))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $severityLabel = strtoupper($incident->severity);
        $actorName = $incident->actor?->name ?? 'Unknown staff member';
        $prefix = $escalation ? '[Escalated] ' : '';
        $alertLabel = self::ALERT_LABELS[$incident->rule_key] ?? 'POS Suspicious Activity Alert';

        $this->notifications->notify(
            $admins,
            'pos_fraud',
            $prefix.$alertLabel.' — '.$severityLabel.': '.$incident->title,
            $incident->summary,
            [
                'event' => 'pos_fraud_incident',
                'incident_id' => $incident->uuid,
                'rule_key' => $incident->rule_key,
                'severity' => $incident->severity,
                'status' => $incident->status,
                'actor' => $actorName,
                'occurrence_count' => $incident->occurrence_count,
                'references' => $incident->references ?? [],
            ],
            $incident->tenant_id,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function references(string $type, ?string $reference, ?string $uuid): array
    {
        return [$type => array_filter(['reference' => $reference, 'uuid' => $uuid])];
    }

    private function isFullReturn(PosReturn $return, PosSale $sale): bool
    {
        $returnedQty = DB::table('pos_return_items')
            ->join('pos_returns', 'pos_returns.id', '=', 'pos_return_items.return_id')
            ->where('pos_returns.sale_id', $sale->id)
            ->where('pos_returns.status', 'completed')
            ->groupBy('pos_return_items.sale_item_id')
            ->selectRaw('pos_return_items.sale_item_id, SUM(pos_return_items.quantity) as qty')
            ->pluck('qty', 'sale_item_id');

        return $sale->items->every(function ($item) use ($returnedQty): bool {
            return (float) ($returnedQty[$item->id] ?? 0) >= (float) $item->quantity;
        });
    }
}
