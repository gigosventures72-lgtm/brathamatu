<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Services\Audit\AuditLogger;
use App\Services\Capabilities\EntitlementService;
use App\Services\Reporting\AnalyticsService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

final class IntelligenceController extends Controller
{
    use ChecksTenantAccess;

    public function show(
        Request $request,
        Tenant $tenant,
        string $interface,
        AnalyticsService $analytics,
        EntitlementService $entitlements,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'report.view');

        $requiresPos = in_array($interface, ['demand-forecast', 'pricing-recommendation'], true);
        $requiresStocktaking = $interface === 'variance-anomaly';

        if ($requiresPos && ! $entitlements->isGranted($tenant, 'pos.sales')) {
            abort(403, 'This intelligence interface requires the Point of sale module.');
        }
        if ($requiresStocktaking && ! $tenant->hasRequestedModule('stocktaking')) {
            abort(403, 'This intelligence interface requires the Stock-taking module.');
        }

        $report = match ($interface) {
            'demand-forecast' => $analytics->demandForecast($tenant),
            'variance-anomaly' => $analytics->varianceAnomalies($tenant),
            'pricing-recommendation' => $analytics->pricingSignals($tenant),
            'support-triage' => $analytics->supportTriage($tenant),
            default => throw new NotFoundHttpException('Unknown intelligence interface.'),
        };

        $payload = [
            'interface' => $interface,
            'report_type' => 'intelligence_'.$interface,
            'scope' => 'tenant',
            'tenant' => $tenant->name,
            'period' => [
                'from' => now()->subDays(90)->toDateString(),
                'to' => now()->toDateString(),
            ],
            'columns' => $report['columns'],
            'rows' => $report['rows'],
            'summary' => $report['summary'],
            'row_count' => count($report['rows']),
            'generated_at' => now()->toIso8601String(),
        ];

        $audit->log('intelligence.executed', null, null, null, [
            'interface' => $interface,
            'row_count' => $payload['row_count'],
        ], $tenant->id, $request->user()->id);

        return ApiResponse::success($payload);
    }
}
