<?php

namespace App\Services\Finance;

use App\Models\Tenant;
use Illuminate\Support\Facades\DB;

/**
 * Per-tenant platform billing position: money collected from the tenant
 * (stocktake deposits and balances) versus what is still owed.
 */
final class TenantBillingService
{
    /**
     * Billing summaries keyed by tenant id for a collection of tenants,
     * computed with a fixed number of queries regardless of tenant count.
     *
     * @param  iterable<int, Tenant>  $tenants
     * @return array<int, array{collected: float, outstanding: float, in_transit: float, account_state: string, label: string, detail: string}>
     */
    public function summaries(iterable $tenants): array
    {
        $tenants = collect($tenants);
        $ids = $tenants->pluck('id')->filter()->values()->all();

        if ($ids === []) {
            return [];
        }

        $depositOutstanding = DB::table('stocktake_deposits as d')
            ->join('stocktake_jobs as j', 'j.id', '=', 'd.job_id')
            ->whereIn('j.tenant_id', $ids)
            ->whereIn('j.status', ['awaiting_deposit', 'deposit_pending_verification'])
            ->whereNotIn('d.status', ['paid', 'waived'])
            ->groupBy('j.tenant_id')
            ->selectRaw('j.tenant_id, SUM(CASE WHEN d.amount - d.paid_amount > 0 THEN d.amount - d.paid_amount ELSE 0 END) as outstanding')
            ->pluck('outstanding', 'tenant_id');

        $balanceOutstanding = DB::table('stocktake_job_quotes as q')
            ->join('stocktake_jobs as j', 'j.id', '=', 'q.job_id')
            ->whereIn('j.tenant_id', $ids)
            ->where('q.status', 'accepted')
            ->whereIn('j.status', ['awaiting_balance_payment', 'payment_pending_verification'])
            ->where('q.balance_due', '>', 0)
            ->groupBy('j.tenant_id')
            ->selectRaw('j.tenant_id, SUM(q.balance_due) as outstanding')
            ->pluck('outstanding', 'tenant_id');

        $collected = DB::table('payments')
            ->whereIn('tenant_id', $ids)
            ->where('status', 'succeeded')
            ->groupBy('tenant_id')
            ->selectRaw('tenant_id, SUM(amount) as total')
            ->pluck('total', 'tenant_id');

        $refunded = DB::table('refunds')
            ->whereIn('tenant_id', $ids)
            ->where('status', 'completed')
            ->groupBy('tenant_id')
            ->selectRaw('tenant_id, SUM(amount) as total')
            ->pluck('total', 'tenant_id');

        $inTransit = DB::table('payments')
            ->whereIn('tenant_id', $ids)
            ->whereIn('status', ['pending', 'processing'])
            ->groupBy('tenant_id')
            ->selectRaw('tenant_id, SUM(amount) as total')
            ->pluck('total', 'tenant_id');

        $summaries = [];
        foreach ($tenants as $tenant) {
            $outstanding = round(
                (float) ($depositOutstanding[$tenant->id] ?? 0)
                + (float) ($balanceOutstanding[$tenant->id] ?? 0),
                2,
            );
            $grossCollected = round((float) ($collected[$tenant->id] ?? 0), 2);
            $netCollected = round(max(0, $grossCollected - (float) ($refunded[$tenant->id] ?? 0)), 2);
            $transit = round((float) ($inTransit[$tenant->id] ?? 0), 2);

            $summaries[$tenant->id] = $this->shape($netCollected, $outstanding, $transit);
        }

        return $summaries;
    }

    /**
     * @return array{collected: float, outstanding: float, in_transit: float, account_state: string, label: string, detail: string}
     */
    public function summary(Tenant $tenant): array
    {
        return $this->summaries([$tenant])[$tenant->id] ?? $this->shape(0, 0, 0);
    }

    /**
     * @return array{collected: float, outstanding: float, in_transit: float, account_state: string, label: string, detail: string}
     */
    private function shape(float $collected, float $outstanding, float $inTransit): array
    {
        if ($outstanding > 0.004) {
            return [
                'collected' => $collected,
                'outstanding' => $outstanding,
                'in_transit' => $inTransit,
                'account_state' => 'owing',
                'label' => 'Amount due',
                'detail' => 'The tenant has unpaid deposits or job balances.',
            ];
        }

        if ($inTransit > 0.004) {
            return [
                'collected' => $collected,
                'outstanding' => 0.0,
                'in_transit' => $inTransit,
                'account_state' => 'pending',
                'label' => 'Payment in transit',
                'detail' => 'A payment is awaiting provider confirmation or verification.',
            ];
        }

        if ($collected > 0.004) {
            return [
                'collected' => $collected,
                'outstanding' => 0.0,
                'in_transit' => 0.0,
                'account_state' => 'settled',
                'label' => 'Paid up',
                'detail' => 'All billed amounts have been collected; nothing is owed.',
            ];
        }

        return [
            'collected' => 0.0,
            'outstanding' => 0.0,
            'in_transit' => 0.0,
            'account_state' => 'none',
            'label' => 'No payments',
            'detail' => 'No platform payments have been recorded for this tenant yet.',
        ];
    }
}
