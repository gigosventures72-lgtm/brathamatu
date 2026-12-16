<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\TenantDomain;
use App\Services\Audit\AuditLogger;
use App\Services\Tenancy\TenantDomainVerification;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class TenantDomainController extends Controller
{
    use ChecksTenantAccess;

    public function index(Request $request, Tenant $tenant, TenantDomainVerification $verification): JsonResponse
    {
        $this->assertCan($request, $tenant, 'tenant.view');

        $record = TenantDomain::query()->where('tenant_id', $tenant->id)->first();

        return ApiResponse::success($record === null ? null : $verification->payload($record));
    }

    public function claim(
        Request $request,
        Tenant $tenant,
        TenantDomainVerification $verification,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');

        $data = $request->validate([
            'domain' => ['required', 'string', 'max:253'],
        ]);

        $record = $verification->claim($tenant, $data['domain']);
        $audit->log(
            'tenant.domain.claimed',
            $record,
            null,
            null,
            ['custom_domain' => $record->custom_domain],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($verification->payload($record));
    }

    public function verify(
        Request $request,
        Tenant $tenant,
        TenantDomainVerification $verification,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');

        $result = $verification->verify($tenant);
        $record = $result['record'];

        if (! $result['matched']) {
            return ApiResponse::error(
                'DOMAIN_VERIFICATION_FAILED',
                'The verification TXT record was not found yet. DNS changes can take time to propagate.',
                422,
                ['domain' => ['Expected TXT record '.$record->verification_token.' at _brathamatu-verification.'.$record->custom_domain.'.']],
            );
        }

        $audit->log(
            'tenant.domain.verified',
            $record,
            null,
            ['verification_status' => 'unverified'],
            ['verification_status' => 'verified'],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($verification->payload($record));
    }

    public function remove(
        Request $request,
        Tenant $tenant,
        TenantDomainVerification $verification,
        AuditLogger $audit,
    ): JsonResponse {
        $this->assertCan($request, $tenant, 'tenant.update');

        $previous = TenantDomain::query()
            ->where('tenant_id', $tenant->id)
            ->whereNotNull('custom_domain')
            ->firstOrFail()
            ->custom_domain;
        $record = $verification->remove($tenant);
        $audit->log(
            'tenant.domain.removed',
            $record,
            null,
            ['custom_domain' => $previous],
            ['custom_domain' => null],
            $tenant->id,
            $request->user()->id,
        );

        return ApiResponse::success($verification->payload($record));
    }
}
