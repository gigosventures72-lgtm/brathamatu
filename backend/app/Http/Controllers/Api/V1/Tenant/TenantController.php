<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Controller;
use App\Http\Requests\Tenant\StoreTenantRequest;
use App\Http\Requests\Tenant\UpdateTenantRequest;
use App\Http\Resources\TenantResource;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\AuditLogger;
use App\Services\Capabilities\EntitlementService;
use App\Services\Finance\TenantBillingService;
use App\Services\Tenancy\DefaultHeadOfficeProvisioner;
use App\Services\Tenancy\DomainEngine;
use App\Services\Tenancy\TenantBusinessProfileService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

final class TenantController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        $tenants = $user->isPlatformAdmin()
            ? Tenant::query()->withCount(['members', 'branches'])->latest()->get()
            : Tenant::query()
                ->whereIn('id', $user->memberships()->where('status', 'active')->pluck('tenant_id'))
                ->withCount(['members', 'branches'])
                ->latest()
                ->get();

        return ApiResponse::success(TenantResource::collection($tenants)->resolve());
    }

    public function store(
        StoreTenantRequest $request,
        AuditLogger $audit,
        DefaultHeadOfficeProvisioner $headOffice,
        TenantBusinessProfileService $profiles,
        EntitlementService $entitlements,
        DomainEngine $domains,
    ): JsonResponse {
        /** @var User $user */
        $user = $request->user();

        $tenant = DB::transaction(function () use ($request, $user, $headOffice, $profiles, $entitlements, $domains): Tenant {
            $data = $request->validated();
            $moduleSelection = $data['module_selection'] ?? null;
            $activityCategorySlugs = $data['activity_category_slugs'] ?? [];
            unset($data['module_selection'], $data['activity_category_slugs']);

            $tenant = Tenant::create([
                ...$data,
                'requested_modules' => $profiles->normalizeModuleSelection($moduleSelection),
                'created_by' => $user->id,
                'status' => 'active',
                'timezone' => $request->input('timezone', 'Africa/Nairobi'),
            ]);

            $entitlements->grantCoreBundle($tenant, $user->id);

            $activities = $profiles->createInitialActivities(
                $tenant,
                $activityCategorySlugs,
                $data['industry'] ?? null,
                $user->id,
            );
            $provisioned = $headOffice->provision($tenant);
            $profiles->syncBranchActivities($provisioned['branch'], $tenant, $activities->pluck('uuid')->all());

            $tenant->memberships()->create([
                'user_id' => $user->id,
                'status' => 'active',
                'joined_at' => now(),
            ]);

            $user->assignRole('business-owner', $tenant->id);

            // Every tenant gets a canonical workspace URL (/{slug}) regardless
            // of which flow created it — the public registration path reserves
            // slugs up-front, this path allocates one directly.
            $domains->allocateForTenant($tenant);

            return $tenant;
        });

        $audit->log('tenant.created', $tenant, null, null, ['name' => $tenant->name], $tenant->id);

        return ApiResponse::success(new TenantResource($tenant->loadCount('members')->load('activities.category')), 201);
    }

    public function show(Request $request, Tenant $tenant): JsonResponse
    {
        $this->authorize('view', $tenant);

        $data = (new TenantResource($tenant->loadCount(['members', 'branches'])->load('activities.category')))
            ->resolve($request);

        // Platform billing position is only exposed to platform administrators.
        if ($request->user()?->hasPermission('tenant.view')) {
            $data['billing'] = app(TenantBillingService::class)->summary($tenant);
        }

        return ApiResponse::success($data);
    }

    public function update(
        UpdateTenantRequest $request,
        Tenant $tenant,
        AuditLogger $audit,
        TenantBusinessProfileService $profiles,
        EntitlementService $entitlements,
    ): JsonResponse {
        $this->authorize('update', $tenant);

        $data = $request->validated();

        // Tenant lifecycle status is platform-controlled: members may edit
        // profile fields but must never suspend or reactivate their own tenant.
        if (! $request->user()->isPlatformAdmin()) {
            unset($data['status']);
        }

        $moduleSelectionProvided = array_key_exists('module_selection', $data);
        $existingModules = $tenant->requestedModules();
        if ($moduleSelectionProvided) {
            $requested = $profiles->normalizeModuleSelection($data['module_selection']);
            // Keep the tenant's original module first so the workspace keeps
            // the module order they registered with when modules are added.
            $data['requested_modules'] = array_values(array_unique(array_merge(
                array_values(array_intersect($existingModules, $requested)),
                array_values(array_diff($requested, $existingModules)),
            )));
            unset($data['module_selection']);
        }
        $modeOrder = ['manual' => 0, 'external' => 1, 'brathamatu_pos' => 2];
        if (
            isset($data['operating_mode'])
            && $data['operating_mode'] !== $tenant->operating_mode
            && $modeOrder[$data['operating_mode']] <= ($modeOrder[$tenant->operating_mode] ?? PHP_INT_MAX)
        ) {
            throw ValidationException::withMessages([
                'operating_mode' => [
                    'Operating mode can only be upgraded from Manual / spreadsheets to External POS / ERP or BrathaMatu POS. After upgrading, it cannot be switched to a lower mode.',
                ],
            ]);
        }

        // The POS module and the BrathaMatu POS operating mode are two halves of
        // one upgrade: whichever the customer changes first, the other follows
        // so single-module tenants can upgrade with a single relevant action.
        $effectiveMode = $data['operating_mode'] ?? $tenant->operating_mode;
        $effectiveModules = $data['requested_modules'] ?? $tenant->requestedModules();
        if (in_array('pos', $effectiveModules, true) && $effectiveMode !== 'brathamatu_pos') {
            $data['operating_mode'] = 'brathamatu_pos';
            $effectiveMode = 'brathamatu_pos';
        }
        if ($effectiveMode === 'brathamatu_pos' && ! in_array('pos', $effectiveModules, true)) {
            if ($moduleSelectionProvided) {
                throw ValidationException::withMessages([
                    'module_selection' => ['BrathaMatu POS operating mode requires the POS module to be selected.'],
                ]);
            }
            $data['requested_modules'] = array_values(array_unique([...$effectiveModules, 'pos']));
        }

        // Modules are upgrade-only: a tenant may add modules but can never drop
        // one they already have — downgrades go through the platform team. This
        // runs after operating-mode resolution so the more specific POS-mode
        // error keeps precedence when it applies.
        $finalModules = $data['requested_modules'] ?? $tenant->requestedModules();
        $removedModules = array_values(array_diff($existingModules, $finalModules));
        if ($removedModules !== []) {
            throw ValidationException::withMessages([
                'module_selection' => [
                    'Modules can only be added, not removed. Contact BrathaMatu support to downgrade your plan.',
                ],
            ]);
        }

        $before = $tenant->only(array_keys($data));
        $tenant->update($data);
        $entitlements->syncPosSalesEntitlement($tenant, $request->user()->id);

        if ($tenant->wasChanged()) {
            $audit->log('tenant.updated', $tenant, null, $before, $tenant->only(array_keys($data)), $tenant->id);
        }

        return ApiResponse::success(new TenantResource($tenant->load('activities.category')));
    }
}
