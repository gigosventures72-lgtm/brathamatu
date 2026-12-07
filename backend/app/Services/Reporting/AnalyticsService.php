<?php

namespace App\Services\Reporting;

use App\Models\Tenant;
use App\Models\User;
use App\Services\Capabilities\EntitlementService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

final class AnalyticsService
{
    public function __construct(private readonly EntitlementService $entitlements) {}

    /**
     * Tenant-facing analytics overview: KPIs, trends and deterministic insights.
     *
     * @return array<string, mixed>
     */
    public function tenantOverview(Tenant $tenant, ?User $user = null): array
    {
        $stockValue = (float) DB::table('inventory_balances as b')
            ->join('product_variants as v', 'v.id', '=', 'b.variant_id')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('b.tenant_id', $tenant->id)
            ->selectRaw('COALESCE(SUM(b.quantity * COALESCE(p.cost_price, 0)), 0) as value')
            ->value('value');

        $products = DB::table('products')->where('tenant_id', $tenant->id)->where('status', 'active')->count();

        $hasPos = $this->entitlements->isGranted($tenant, 'pos.sales');
        $hasStocktaking = $tenant->hasRequestedModule('stocktaking');

        $jobs = $hasStocktaking
            ? DB::table('stocktake_jobs')
                ->where('tenant_id', $tenant->id)
                ->selectRaw('COUNT(*) as total')
                ->selectRaw("SUM(CASE WHEN status IN ('completed','closed') THEN 1 ELSE 0 END) as completed")
                ->selectRaw("SUM(CASE WHEN status IN ('completed','closed','cancelled') THEN 0 ELSE 1 END) as active")
                ->first()
            : null;

        $sales30 = $hasPos
            ? DB::table('pos_sales')
                ->where('tenant_id', $tenant->id)
                ->where('created_at', '>=', now()->subDays(30))
                ->whereNotIn('status', ['voided', 'refunded'])
                ->selectRaw('COUNT(*) as count, COALESCE(SUM(total_amount), 0) as gross')
                ->first()
            : null;

        $openDisputes = $hasStocktaking
            ? DB::table('discrepancies')
                ->where('tenant_id', $tenant->id)
                ->where('status', 'open')
                ->count()
            : 0;

        $openTickets = DB::table('support_tickets')
            ->where('tenant_id', $tenant->id)
            ->whereNotIn('status', ['resolved', 'closed'])
            ->count();

        $unread = $user ? DB::table('notifications')->where('user_id', $user->id)->whereNull('read_at')->count() : 0;

        $salesSeries = $hasPos
            ? $this->dailySeries('pos_sales', 'total_amount', $tenant->id, 14, ['voided', 'refunded'])
            : [];
        $jobSeries = $hasStocktaking
            ? $this->dailySeries('stocktake_jobs', null, $tenant->id, 14)
            : [];

        $topProducts = DB::table('inventory_balances as b')
            ->join('product_variants as v', 'v.id', '=', 'b.variant_id')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('b.tenant_id', $tenant->id)
            ->groupBy('p.name')
            ->orderByRaw('SUM(b.quantity * COALESCE(p.cost_price, 0)) DESC')
            ->limit(5)
            ->get([DB::raw('p.name as label'), DB::raw('COALESCE(SUM(b.quantity * COALESCE(p.cost_price, 0)), 0) as value')]);

        $kpis = [
            ['key' => 'stock_value', 'label' => 'Stock value', 'value' => round($stockValue, 2), 'format' => 'money', 'hint' => 'Balances × cost price'],
            ['key' => 'active_products', 'label' => 'Active products', 'value' => $products, 'format' => 'number', 'hint' => 'Catalogue items'],
        ];

        if ($hasStocktaking) {
            $kpis[] = ['key' => 'active_jobs', 'label' => 'Active stock-takes', 'value' => (int) ($jobs->active ?? 0), 'format' => 'number', 'hint' => (int) ($jobs->completed ?? 0).' completed to date'];
        }

        if ($hasPos) {
            $kpis[] = [
                'key' => 'sales_30d',
                'label' => 'POS sales (30d)',
                'value' => round((float) ($sales30->gross ?? 0), 2),
                'format' => 'money',
                'hint' => (int) ($sales30->count ?? 0).' receipts',
            ];
        }

        if ($hasStocktaking) {
            $kpis[] = ['key' => 'open_disputes', 'label' => 'Open discrepancies', 'value' => $openDisputes, 'format' => 'number', 'hint' => 'Awaiting investigation'];
        }

        $kpis = array_merge($kpis, [
            ['key' => 'open_tickets', 'label' => 'Open support tickets', 'value' => $openTickets, 'format' => 'number', 'hint' => 'Not resolved or closed'],
            ['key' => 'unread_notifications', 'label' => 'Unread notifications', 'value' => $unread, 'format' => 'number', 'hint' => 'For your account'],
        ]);

        $series = [];
        if ($hasPos) {
            $series[] = ['key' => 'sales', 'label' => 'POS sales', 'format' => 'money', 'points' => $salesSeries];
        }
        if ($hasStocktaking) {
            $series[] = ['key' => 'jobs', 'label' => 'Stock-take activity', 'format' => 'number', 'points' => $jobSeries];
        }

        return $this->payload('tenant', $tenant->name, $user, $kpis, $series, [
            ['key' => 'stock_value_by_product', 'label' => 'Top stock positions', 'format' => 'money', 'items' => $topProducts->map(fn ($row) => ['label' => $row->label, 'value' => round((float) $row->value, 2)])->all()],
        ], $this->tenantInsights(
            $stockValue,
            $openDisputes,
            $openTickets,
            $hasPos ? (float) ($sales30->gross ?? 0) : null,
            $hasPos,
            $hasStocktaking,
        ));
    }

    /**
     * Platform-facing analytics overview.
     *
     * @return array<string, mixed>
     */
    public function platformOverview(?User $user = null): array
    {
        $tenants = DB::table('tenants')
            ->selectRaw('COUNT(*) as total')
            ->selectRaw("SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as active")
            ->first();

        $jobs = DB::table('stocktake_jobs')
            ->selectRaw('COUNT(*) as total')
            ->selectRaw("SUM(CASE WHEN status IN ('completed','closed') THEN 1 ELSE 0 END) as completed")
            ->selectRaw("SUM(CASE WHEN status IN ('completed','closed','cancelled') THEN 0 ELSE 1 END) as active")
            ->first();

        $revenue30 = DB::table('payments')
            ->where('created_at', '>=', now()->subDays(30))
            ->whereIn('status', ['succeeded', 'paid', 'completed', 'verified'])
            ->sum('amount');

        $openTickets = DB::table('support_tickets')->whereNotIn('status', ['resolved', 'closed'])->count();
        $overdueTickets = DB::table('support_tickets')
            ->whereNull('first_response_at')
            ->whereNotIn('status', ['resolved', 'closed'])
            ->where('sla_due_at', '<', now())
            ->count();

        $unread = $user ? DB::table('notifications')->where('user_id', $user->id)->whereNull('read_at')->count() : 0;

        $revenueSeries = DB::table('payments')
            ->where('created_at', '>=', now()->subDays(14)->startOfDay())
            ->whereIn('status', ['succeeded', 'paid', 'completed', 'verified'])
            ->selectRaw('DATE(created_at) as day, COALESCE(SUM(amount), 0) as value')
            ->groupBy('day')
            ->orderBy('day')
            ->get()
            ->keyBy('day');

        $jobSeries = $this->dailySeries('stocktake_jobs', null, null, 14);

        $tenantsByMode = DB::table('tenants')
            ->selectRaw('operating_mode as label, COUNT(*) as value')
            ->groupBy('operating_mode')
            ->orderByDesc('value')
            ->get()
            ->map(fn ($row) => ['label' => $row->label, 'value' => (int) $row->value])
            ->all();

        return $this->payload('platform', null, $user, [
            ['key' => 'tenants', 'label' => 'Tenants', 'value' => (int) ($tenants->total ?? 0), 'format' => 'number', 'hint' => (int) ($tenants->active ?? 0).' active'],
            ['key' => 'active_jobs', 'label' => 'Active stock-takes', 'value' => (int) ($jobs->active ?? 0), 'format' => 'number', 'hint' => (int) ($jobs->completed ?? 0).' completed to date'],
            ['key' => 'revenue_30d', 'label' => 'Collected (30d)', 'value' => round((float) $revenue30, 2), 'format' => 'money', 'hint' => 'Verified payments'],
            ['key' => 'open_tickets', 'label' => 'Open support tickets', 'value' => $openTickets, 'format' => 'number', 'hint' => $overdueTickets.' past SLA'],
            ['key' => 'unread_notifications', 'label' => 'Unread notifications', 'value' => $unread, 'format' => 'number', 'hint' => 'For your account'],
        ], [
            ['key' => 'revenue', 'label' => 'Collected revenue', 'format' => 'money', 'points' => $this->fillSeries($revenueSeries, 14)],
            ['key' => 'jobs', 'label' => 'Stock-take activity', 'format' => 'number', 'points' => $jobSeries],
        ], [
            ['key' => 'tenants_by_mode', 'label' => 'Tenants by operating mode', 'format' => 'number', 'items' => $tenantsByMode],
        ], $this->platformInsights($openTickets, $overdueTickets, (int) ($tenants->total ?? 0)));
    }

    /**
     * Declares the intelligence surface. Every interface is backed by a
     * deterministic engine that runs on live tenant data — no external AI
     * provider is required. An optional provider can augment these later.
     *
     * @return array<string, mixed>
     */
    public function intelligence(): array
    {
        return [
            'enabled' => (bool) config('services.ai.enabled', false),
            'provider' => config('services.ai.provider'),
            'engine' => 'deterministic',
            'interfaces' => [
                ['key' => 'demand-forecast', 'label' => 'Demand forecasting', 'status' => 'available', 'engine' => 'deterministic', 'requires' => 'pos', 'endpoint' => 'demand-forecast', 'description' => 'Projects SKU demand from POS sales velocity and stock cover.'],
                ['key' => 'variance-anomaly', 'label' => 'Variance anomaly detection', 'status' => 'available', 'engine' => 'deterministic', 'requires' => 'stocktaking', 'endpoint' => 'variance-anomaly', 'description' => 'Flags stock-take variances outside expected tolerance with value impact.'],
                ['key' => 'pricing-recommendation', 'label' => 'Margin & pricing signals', 'status' => 'available', 'engine' => 'deterministic', 'requires' => 'pos', 'endpoint' => 'pricing-recommendation', 'description' => 'Compares realised sale prices to cost and flags thin or negative margins.'],
                ['key' => 'support-triage', 'label' => 'Support triage', 'status' => 'available', 'engine' => 'deterministic', 'requires' => 'any', 'endpoint' => 'support-triage', 'description' => 'Scores open tickets by priority, age and SLA risk into response tiers.'],
            ],
            'note' => 'These insights are computed deterministically from your live data. No external AI provider is configured.',
        ];
    }

    /**
     * Demand forecast: sales velocity per variant over the last 30 days versus
     * the prior 30 days, projected demand, and days of stock cover.
     *
     * @return array{columns: array, rows: array, summary: array}
     */
    public function demandForecast(Tenant $tenant): array
    {
        $salesBase = fn (Carbon $from, Carbon $to) => DB::table('pos_sale_items as i')
            ->join('pos_sales as s', 's.id', '=', 'i.sale_id')
            ->where('s.tenant_id', $tenant->id)
            ->whereBetween('s.created_at', [$from, $to])
            ->whereNotIn('s.status', ['voided', 'refunded'])
            ->groupBy('i.variant_id', 'i.sku', 'i.product_name')
            ->get([
                'i.variant_id',
                'i.sku',
                'i.product_name',
                DB::raw('SUM(i.quantity) as qty'),
                DB::raw('SUM(i.line_total) as revenue'),
            ])
            ->keyBy('variant_id');

        $now = now();
        $current = $salesBase($now->copy()->subDays(30), $now);
        $previous = $salesBase($now->copy()->subDays(60), $now->copy()->subDays(30));

        $balances = DB::table('inventory_balances')
            ->where('tenant_id', $tenant->id)
            ->groupBy('variant_id')
            ->pluck(DB::raw('SUM(quantity)'), 'variant_id');

        $rows = $current->map(function ($sale) use ($previous, $balances) {
            $soldCurrent = (float) $sale->qty;
            $soldPrevious = (float) ($previous[$sale->variant_id]->qty ?? 0);
            $dailyRate = $soldCurrent / 30;
            $onHand = (float) ($balances[$sale->variant_id] ?? 0);
            $daysCover = $dailyRate > 0 ? round($onHand / $dailyRate, 1) : null;
            $trend = $soldPrevious > 0 ? round(($soldCurrent - $soldPrevious) / $soldPrevious, 3) : ($soldCurrent > 0 ? 1.0 : 0.0);
            $projected = round($dailyRate * 30, 1);

            $risk = 'healthy';
            if ($daysCover !== null && $daysCover < 7) {
                $risk = 'stockout risk';
            } elseif ($trend > 0.25) {
                $risk = 'growing demand';
            } elseif ($trend < -0.25) {
                $risk = 'declining demand';
            }

            return [
                'sku' => $sale->sku,
                'product' => $sale->product_name,
                'sold_30d' => round($soldCurrent, 3),
                'sold_prev_30d' => round($soldPrevious, 3),
                'trend' => $trend,
                'daily_rate' => round($dailyRate, 3),
                'projected_30d' => $projected,
                'on_hand' => round($onHand, 3),
                'days_cover' => $daysCover,
                'revenue_30d' => round((float) $sale->revenue, 2),
                'risk' => $risk,
            ];
        })->sortByDesc('revenue_30d')->take(200)->values()->all();

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'sold_30d', 'label' => 'Sold (30d)', 'type' => 'number'],
                ['key' => 'sold_prev_30d', 'label' => 'Sold (prior 30d)', 'type' => 'number'],
                ['key' => 'trend', 'label' => 'Trend', 'type' => 'number'],
                ['key' => 'daily_rate', 'label' => 'Daily rate', 'type' => 'number'],
                ['key' => 'projected_30d', 'label' => 'Projected (30d)', 'type' => 'number'],
                ['key' => 'on_hand', 'label' => 'On hand', 'type' => 'number'],
                ['key' => 'days_cover', 'label' => 'Days cover', 'type' => 'number'],
                ['key' => 'revenue_30d', 'label' => 'Revenue (30d)', 'type' => 'money'],
                ['key' => 'risk', 'label' => 'Signal', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'products', 'label' => 'Products forecast', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'stockout_risk', 'label' => 'Stockout risk', 'value' => count(array_filter($rows, fn ($row) => $row['risk'] === 'stockout risk')), 'format' => 'number'],
                ['key' => 'growing', 'label' => 'Growing demand', 'value' => count(array_filter($rows, fn ($row) => $row['risk'] === 'growing demand')), 'format' => 'number'],
                ['key' => 'projected_units', 'label' => 'Projected units (30d)', 'value' => round(array_sum(array_column($rows, 'projected_30d')), 1), 'format' => 'number'],
            ],
        ];
    }

    /**
     * Variance anomaly detection: stock-take discrepancies ranked by absolute
     * variance, expected-vs-counted gap, and estimated value impact.
     *
     * @return array{columns: array, rows: array, summary: array}
     */
    public function varianceAnomalies(Tenant $tenant): array
    {
        $rows = DB::table('discrepancies as d')
            ->leftJoin('stocktake_jobs as j', 'j.id', '=', 'd.job_id')
            ->leftJoin('product_variants as v', 'v.id', '=', 'd.variant_id')
            ->leftJoin('products as p', 'p.id', '=', 'v.product_id')
            ->where('d.tenant_id', $tenant->id)
            ->orderByRaw('ABS(COALESCE(d.variance, 0)) DESC')
            ->limit(500)
            ->get([
                'd.created_at',
                'd.original_quantity',
                'd.verified_quantity',
                'd.variance',
                'd.status',
                'j.reference as job_reference',
                'v.sku',
                'p.name as product',
                'p.cost_price',
            ])
            ->map(function ($row) {
                $variance = (float) ($row->variance ?? 0);
                $original = (float) ($row->original_quantity ?? 0);
                $pct = $original > 0 ? round(abs($variance) / $original * 100, 1) : ($variance != 0.0 ? 100.0 : 0.0);
                $valueImpact = round(abs($variance) * (float) ($row->cost_price ?? 0), 2);
                $severity = $valueImpact >= 5000 || $pct >= 20 ? 'high' : ($valueImpact >= 1000 || $pct >= 10 ? 'medium' : 'low');

                return [
                    'date' => Carbon::parse($row->created_at)->toDateString(),
                    'job' => $row->job_reference ?? '—',
                    'sku' => $row->sku ?? '—',
                    'product' => $row->product ?? 'Unknown product',
                    'expected' => round($original, 3),
                    'counted' => round((float) ($row->verified_quantity ?? 0), 3),
                    'variance' => round($variance, 3),
                    'variance_pct' => $pct,
                    'value_impact' => $valueImpact,
                    'severity' => $severity,
                    'status' => $row->status,
                ];
            })
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'job', 'label' => 'Job', 'type' => 'string'],
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'expected', 'label' => 'Expected', 'type' => 'number'],
                ['key' => 'counted', 'label' => 'Counted', 'type' => 'number'],
                ['key' => 'variance', 'label' => 'Variance', 'type' => 'number'],
                ['key' => 'variance_pct', 'label' => 'Variance %', 'type' => 'number'],
                ['key' => 'value_impact', 'label' => 'Value impact', 'type' => 'money'],
                ['key' => 'severity', 'label' => 'Severity', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'anomalies', 'label' => 'Variances analysed', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'high', 'label' => 'High severity', 'value' => count(array_filter($rows, fn ($row) => $row['severity'] === 'high')), 'format' => 'number'],
                ['key' => 'open', 'label' => 'Still open', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'open')), 'format' => 'number'],
                ['key' => 'value_impact', 'label' => 'Total value impact', 'value' => round(array_sum(array_column($rows, 'value_impact')), 2), 'format' => 'money'],
            ],
        ];
    }

    /**
     * Pricing signals: realised average sale price per variant over the last
     * 90 days compared against catalogue cost price.
     *
     * @return array{columns: array, rows: array, summary: array}
     */
    public function pricingSignals(Tenant $tenant): array
    {
        $sales = DB::table('pos_sale_items as i')
            ->join('pos_sales as s', 's.id', '=', 'i.sale_id')
            ->join('product_variants as v', 'v.id', '=', 'i.variant_id')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('s.tenant_id', $tenant->id)
            ->where('s.created_at', '>=', now()->subDays(90))
            ->whereNotIn('s.status', ['voided', 'refunded'])
            ->groupBy('i.variant_id', 'i.sku', 'i.product_name', 'p.cost_price')
            ->get([
                'i.sku',
                'i.product_name',
                DB::raw('SUM(i.quantity) as qty'),
                DB::raw('SUM(i.line_total) as revenue'),
                'p.cost_price',
            ])
            ->map(function ($row) {
                $qty = (float) $row->qty;
                $avgPrice = $qty > 0 ? (float) $row->revenue / $qty : 0.0;
                $cost = (float) ($row->cost_price ?? 0);
                $marginAmount = round($avgPrice - $cost, 2);
                $marginPct = $avgPrice > 0 ? round(($avgPrice - $cost) / $avgPrice * 100, 1) : 0.0;

                $signal = 'healthy';
                if ($cost > 0 && $avgPrice < $cost) {
                    $signal = 'below cost';
                } elseif ($marginPct < 10) {
                    $signal = 'thin margin';
                }

                return [
                    'sku' => $row->sku,
                    'product' => $row->product_name,
                    'avg_price' => round($avgPrice, 2),
                    'unit_cost' => round($cost, 2),
                    'margin_amount' => $marginAmount,
                    'margin_pct' => $marginPct,
                    'sold_90d' => round($qty, 3),
                    'revenue_90d' => round((float) $row->revenue, 2),
                    'signal' => $signal,
                ];
            })
            ->sortByDesc('revenue_90d')
            ->take(200)
            ->values()
            ->all();

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'avg_price', 'label' => 'Avg sale price', 'type' => 'money'],
                ['key' => 'unit_cost', 'label' => 'Unit cost', 'type' => 'money'],
                ['key' => 'margin_amount', 'label' => 'Margin / unit', 'type' => 'money'],
                ['key' => 'margin_pct', 'label' => 'Margin %', 'type' => 'number'],
                ['key' => 'sold_90d', 'label' => 'Sold (90d)', 'type' => 'number'],
                ['key' => 'revenue_90d', 'label' => 'Revenue (90d)', 'type' => 'money'],
                ['key' => 'signal', 'label' => 'Signal', 'type' => 'string'],
            ],
            'rows' => $sales,
            'summary' => [
                ['key' => 'products', 'label' => 'Products analysed', 'value' => count($sales), 'format' => 'number'],
                ['key' => 'below_cost', 'label' => 'Selling below cost', 'value' => count(array_filter($sales, fn ($row) => $row['signal'] === 'below cost')), 'format' => 'number'],
                ['key' => 'thin_margin', 'label' => 'Thin margin (<10%)', 'value' => count(array_filter($sales, fn ($row) => $row['signal'] === 'thin margin')), 'format' => 'number'],
                ['key' => 'avg_margin', 'label' => 'Avg margin %', 'value' => count($sales) > 0 ? round(array_sum(array_column($sales, 'margin_pct')) / count($sales), 1) : 0, 'format' => 'number'],
            ],
        ];
    }

    /**
     * Support triage: open tickets scored by priority, age and SLA breach into
     * response tiers with suggested actions.
     *
     * @return array{columns: array, rows: array, summary: array}
     */
    public function supportTriage(Tenant $tenant): array
    {
        $priorityWeight = ['urgent' => 4, 'high' => 3, 'medium' => 2, 'low' => 1];

        $rows = DB::table('support_tickets as t')
            ->leftJoin('users as a', 'a.id', '=', 't.assigned_to')
            ->where('t.tenant_id', $tenant->id)
            ->whereNotIn('t.status', ['resolved', 'closed'])
            ->orderBy('t.created_at')
            ->limit(500)
            ->get([
                't.reference',
                't.subject',
                't.priority',
                't.status',
                't.sla_due_at',
                't.first_response_at',
                't.created_at',
                'a.name as assignee',
            ])
            ->map(function ($row) use ($priorityWeight) {
                $ageHours = Carbon::parse($row->created_at)->diffInHours(now());
                $slaBreached = $row->sla_due_at !== null
                    && Carbon::parse($row->sla_due_at)->isPast()
                    && $row->first_response_at === null;
                $score = ($priorityWeight[$row->priority] ?? 1)
                    + min((int) floor($ageHours / 24), 5)
                    + ($slaBreached ? 4 : 0)
                    + ($row->first_response_at === null ? 1 : 0);
                $tier = $score >= 10 ? 'critical' : ($score >= 6 ? 'high' : ($score >= 3 ? 'medium' : 'low'));

                return [
                    'reference' => $row->reference,
                    'subject' => $row->subject,
                    'priority' => $row->priority,
                    'status' => $row->status,
                    'assignee' => $row->assignee ?? 'Unassigned',
                    'age_days' => (int) floor($ageHours / 24),
                    'sla_breached' => $slaBreached,
                    'score' => $score,
                    'tier' => $tier,
                    'suggested_action' => match ($tier) {
                        'critical' => 'Respond and escalate immediately',
                        'high' => 'Assign an owner and respond today',
                        'medium' => 'Schedule a response within 24h',
                        default => 'Monitor — no immediate action',
                    },
                ];
            })
            ->sortByDesc('score')
            ->values()
            ->all();

        return [
            'columns' => [
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'subject', 'label' => 'Subject', 'type' => 'string'],
                ['key' => 'priority', 'label' => 'Priority', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'assignee', 'label' => 'Assignee', 'type' => 'string'],
                ['key' => 'age_days', 'label' => 'Age (days)', 'type' => 'number'],
                ['key' => 'sla_breached', 'label' => 'SLA breached', 'type' => 'boolean'],
                ['key' => 'score', 'label' => 'Triage score', 'type' => 'number'],
                ['key' => 'tier', 'label' => 'Tier', 'type' => 'string'],
                ['key' => 'suggested_action', 'label' => 'Suggested action', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'open_tickets', 'label' => 'Open tickets', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'critical', 'label' => 'Critical', 'value' => count(array_filter($rows, fn ($row) => $row['tier'] === 'critical')), 'format' => 'number'],
                ['key' => 'high', 'label' => 'High', 'value' => count(array_filter($rows, fn ($row) => $row['tier'] === 'high')), 'format' => 'number'],
                ['key' => 'sla_breaches', 'label' => 'SLA breaches', 'value' => count(array_filter($rows, fn ($row) => $row['sla_breached'])), 'format' => 'number'],
            ],
        ];
    }

    private function payload(string $scope, ?string $tenantName, ?User $user, array $kpis, array $series, array $breakdowns, array $insights): array
    {
        return [
            'scope' => $scope,
            'tenant' => $tenantName,
            'user' => $user?->name,
            'generated_at' => now()->toIso8601String(),
            'kpis' => $kpis,
            'series' => $series,
            'breakdowns' => $breakdowns,
            'insights' => $insights,
            'ai' => $this->intelligence(),
        ];
    }

    /**
     * @return array<int, array{date: string, value: float|int}>
     */
    private function dailySeries(string $table, ?string $amountColumn, ?int $tenantId, int $days, array $excludedStatuses = []): array
    {
        $query = DB::table($table)
            ->where('created_at', '>=', now()->subDays($days - 1)->startOfDay());

        if ($tenantId !== null) {
            $query->where('tenant_id', $tenantId);
        }
        if ($excludedStatuses !== []) {
            $query->whereNotIn('status', $excludedStatuses);
        }

        $value = $amountColumn
            ? 'COALESCE(SUM('.$amountColumn.'), 0)'
            : 'COUNT(*)';

        $rows = $query
            ->selectRaw("DATE(created_at) as day, {$value} as value")
            ->groupBy('day')
            ->orderBy('day')
            ->get()
            ->keyBy('day');

        return $this->fillSeries($rows, $days, $amountColumn !== null);
    }

    /**
     * @return array<int, array{date: string, value: float|int}>
     */
    private function fillSeries($rows, int $days, bool $decimal = false): array
    {
        $points = [];
        for ($i = $days - 1; $i >= 0; $i--) {
            $date = Carbon::today()->subDays($i)->toDateString();
            $raw = $rows[$date]->value ?? 0;
            $points[] = ['date' => $date, 'value' => $decimal ? round((float) $raw, 2) : (int) $raw];
        }

        return $points;
    }

    private function tenantInsights(float $stockValue, int $openDisputes, int $openTickets, ?float $sales30, bool $includePosSales, bool $includeStocktaking): array
    {
        $insights = [];

        if ($includeStocktaking && $openDisputes > 0) {
            $insights[] = [
                'key' => 'discrepancies',
                'severity' => $openDisputes >= 10 ? 'warning' : 'info',
                'title' => "{$openDisputes} ".($openDisputes === 1 ? 'discrepancy needs' : 'discrepancies need').' attention',
                'detail' => 'Review open variances so results can be accepted before the period closes.',
            ];
        }

        if ($openTickets > 0) {
            $insights[] = [
                'key' => 'support',
                'severity' => 'info',
                'title' => "{$openTickets} open support ticket".($openTickets === 1 ? '' : 's'),
                'detail' => 'Track replies in the support centre to keep within SLA.',
            ];
        }

        if ($includePosSales && $sales30 === 0.0) {
            $insights[] = [
                'key' => 'sales',
                'severity' => 'info',
                'title' => 'No POS sales recorded in 30 days',
                'detail' => 'If you operate a shop, open a shift and record sales to see daily trends.',
            ];
        }

        $insights[] = [
            'key' => 'stock_value',
            'severity' => 'success',
            'title' => 'Stock valued at '.number_format($stockValue, 2),
            'detail' => 'Based on current balances and catalogue cost prices.',
        ];

        return $insights;
    }

    private function platformInsights(int $openTickets, int $overdue, int $tenants): array
    {
        $insights = [];

        if ($overdue > 0) {
            $insights[] = [
                'key' => 'sla',
                'severity' => 'warning',
                'title' => "{$overdue} ticket".($overdue === 1 ? '' : 's').' past first-response SLA',
                'detail' => 'Assign an agent and reply to restore SLA compliance.',
            ];
        } elseif ($openTickets > 0) {
            $insights[] = [
                'key' => 'tickets',
                'severity' => 'info',
                'title' => "{$openTickets} open support ticket".($openTickets === 1 ? '' : 's'),
                'detail' => 'All within first-response SLA.',
            ];
        }

        $insights[] = [
            'key' => 'tenants',
            'severity' => 'success',
            'title' => "{$tenants} tenants onboarded",
            'detail' => 'Reporting covers tenant activity, jobs and collected revenue.',
        ];

        return $insights;
    }
}
