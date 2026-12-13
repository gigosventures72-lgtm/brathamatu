<?php

namespace App\Services\Reporting;

use App\Models\ReportRun;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Capabilities\EntitlementService;
use App\Support\Csv;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class ReportService
{
    public const TENANT_REPORTS = [
        'inventory_valuation',
        'stock_movements',
        'low_stock',
        'catalogue_items',
        'pos_sales',
        'pos_sales_items',
        'pos_payments',
        'pos_shifts',
        'pos_purchases',
        'pos_transfers',
        'pos_returns',
        'stocktake_jobs',
        'stocktake_variances',
        'stocktake_settlements',
        'stocktake_payouts',
        'support_tickets',
    ];

    private const POS_REPORTS = [
        'pos_sales',
        'pos_sales_items',
        'pos_payments',
        'pos_shifts',
        'pos_purchases',
        'pos_transfers',
        'pos_returns',
    ];

    private const STOCKTAKING_REPORTS = [
        'stocktake_jobs',
        'stocktake_variances',
        'stocktake_settlements',
        'stocktake_payouts',
    ];

    public const PLATFORM_REPORTS = [
        'tenant_activity',
        'platform_jobs',
        'platform_revenue',
    ];

    public function __construct(
        private readonly AuditLogger $audit,
        private readonly EntitlementService $entitlements,
    ) {}

    /**
     * @return array<int, string>
     */
    public function availableReports(string $scope, ?Tenant $tenant = null): array
    {
        if ($scope === 'platform') {
            return self::PLATFORM_REPORTS;
        }

        $reports = self::TENANT_REPORTS;
        if ($tenant !== null && ! $tenant->hasRequestedModule('stocktaking')) {
            $reports = array_values(array_diff($reports, self::STOCKTAKING_REPORTS));
        }
        if ($tenant !== null && ! $this->entitlements->isGranted($tenant, 'pos.sales')) {
            $reports = array_values(array_diff($reports, self::POS_REPORTS));
        }

        return $reports;
    }

    /**
     * @return array{report_type: string, scope: string, period: array, columns: array, rows: array, summary: array, row_count: int, generated_at: string}
     */
    public function generate(string $scope, string $type, ?Tenant $tenant, array $filters, ?User $user, string $format = 'json'): array
    {
        $allowed = $this->availableReports($scope, $tenant);
        if (! in_array($type, $allowed, true)) {
            throw ValidationException::withMessages(['type' => 'Unknown report type.']);
        }

        [$from, $to] = $this->period($filters);
        $limit = min(max((int) ($filters['limit'] ?? 1000), 1), 5000);

        $report = $scope === 'platform'
            ? $this->platformReport($type, $from, $to, $limit)
            : $this->tenantReport($tenant, $type, $from, $to, $limit);

        $payload = [
            'report_type' => $type,
            'scope' => $scope,
            'period' => ['from' => $from->toDateString(), 'to' => $to->toDateString()],
            'columns' => $report['columns'],
            'rows' => $report['rows'],
            'summary' => $report['summary'],
            'row_count' => count($report['rows']),
            'generated_at' => now()->toIso8601String(),
        ];

        $run = ReportRun::create([
            'tenant_id' => $tenant?->id,
            'user_id' => $user?->id,
            'report_type' => $type,
            'format' => $format,
            'filters' => ['from' => $payload['period']['from'], 'to' => $payload['period']['to'], 'limit' => $limit],
            'row_count' => $payload['row_count'],
            'generated_at' => now(),
        ]);

        if ($scope === 'platform' && $run->tenant_id !== null) {
            $run->forceFill(['tenant_id' => null])->saveQuietly();
        }

        $log = $this->audit->log('report.generated', null, null, null, [
            'report_type' => $type,
            'scope' => $scope,
            'format' => $format,
            'row_count' => $payload['row_count'],
        ], $tenant?->id, $user?->id);

        if ($scope === 'platform' && $log->tenant_id !== null) {
            $log->forceFill(['tenant_id' => null])->saveQuietly();
        }

        return $payload;
    }

    public function toCsv(array $report): string
    {
        $handle = fopen('php://temp', 'r+');
        fputcsv($handle, array_map(fn (array $column) => $column['label'], $report['columns']), ',', '"', '\\');

        foreach ($report['rows'] as $row) {
            fputcsv(
                $handle,
                Csv::row(array_map(fn (array $column) => $row[$column['key']] ?? '', $report['columns'])),
                ',',
                '"',
                '\\',
            );
        }

        rewind($handle);
        $csv = (string) stream_get_contents($handle);
        fclose($handle);

        return "\xEF\xBB\xBF".$csv;
    }

    public function auditExport(string $scope, ?Tenant $tenant, User $user, string $type): void
    {
        $log = $this->audit->log('report.exported', null, null, null, [
            'report_type' => $type,
            'scope' => $scope,
        ], $tenant?->id, $user->id);

        if ($scope === 'platform' && $log->tenant_id !== null) {
            $log->forceFill(['tenant_id' => null])->saveQuietly();
        }
    }

    private function period(array $filters): array
    {
        $from = isset($filters['from']) ? Carbon::parse($filters['from'])->startOfDay() : now()->subDays(30)->startOfDay();
        $to = isset($filters['to']) ? Carbon::parse($filters['to'])->endOfDay() : now()->endOfDay();

        if ($from->greaterThan($to)) {
            throw ValidationException::withMessages(['from' => 'The start date must be before the end date.']);
        }

        return [$from, $to];
    }

    private function tenantReport(?Tenant $tenant, string $type, Carbon $from, Carbon $to, int $limit): array
    {
        return match ($type) {
            'inventory_valuation' => $this->inventoryValuation($tenant, $limit),
            'stock_movements' => $this->stockMovements($tenant, $from, $to, $limit),
            'low_stock' => $this->lowStock($tenant, $limit),
            'catalogue_items' => $this->catalogueItems($tenant, $limit),
            'pos_sales' => $this->posSales($tenant, $from, $to, $limit),
            'pos_sales_items' => $this->posSalesItems($tenant, $from, $to, $limit),
            'pos_payments' => $this->posPayments($tenant, $from, $to, $limit),
            'pos_shifts' => $this->posShifts($tenant, $from, $to, $limit),
            'pos_purchases' => $this->posPurchases($tenant, $from, $to, $limit),
            'pos_transfers' => $this->posTransfers($tenant, $from, $to, $limit),
            'pos_returns' => $this->posReturns($tenant, $from, $to, $limit),
            'stocktake_jobs' => $this->stocktakeJobs($tenant, $from, $to, $limit),
            'stocktake_variances' => $this->stocktakeVariances($tenant, $from, $to, $limit),
            'stocktake_settlements' => $this->stocktakeSettlements($tenant, $from, $to, $limit),
            'stocktake_payouts' => $this->stocktakePayouts($tenant, $from, $to, $limit),
            'support_tickets' => $this->supportTickets($tenant, $from, $to, $limit),
        };
    }

    private function inventoryValuation(Tenant $tenant, int $limit): array
    {
        $rows = DB::table('inventory_balances as b')
            ->join('product_variants as v', 'v.id', '=', 'b.variant_id')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->leftJoin('stock_locations as l', 'l.id', '=', 'b.stock_location_id')
            ->where('b.tenant_id', $tenant->id)
            ->orderByRaw('(b.quantity * COALESCE(p.cost_price, 0)) DESC')
            ->limit($limit)
            ->get([
                'v.sku',
                'p.name as product',
                'l.name as location',
                'b.quantity',
                'p.cost_price',
            ])
            ->map(fn ($row) => [
                'sku' => $row->sku,
                'product' => $row->product,
                'location' => $row->location ?? 'Default',
                'quantity' => round((float) $row->quantity, 3),
                'cost_price' => round((float) ($row->cost_price ?? 0), 2),
                'value' => round((float) $row->quantity * (float) ($row->cost_price ?? 0), 2),
            ])
            ->all();

        $total = array_sum(array_column($rows, 'value'));

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'location', 'label' => 'Location', 'type' => 'string'],
                ['key' => 'quantity', 'label' => 'Quantity', 'type' => 'number'],
                ['key' => 'cost_price', 'label' => 'Unit cost', 'type' => 'money'],
                ['key' => 'value', 'label' => 'Stock value', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'total_value', 'label' => 'Total stock value', 'value' => round($total, 2), 'format' => 'money'],
                ['key' => 'item_count', 'label' => 'Stock lines', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'total_quantity', 'label' => 'Total quantity', 'value' => round(array_sum(array_column($rows, 'quantity')), 3), 'format' => 'number'],
            ],
        ];
    }

    private function stockMovements(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('inventory_movement_lines as ml')
            ->join('inventory_movements as m', 'm.id', '=', 'ml.movement_id')
            ->join('product_variants as v', 'v.id', '=', 'ml.variant_id')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->where('m.tenant_id', $tenant->id)
            ->whereBetween('m.occurred_at', [$from, $to])
            ->orderByDesc('m.occurred_at')
            ->limit($limit)
            ->get([
                'm.occurred_at',
                'm.reference',
                'm.type',
                'm.source',
                'v.sku',
                'p.name as product',
                'ml.quantity',
                'ml.unit_cost',
            ])
            ->map(fn ($row) => [
                'occurred_at' => Carbon::parse($row->occurred_at)->toDateString(),
                'reference' => $row->reference,
                'type' => $row->type,
                'source' => $row->source,
                'sku' => $row->sku,
                'product' => $row->product,
                'quantity' => round((float) $row->quantity, 3),
                'unit_cost' => round((float) ($row->unit_cost ?? 0), 2),
            ])
            ->all();

        $inbound = array_sum(array_map(fn ($row) => max($row['quantity'], 0), $rows));
        $outbound = abs(array_sum(array_map(fn ($row) => min($row['quantity'], 0), $rows)));

        return [
            'columns' => [
                ['key' => 'occurred_at', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'type', 'label' => 'Type', 'type' => 'string'],
                ['key' => 'source', 'label' => 'Source', 'type' => 'string'],
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'quantity', 'label' => 'Quantity', 'type' => 'number'],
                ['key' => 'unit_cost', 'label' => 'Unit cost', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'movement_lines', 'label' => 'Movement lines', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'inbound', 'label' => 'Units in', 'value' => round($inbound, 3), 'format' => 'number'],
                ['key' => 'outbound', 'label' => 'Units out', 'value' => round($outbound, 3), 'format' => 'number'],
            ],
        ];
    }

    private function posSales(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_sales')
            ->where('tenant_id', $tenant->id)
            ->whereBetween('created_at', [$from, $to])
            ->orderByDesc('created_at')
            ->limit($limit)
            ->get([
                'created_at',
                'reference',
                'receipt_number',
                'status',
                'payment_method',
                'subtotal',
                'tax_amount',
                'discount_amount',
                'total_amount',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'reference' => $row->reference,
                'receipt' => $row->receipt_number,
                'status' => $row->status,
                'payment_method' => $row->payment_method,
                'subtotal' => round((float) $row->subtotal, 2),
                'tax' => round((float) $row->tax_amount, 2),
                'discount' => round((float) $row->discount_amount, 2),
                'total' => round((float) $row->total_amount, 2),
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Sale', 'type' => 'string'],
                ['key' => 'receipt', 'label' => 'Receipt', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'payment_method', 'label' => 'Payment', 'type' => 'string'],
                ['key' => 'subtotal', 'label' => 'Subtotal', 'type' => 'money'],
                ['key' => 'tax', 'label' => 'Tax', 'type' => 'money'],
                ['key' => 'discount', 'label' => 'Discount', 'type' => 'money'],
                ['key' => 'total', 'label' => 'Total', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'sales_count', 'label' => 'Sales', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'gross_total', 'label' => 'Gross total', 'value' => round(array_sum(array_column($rows, 'total')), 2), 'format' => 'money'],
                ['key' => 'tax_total', 'label' => 'Tax', 'value' => round(array_sum(array_column($rows, 'tax')), 2), 'format' => 'money'],
                ['key' => 'discount_total', 'label' => 'Discounts', 'value' => round(array_sum(array_column($rows, 'discount')), 2), 'format' => 'money'],
            ],
        ];
    }

    private function stocktakeJobs(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('stocktake_jobs')
            ->where('tenant_id', $tenant->id)
            ->whereBetween('created_at', [$from, $to])
            ->orderByDesc('created_at')
            ->limit($limit)
            ->get([
                'reference',
                'title',
                'status',
                'job_type',
                'mode',
                'quote_total',
                'currency',
                'created_at',
                'accepted_at',
                'closed_at',
            ])
            ->map(fn ($row) => [
                'reference' => $row->reference,
                'title' => $row->title,
                'status' => $row->status,
                'job_type' => $row->job_type,
                'mode' => $row->mode,
                'quote_total' => round((float) ($row->quote_total ?? 0), 2),
                'created_at' => Carbon::parse($row->created_at)->toDateString(),
                'closed_at' => $row->closed_at ? Carbon::parse($row->closed_at)->toDateString() : '',
            ])
            ->all();

        $completed = count(array_filter($rows, fn ($row) => $row['status'] === 'completed'));

        return [
            'columns' => [
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'title', 'label' => 'Title', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'job_type', 'label' => 'Type', 'type' => 'string'],
                ['key' => 'mode', 'label' => 'Mode', 'type' => 'string'],
                ['key' => 'quote_total', 'label' => 'Quote total', 'type' => 'money'],
                ['key' => 'created_at', 'label' => 'Created', 'type' => 'date'],
                ['key' => 'closed_at', 'label' => 'Closed', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'jobs', 'label' => 'Jobs', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'completed', 'label' => 'Completed', 'value' => $completed, 'format' => 'number'],
                ['key' => 'quote_total', 'label' => 'Quoted value', 'value' => round(array_sum(array_column($rows, 'quote_total')), 2), 'format' => 'money'],
            ],
        ];
    }

    private function lowStock(Tenant $tenant, int $limit): array
    {
        $rows = DB::table('product_variants as v')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->leftJoin('inventory_balances as b', 'b.variant_id', '=', 'v.id')
            ->where('v.tenant_id', $tenant->id)
            ->whereNotNull('v.reorder_level')
            ->where('v.reorder_level', '>', 0)
            ->groupBy('v.id', 'v.sku', 'v.name', 'v.reorder_level', 'p.name', 'p.cost_price')
            ->havingRaw('COALESCE(SUM(b.quantity), 0) <= v.reorder_level')
            ->orderByRaw('v.reorder_level - COALESCE(SUM(b.quantity), 0) DESC')
            ->limit($limit)
            ->get([
                'v.sku',
                'v.name as variant',
                'v.reorder_level',
                'p.name as product',
                'p.cost_price',
                DB::raw('COALESCE(SUM(b.quantity), 0) as on_hand'),
            ])
            ->map(fn ($row) => [
                'sku' => $row->sku,
                'product' => $row->product,
                'variant' => $row->variant,
                'on_hand' => round((float) $row->on_hand, 3),
                'reorder_level' => round((float) $row->reorder_level, 3),
                'shortfall' => round((float) $row->reorder_level - (float) $row->on_hand, 3),
                'unit_cost' => round((float) ($row->cost_price ?? 0), 2),
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'variant', 'label' => 'Variant', 'type' => 'string'],
                ['key' => 'on_hand', 'label' => 'On hand', 'type' => 'number'],
                ['key' => 'reorder_level', 'label' => 'Reorder level', 'type' => 'number'],
                ['key' => 'shortfall', 'label' => 'Shortfall', 'type' => 'number'],
                ['key' => 'unit_cost', 'label' => 'Unit cost', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'low_stock_items', 'label' => 'Items at/below reorder level', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'units_short', 'label' => 'Units short', 'value' => round(array_sum(array_column($rows, 'shortfall')), 3), 'format' => 'number'],
                ['key' => 'on_hand_value', 'label' => 'On-hand value at risk', 'value' => round(array_sum(array_map(fn ($row) => $row['on_hand'] * $row['unit_cost'], $rows)), 2), 'format' => 'money'],
            ],
        ];
    }

    private function catalogueItems(Tenant $tenant, int $limit): array
    {
        $rows = DB::table('product_variants as v')
            ->join('products as p', 'p.id', '=', 'v.product_id')
            ->leftJoin('product_categories as c', 'c.id', '=', 'p.category_id')
            ->leftJoin('inventory_balances as b', 'b.variant_id', '=', 'v.id')
            ->where('v.tenant_id', $tenant->id)
            ->groupBy('v.id', 'v.sku', 'v.name', 'v.status', 'p.name', 'p.status', 'p.cost_price', 'c.name')
            ->orderBy('p.name')
            ->orderBy('v.name')
            ->limit($limit)
            ->get([
                'v.sku',
                'v.name as variant',
                'v.status as variant_status',
                'p.name as product',
                'p.status as product_status',
                'p.cost_price',
                'c.name as category',
                DB::raw('COALESCE(SUM(b.quantity), 0) as on_hand'),
            ])
            ->map(fn ($row) => [
                'sku' => $row->sku,
                'product' => $row->product,
                'variant' => $row->variant,
                'category' => $row->category ?? 'Uncategorised',
                'product_status' => $row->product_status,
                'variant_status' => $row->variant_status,
                'unit_cost' => round((float) ($row->cost_price ?? 0), 2),
                'on_hand' => round((float) $row->on_hand, 3),
                'stock_value' => round((float) $row->on_hand * (float) ($row->cost_price ?? 0), 2),
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'variant', 'label' => 'Variant', 'type' => 'string'],
                ['key' => 'category', 'label' => 'Category', 'type' => 'string'],
                ['key' => 'product_status', 'label' => 'Product status', 'type' => 'string'],
                ['key' => 'variant_status', 'label' => 'Variant status', 'type' => 'string'],
                ['key' => 'unit_cost', 'label' => 'Unit cost', 'type' => 'money'],
                ['key' => 'on_hand', 'label' => 'On hand', 'type' => 'number'],
                ['key' => 'stock_value', 'label' => 'Stock value', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'items', 'label' => 'Catalogue items', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'active', 'label' => 'Active products', 'value' => count(array_filter($rows, fn ($row) => $row['product_status'] === 'active')), 'format' => 'number'],
                ['key' => 'discontinued', 'label' => 'Discontinued', 'value' => count(array_filter($rows, fn ($row) => $row['product_status'] !== 'active')), 'format' => 'number'],
                ['key' => 'stock_value', 'label' => 'Total stock value', 'value' => round(array_sum(array_column($rows, 'stock_value')), 2), 'format' => 'money'],
            ],
        ];
    }

    private function posSalesItems(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_sale_items as i')
            ->join('pos_sales as s', 's.id', '=', 'i.sale_id')
            ->where('s.tenant_id', $tenant->id)
            ->whereBetween('s.created_at', [$from, $to])
            ->whereNotIn('s.status', ['voided', 'refunded'])
            ->groupBy('i.sku', 'i.product_name')
            ->orderByDesc(DB::raw('SUM(i.line_total)'))
            ->limit($limit)
            ->get([
                'i.sku',
                'i.product_name',
                DB::raw('SUM(i.quantity) as quantity'),
                DB::raw('SUM(i.line_total) as revenue'),
                DB::raw('COUNT(DISTINCT i.sale_id) as sales'),
            ])
            ->map(function ($row) {
                $quantity = (float) $row->quantity;
                $revenue = round((float) $row->revenue, 2);

                return [
                    'sku' => $row->sku,
                    'product' => $row->product_name,
                    'quantity' => round($quantity, 3),
                    'sales' => (int) $row->sales,
                    'avg_price' => $quantity > 0 ? round($revenue / $quantity, 2) : 0,
                    'revenue' => $revenue,
                ];
            })
            ->all();

        return [
            'columns' => [
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'quantity', 'label' => 'Units sold', 'type' => 'number'],
                ['key' => 'sales', 'label' => 'Transactions', 'type' => 'number'],
                ['key' => 'avg_price', 'label' => 'Avg unit price', 'type' => 'money'],
                ['key' => 'revenue', 'label' => 'Revenue', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'products', 'label' => 'Products sold', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'units', 'label' => 'Units sold', 'value' => round(array_sum(array_column($rows, 'quantity')), 3), 'format' => 'number'],
                ['key' => 'revenue', 'label' => 'Item revenue', 'value' => round(array_sum(array_column($rows, 'revenue')), 2), 'format' => 'money'],
            ],
        ];
    }

    private function posPayments(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $collectedStatuses = ['recorded', 'confirmed', 'succeeded', 'paid', 'completed'];

        $rows = DB::table('pos_sale_payments as pay')
            ->leftJoin('pos_sales as s', 's.id', '=', 'pay.sale_id')
            ->where('pay.tenant_id', $tenant->id)
            ->whereBetween('pay.created_at', [$from, $to])
            ->orderByDesc('pay.created_at')
            ->limit($limit)
            ->get([
                'pay.created_at',
                's.reference',
                's.receipt_number',
                'pay.method',
                'pay.collection_type',
                'pay.provider',
                'pay.status',
                'pay.amount',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'sale' => $row->reference ?? 'Account payment',
                'receipt' => $row->receipt_number ?? '',
                'method' => $row->method,
                'kind' => $row->collection_type === 'credit_collection' ? 'Credit collection' : 'Sale payment',
                'provider' => $row->provider ?? '',
                'status' => $row->status,
                'amount' => round((float) $row->amount, 2),
            ])
            ->all();

        $byMethod = [];
        $collectionsByMethod = [];
        foreach ($rows as $row) {
            if (! in_array($row['status'], $collectedStatuses, true)) {
                continue;
            }
            if ($row['kind'] === 'Credit collection') {
                $collectionsByMethod[$row['method']] = ($collectionsByMethod[$row['method']] ?? 0) + $row['amount'];
            } else {
                $byMethod[$row['method']] = ($byMethod[$row['method']] ?? 0) + $row['amount'];
            }
        }
        arsort($byMethod);
        arsort($collectionsByMethod);

        $summary = [
            ['key' => 'payments', 'label' => 'Payments', 'value' => count($rows), 'format' => 'number'],
            ['key' => 'collected', 'label' => 'Collected', 'value' => round(array_sum(array_map(
                fn ($row) => in_array($row['status'], $collectedStatuses, true) ? $row['amount'] : 0,
                $rows,
            )), 2), 'format' => 'money'],
        ];
        foreach ($byMethod as $method => $total) {
            $summary[] = ['key' => 'method_'.str_replace(' ', '_', strtolower($method)), 'label' => ucfirst($method).' sales', 'value' => round($total, 2), 'format' => 'money'];
        }
        foreach ($collectionsByMethod as $method => $total) {
            $summary[] = ['key' => 'collection_'.str_replace(' ', '_', strtolower($method)), 'label' => ucfirst($method).' credit collections', 'value' => round($total, 2), 'format' => 'money'];
        }

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'sale', 'label' => 'Sale', 'type' => 'string'],
                ['key' => 'receipt', 'label' => 'Receipt', 'type' => 'string'],
                ['key' => 'method', 'label' => 'Method', 'type' => 'string'],
                ['key' => 'kind', 'label' => 'Kind', 'type' => 'string'],
                ['key' => 'provider', 'label' => 'Provider', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'amount', 'label' => 'Amount', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => $summary,
        ];
    }

    private function posShifts(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_shifts as sh')
            ->leftJoin('pos_terminals as t', 't.id', '=', 'sh.terminal_id')
            ->leftJoin('users as uo', 'uo.id', '=', 'sh.opened_by')
            ->leftJoin('users as uc', 'uc.id', '=', 'sh.closed_by')
            ->where('sh.tenant_id', $tenant->id)
            ->whereBetween('sh.opened_at', [$from, $to])
            ->orderByDesc('sh.opened_at')
            ->limit($limit)
            ->get([
                'sh.opened_at',
                'sh.closed_at',
                'sh.status',
                'sh.opening_float',
                'sh.expected_cash',
                'sh.actual_cash',
                'sh.cash_variance',
                't.name as terminal',
                'uo.name as opened_by',
                'uc.name as closed_by',
            ])
            ->map(fn ($row) => [
                'terminal' => $row->terminal ?? '—',
                'opened_by' => $row->opened_by ?? '—',
                'closed_by' => $row->closed_by ?? '—',
                'opened_at' => Carbon::parse($row->opened_at)->toDateTimeString(),
                'closed_at' => $row->closed_at ? Carbon::parse($row->closed_at)->toDateTimeString() : '',
                'status' => $row->status,
                'opening_float' => round((float) ($row->opening_float ?? 0), 2),
                'expected_cash' => round((float) ($row->expected_cash ?? 0), 2),
                'actual_cash' => $row->actual_cash !== null ? round((float) $row->actual_cash, 2) : null,
                'cash_variance' => $row->cash_variance !== null ? round((float) $row->cash_variance, 2) : null,
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'terminal', 'label' => 'Terminal', 'type' => 'string'],
                ['key' => 'opened_by', 'label' => 'Opened by', 'type' => 'string'],
                ['key' => 'closed_by', 'label' => 'Closed by', 'type' => 'string'],
                ['key' => 'opened_at', 'label' => 'Opened', 'type' => 'string'],
                ['key' => 'closed_at', 'label' => 'Closed', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'opening_float', 'label' => 'Float', 'type' => 'money'],
                ['key' => 'expected_cash', 'label' => 'Expected cash', 'type' => 'money'],
                ['key' => 'actual_cash', 'label' => 'Actual cash', 'type' => 'money'],
                ['key' => 'cash_variance', 'label' => 'Variance', 'type' => 'money'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'shifts', 'label' => 'Shifts', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'open', 'label' => 'Currently open', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'open')), 'format' => 'number'],
                ['key' => 'net_variance', 'label' => 'Net cash variance', 'value' => round(array_sum(array_map(fn ($row) => $row['cash_variance'] ?? 0, $rows)), 2), 'format' => 'money'],
            ],
        ];
    }

    private function posPurchases(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_purchases as pu')
            ->leftJoin('pos_suppliers as sp', 'sp.id', '=', 'pu.supplier_id')
            ->leftJoin('branches as b', 'b.id', '=', 'pu.branch_id')
            ->where('pu.tenant_id', $tenant->id)
            ->whereBetween('pu.created_at', [$from, $to])
            ->orderByDesc('pu.created_at')
            ->limit($limit)
            ->get([
                'pu.created_at',
                'pu.reference',
                'pu.status',
                'pu.subtotal',
                'pu.tax_amount',
                'pu.total_amount',
                'pu.currency',
                'sp.name as supplier',
                'b.name as branch',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'reference' => $row->reference,
                'supplier' => $row->supplier ?? '—',
                'branch' => $row->branch ?? '—',
                'status' => $row->status,
                'subtotal' => round((float) ($row->subtotal ?? 0), 2),
                'tax' => round((float) ($row->tax_amount ?? 0), 2),
                'total' => round((float) ($row->total_amount ?? 0), 2),
                'currency' => $row->currency,
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'supplier', 'label' => 'Supplier', 'type' => 'string'],
                ['key' => 'branch', 'label' => 'Branch', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'subtotal', 'label' => 'Subtotal', 'type' => 'money'],
                ['key' => 'tax', 'label' => 'Tax', 'type' => 'money'],
                ['key' => 'total', 'label' => 'Total', 'type' => 'money'],
                ['key' => 'currency', 'label' => 'Currency', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'purchases', 'label' => 'Purchases', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'total', 'label' => 'Total spend', 'value' => round(array_sum(array_column($rows, 'total')), 2), 'format' => 'money'],
                ['key' => 'received', 'label' => 'Received', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'received')), 'format' => 'number'],
            ],
        ];
    }

    private function posTransfers(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_transfers as tr')
            ->leftJoin('branches as fb', 'fb.id', '=', 'tr.from_branch_id')
            ->leftJoin('branches as tb', 'tb.id', '=', 'tr.to_branch_id')
            ->where('tr.tenant_id', $tenant->id)
            ->whereBetween('tr.created_at', [$from, $to])
            ->orderByDesc('tr.created_at')
            ->limit($limit)
            ->get([
                'tr.created_at',
                'tr.reference',
                'tr.status',
                'tr.shipped_at',
                'tr.received_at',
                'fb.name as from_branch',
                'tb.name as to_branch',
                DB::raw('(SELECT COUNT(*) FROM pos_transfer_items ti WHERE ti.transfer_id = tr.id) as lines'),
                DB::raw('(SELECT COALESCE(SUM(ti.quantity), 0) FROM pos_transfer_items ti WHERE ti.transfer_id = tr.id) as units'),
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'reference' => $row->reference,
                'from' => $row->from_branch ?? '—',
                'to' => $row->to_branch ?? '—',
                'status' => $row->status,
                'lines' => (int) $row->lines,
                'units' => round((float) $row->units, 3),
                'shipped_at' => $row->shipped_at ? Carbon::parse($row->shipped_at)->toDateString() : '',
                'received_at' => $row->received_at ? Carbon::parse($row->received_at)->toDateString() : '',
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'from', 'label' => 'From', 'type' => 'string'],
                ['key' => 'to', 'label' => 'To', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'lines', 'label' => 'Lines', 'type' => 'number'],
                ['key' => 'units', 'label' => 'Units', 'type' => 'number'],
                ['key' => 'shipped_at', 'label' => 'Shipped', 'type' => 'date'],
                ['key' => 'received_at', 'label' => 'Received', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'transfers', 'label' => 'Transfers', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'received', 'label' => 'Received', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'received')), 'format' => 'number'],
                ['key' => 'units', 'label' => 'Units moved', 'value' => round(array_sum(array_column($rows, 'units')), 3), 'format' => 'number'],
            ],
        ];
    }

    private function posReturns(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('pos_returns as r')
            ->leftJoin('pos_sales as s', 's.id', '=', 'r.sale_id')
            ->where('r.tenant_id', $tenant->id)
            ->whereBetween('r.returned_at', [$from, $to])
            ->orderByDesc('r.returned_at')
            ->limit($limit)
            ->get([
                'r.returned_at',
                'r.reference',
                'r.status',
                'r.subtotal',
                'r.tax_amount',
                'r.total_amount',
                'r.refund_method',
                'r.reason',
                's.reference as sale_reference',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->returned_at)->toDateString(),
                'reference' => $row->reference,
                'sale' => $row->sale_reference ?? '—',
                'status' => $row->status,
                'subtotal' => round((float) ($row->subtotal ?? 0), 2),
                'tax' => round((float) ($row->tax_amount ?? 0), 2),
                'total' => round((float) ($row->total_amount ?? 0), 2),
                'refund_method' => $row->refund_method ?? '—',
                'reason' => $row->reason ?? '',
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Return', 'type' => 'string'],
                ['key' => 'sale', 'label' => 'Sale', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'subtotal', 'label' => 'Subtotal', 'type' => 'money'],
                ['key' => 'tax', 'label' => 'Tax', 'type' => 'money'],
                ['key' => 'total', 'label' => 'Total', 'type' => 'money'],
                ['key' => 'refund_method', 'label' => 'Refund via', 'type' => 'string'],
                ['key' => 'reason', 'label' => 'Reason', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'returns', 'label' => 'Returns', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'refunded', 'label' => 'Refunded value', 'value' => round(array_sum(array_map(
                    fn ($row) => $row['status'] === 'completed' ? $row['total'] : 0,
                    $rows,
                )), 2), 'format' => 'money'],
                ['key' => 'pending', 'label' => 'Pending returns', 'value' => count(array_filter($rows, fn ($row) => $row['status'] !== 'completed' && $row['status'] !== 'cancelled')), 'format' => 'number'],
            ],
        ];
    }

    private function stocktakeVariances(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('discrepancies as d')
            ->leftJoin('stocktake_jobs as j', 'j.id', '=', 'd.job_id')
            ->leftJoin('product_variants as v', 'v.id', '=', 'd.variant_id')
            ->leftJoin('products as p', 'p.id', '=', 'v.product_id')
            ->where('d.tenant_id', $tenant->id)
            ->whereBetween('d.created_at', [$from, $to])
            ->orderByDesc('d.created_at')
            ->limit($limit)
            ->get([
                'd.created_at',
                'd.original_quantity',
                'd.verified_quantity',
                'd.variance',
                'd.type',
                'd.status',
                'd.resolution',
                'd.resolved_at',
                'j.reference as job_reference',
                'j.title as job_title',
                'v.sku',
                'p.name as product',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'job' => $row->job_reference ?? '—',
                'job_title' => $row->job_title ?? '',
                'sku' => $row->sku ?? '—',
                'product' => $row->product ?? 'Unknown product',
                'original' => round((float) ($row->original_quantity ?? 0), 3),
                'verified' => round((float) ($row->verified_quantity ?? 0), 3),
                'variance' => round((float) ($row->variance ?? 0), 3),
                'type' => $row->type,
                'status' => $row->status,
                'resolution' => $row->resolution ?? '',
                'resolved_at' => $row->resolved_at ? Carbon::parse($row->resolved_at)->toDateString() : '',
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'job', 'label' => 'Job', 'type' => 'string'],
                ['key' => 'job_title', 'label' => 'Job title', 'type' => 'string'],
                ['key' => 'sku', 'label' => 'SKU', 'type' => 'string'],
                ['key' => 'product', 'label' => 'Product', 'type' => 'string'],
                ['key' => 'original', 'label' => 'Expected', 'type' => 'number'],
                ['key' => 'verified', 'label' => 'Counted', 'type' => 'number'],
                ['key' => 'variance', 'label' => 'Variance', 'type' => 'number'],
                ['key' => 'type', 'label' => 'Type', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'resolution', 'label' => 'Resolution', 'type' => 'string'],
                ['key' => 'resolved_at', 'label' => 'Resolved', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'variances', 'label' => 'Variances', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'open', 'label' => 'Open', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'open')), 'format' => 'number'],
                ['key' => 'resolved', 'label' => 'Resolved', 'value' => count(array_filter($rows, fn ($row) => $row['status'] !== 'open')), 'format' => 'number'],
                ['key' => 'absolute_variance', 'label' => 'Absolute variance (units)', 'value' => round(array_sum(array_map(fn ($row) => abs($row['variance']), $rows)), 3), 'format' => 'number'],
            ],
        ];
    }

    private function stocktakeSettlements(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $collectedStatuses = ['succeeded', 'paid', 'completed', 'verified'];

        $rows = DB::table('stocktake_settlement_events as e')
            ->leftJoin('stocktake_jobs as j', 'j.id', '=', 'e.job_id')
            ->where('e.tenant_id', $tenant->id)
            ->whereBetween('e.created_at', [$from, $to])
            ->orderByDesc('e.created_at')
            ->limit($limit)
            ->get([
                'e.created_at',
                'e.event',
                'e.entity_type',
                'e.status',
                'e.amount',
                'e.currency',
                'j.reference as job_reference',
                'j.title as job_title',
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'job' => $row->job_reference ?? '—',
                'job_title' => $row->job_title ?? '',
                'event' => $row->event,
                'entity' => $row->entity_type ?? '',
                'status' => $row->status,
                'amount' => round((float) ($row->amount ?? 0), 2),
                'currency' => $row->currency ?? '',
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'job', 'label' => 'Job', 'type' => 'string'],
                ['key' => 'job_title', 'label' => 'Job title', 'type' => 'string'],
                ['key' => 'event', 'label' => 'Event', 'type' => 'string'],
                ['key' => 'entity', 'label' => 'Entity', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'amount', 'label' => 'Amount', 'type' => 'money'],
                ['key' => 'currency', 'label' => 'Currency', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'events', 'label' => 'Settlement events', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'collected', 'label' => 'Collected', 'value' => round(array_sum(array_map(
                    fn ($row) => in_array($row['status'], $collectedStatuses, true) ? $row['amount'] : 0,
                    $rows,
                )), 2), 'format' => 'money'],
                ['key' => 'failed', 'label' => 'Failed events', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'failed')), 'format' => 'number'],
            ],
        ];
    }

    private function stocktakePayouts(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('stock_taker_payouts as po')
            ->leftJoin('stock_taker_profiles as stp', 'stp.id', '=', 'po.profile_id')
            ->leftJoin('users as u', 'u.id', '=', 'stp.user_id')
            ->join('stocktake_jobs as j', 'j.id', '=', 'po.job_id')
            ->where('j.tenant_id', $tenant->id)
            ->whereBetween('po.created_at', [$from, $to])
            ->orderByDesc('po.created_at')
            ->limit($limit)
            ->get([
                'po.created_at',
                'po.processed_at',
                'po.completed_at',
                'po.amount',
                'po.currency',
                'po.method',
                'po.status',
                'po.provider_reference',
                'j.reference as job_reference',
                DB::raw('COALESCE(u.name, stp.legal_name) as worker'),
            ])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'worker' => $row->worker ?? 'Unknown stock-taker',
                'job' => $row->job_reference ?? '—',
                'amount' => round((float) ($row->amount ?? 0), 2),
                'currency' => $row->currency ?? '',
                'method' => $row->method ?? '',
                'status' => $row->status,
                'processed_at' => $row->processed_at ? Carbon::parse($row->processed_at)->toDateString() : '',
                'completed_at' => $row->completed_at ? Carbon::parse($row->completed_at)->toDateString() : '',
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'worker', 'label' => 'Stock-taker', 'type' => 'string'],
                ['key' => 'job', 'label' => 'Job', 'type' => 'string'],
                ['key' => 'amount', 'label' => 'Amount', 'type' => 'money'],
                ['key' => 'currency', 'label' => 'Currency', 'type' => 'string'],
                ['key' => 'method', 'label' => 'Method', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'processed_at', 'label' => 'Processed', 'type' => 'date'],
                ['key' => 'completed_at', 'label' => 'Completed', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'payouts', 'label' => 'Payouts', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'paid', 'label' => 'Paid out', 'value' => round(array_sum(array_map(
                    fn ($row) => $row['status'] === 'paid' ? $row['amount'] : 0,
                    $rows,
                )), 2), 'format' => 'money'],
                ['key' => 'pending', 'label' => 'Pending/approved', 'value' => count(array_filter($rows, fn ($row) => in_array($row['status'], ['pending', 'pending_approval', 'approved', 'processing'], true))), 'format' => 'number'],
                ['key' => 'failed', 'label' => 'Failed', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'failed')), 'format' => 'number'],
            ],
        ];
    }

    private function supportTickets(Tenant $tenant, Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('support_tickets as t')
            ->leftJoin('users as a', 'a.id', '=', 't.assigned_to')
            ->leftJoin('users as c', 'c.id', '=', 't.created_by')
            ->where('t.tenant_id', $tenant->id)
            ->whereBetween('t.created_at', [$from, $to])
            ->orderByDesc('t.created_at')
            ->limit($limit)
            ->get([
                't.created_at',
                't.reference',
                't.subject',
                't.category',
                't.priority',
                't.status',
                't.sla_due_at',
                't.first_response_at',
                't.resolved_at',
                'a.name as assignee',
                'c.name as requester',
            ])
            ->map(fn ($row) => [
                'created_at' => Carbon::parse($row->created_at)->toDateString(),
                'reference' => $row->reference,
                'subject' => $row->subject,
                'category' => $row->category ?? '',
                'priority' => $row->priority,
                'status' => $row->status,
                'assignee' => $row->assignee ?? 'Unassigned',
                'requester' => $row->requester ?? '—',
                'first_response_at' => $row->first_response_at ? Carbon::parse($row->first_response_at)->toDateString() : '',
                'resolved_at' => $row->resolved_at ? Carbon::parse($row->resolved_at)->toDateString() : '',
                'sla_due_at' => $row->sla_due_at ? Carbon::parse($row->sla_due_at)->toDateString() : '',
            ])
            ->all();

        $open = array_filter($rows, fn ($row) => ! in_array($row['status'], ['resolved', 'closed'], true));

        return [
            'columns' => [
                ['key' => 'created_at', 'label' => 'Created', 'type' => 'date'],
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'subject', 'label' => 'Subject', 'type' => 'string'],
                ['key' => 'category', 'label' => 'Category', 'type' => 'string'],
                ['key' => 'priority', 'label' => 'Priority', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'assignee', 'label' => 'Assignee', 'type' => 'string'],
                ['key' => 'requester', 'label' => 'Requester', 'type' => 'string'],
                ['key' => 'first_response_at', 'label' => 'First response', 'type' => 'date'],
                ['key' => 'resolved_at', 'label' => 'Resolved', 'type' => 'date'],
                ['key' => 'sla_due_at', 'label' => 'SLA due', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'tickets', 'label' => 'Tickets', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'open', 'label' => 'Open', 'value' => count($open), 'format' => 'number'],
                ['key' => 'resolved', 'label' => 'Resolved/closed', 'value' => count($rows) - count($open), 'format' => 'number'],
                ['key' => 'unanswered', 'label' => 'Awaiting first response', 'value' => count(array_filter($open, fn ($row) => $row['first_response_at'] === '')), 'format' => 'number'],
            ],
        ];
    }

    private function platformReport(string $type, Carbon $from, Carbon $to, int $limit): array
    {
        return match ($type) {
            'tenant_activity' => $this->tenantActivity($from, $to, $limit),
            'platform_jobs' => $this->platformJobs($from, $to, $limit),
            'platform_revenue' => $this->platformRevenue($from, $to, $limit),
        };
    }

    private function tenantActivity(Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('tenants as t')
            ->select('t.name', 't.status', 't.operating_mode', 't.industry', 't.created_at')
            ->selectSub(function ($query): void {
                $query->from('tenant_memberships')
                    ->whereColumn('tenant_memberships.tenant_id', 't.id')
                    ->where('tenant_memberships.status', 'active')
                    ->selectRaw('count(*)');
            }, 'members')
            ->selectSub(function ($query) use ($from, $to): void {
                $query->from('stocktake_jobs')
                    ->whereColumn('stocktake_jobs.tenant_id', 't.id')
                    ->whereBetween('stocktake_jobs.created_at', [$from, $to])
                    ->selectRaw('count(*)');
            }, 'jobs')
            ->orderBy('t.name')
            ->limit($limit)
            ->get()
            ->map(fn ($row) => [
                'tenant' => $row->name,
                'status' => $row->status,
                'operating_mode' => $row->operating_mode,
                'industry' => $row->industry,
                'members' => (int) $row->members,
                'jobs' => (int) $row->jobs,
                'joined' => Carbon::parse($row->created_at)->toDateString(),
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'tenant', 'label' => 'Tenant', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'operating_mode', 'label' => 'Mode', 'type' => 'string'],
                ['key' => 'industry', 'label' => 'Industry', 'type' => 'string'],
                ['key' => 'members', 'label' => 'Members', 'type' => 'number'],
                ['key' => 'jobs', 'label' => 'Jobs in period', 'type' => 'number'],
                ['key' => 'joined', 'label' => 'Joined', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'tenants', 'label' => 'Tenants', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'active_tenants', 'label' => 'Active tenants', 'value' => count(array_filter($rows, fn ($row) => $row['status'] === 'active')), 'format' => 'number'],
                ['key' => 'jobs', 'label' => 'Jobs in period', 'value' => array_sum(array_column($rows, 'jobs')), 'format' => 'number'],
            ],
        ];
    }

    private function platformJobs(Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('stocktake_jobs as j')
            ->join('tenants as t', 't.id', '=', 'j.tenant_id')
            ->whereBetween('j.created_at', [$from, $to])
            ->orderByDesc('j.created_at')
            ->limit($limit)
            ->get(['j.reference', 't.name as tenant', 'j.title', 'j.status', 'j.priority', 'j.quote_total', 'j.created_at'])
            ->map(fn ($row) => [
                'reference' => $row->reference,
                'tenant' => $row->tenant,
                'title' => $row->title,
                'status' => $row->status,
                'priority' => $row->priority,
                'quote_total' => round((float) ($row->quote_total ?? 0), 2),
                'created_at' => Carbon::parse($row->created_at)->toDateString(),
            ])
            ->all();

        return [
            'columns' => [
                ['key' => 'reference', 'label' => 'Reference', 'type' => 'string'],
                ['key' => 'tenant', 'label' => 'Tenant', 'type' => 'string'],
                ['key' => 'title', 'label' => 'Title', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'priority', 'label' => 'Priority', 'type' => 'string'],
                ['key' => 'quote_total', 'label' => 'Quote total', 'type' => 'money'],
                ['key' => 'created_at', 'label' => 'Created', 'type' => 'date'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'jobs', 'label' => 'Jobs', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'quoted', 'label' => 'Quoted value', 'value' => round(array_sum(array_column($rows, 'quote_total')), 2), 'format' => 'money'],
            ],
        ];
    }

    private function platformRevenue(Carbon $from, Carbon $to, int $limit): array
    {
        $rows = DB::table('payments as p')
            ->join('tenants as t', 't.id', '=', 'p.tenant_id')
            ->whereBetween('p.created_at', [$from, $to])
            ->orderByDesc('p.created_at')
            ->limit($limit)
            ->get(['p.created_at', 't.name as tenant', 'p.purpose', 'p.method', 'p.status', 'p.amount', 'p.currency'])
            ->map(fn ($row) => [
                'date' => Carbon::parse($row->created_at)->toDateString(),
                'tenant' => $row->tenant,
                'purpose' => $row->purpose,
                'method' => $row->method,
                'status' => $row->status,
                'amount' => round((float) $row->amount, 2),
                'currency' => $row->currency,
            ])
            ->all();

        $collected = array_sum(array_map(
            fn ($row) => in_array($row['status'], ['succeeded', 'paid', 'completed', 'verified'], true) ? $row['amount'] : 0,
            $rows,
        ));

        return [
            'columns' => [
                ['key' => 'date', 'label' => 'Date', 'type' => 'date'],
                ['key' => 'tenant', 'label' => 'Tenant', 'type' => 'string'],
                ['key' => 'purpose', 'label' => 'Purpose', 'type' => 'string'],
                ['key' => 'method', 'label' => 'Method', 'type' => 'string'],
                ['key' => 'status', 'label' => 'Status', 'type' => 'string'],
                ['key' => 'amount', 'label' => 'Amount', 'type' => 'money'],
                ['key' => 'currency', 'label' => 'Currency', 'type' => 'string'],
            ],
            'rows' => $rows,
            'summary' => [
                ['key' => 'payments', 'label' => 'Payments', 'value' => count($rows), 'format' => 'number'],
                ['key' => 'collected', 'label' => 'Collected', 'value' => round($collected, 2), 'format' => 'money'],
                ['key' => 'pending', 'label' => 'Pending value', 'value' => round(array_sum(array_column($rows, 'amount')) - $collected, 2), 'format' => 'money'],
            ],
        ];
    }
}
