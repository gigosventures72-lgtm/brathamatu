<?php

namespace App\Services\Pos;

use App\Models\Branch;
use App\Models\IndustryCategory;
use App\Models\IndustryTaxonomyVersion;
use App\Models\InventoryBalance;
use App\Models\InventoryBatch;
use App\Models\InventoryMovement;
use App\Models\InventoryMovementLine;
use App\Models\PosCashDifference;
use App\Models\PosCustomer;
use App\Models\PosDiscountRequest;
use App\Models\PosPurchase;
use App\Models\PosPurchaseItem;
use App\Models\PosReceipt;
use App\Models\PosReturn;
use App\Models\PosReturnItem;
use App\Models\PosSale;
use App\Models\PosSaleItem;
use App\Models\PosSalePayment;
use App\Models\PosShift;
use App\Models\PosSupplier;
use App\Models\PosTerminal;
use App\Models\PosTransfer;
use App\Models\PosTransferItem;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\ProductPriceOverride;
use App\Models\ProductVariant;
use App\Models\StockLocation;
use App\Models\Tenant;
use App\Models\TenantActivity;
use App\Models\User;
use App\Services\Catalogue\ActivityCatalogueService;
use App\Services\Notifications\NotificationService;
use App\Services\Operations\ActivityContextResolver;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

final class PosService
{
    public function __construct(
        private readonly PosProfileRegistry $profiles,
        private readonly ActivityContextResolver $activityContext,
        private readonly ActivityCatalogueService $activityCatalogue,
        private readonly DiscountService $discounts,
        private readonly PosMpesaService $mpesa,
        private readonly PosOperatingHours $operatingHours,
        private readonly PosFraudDetectionService $fraud,
        private readonly NotificationService $notifications,
        private readonly LoyaltyService $loyalty,
    ) {}

    public function listTerminals(Tenant $tenant, ?User $user = null): array
    {
        $scopeIds = $user?->terminalScopeIds($tenant->id);

        return PosTerminal::where('tenant_id', $tenant->id)
            ->when($scopeIds !== null, fn ($query) => $query->whereIn('id', $scopeIds))
            ->with('tenant.paymentSettings')
            ->orderBy('name')
            ->get()
            ->map(fn (PosTerminal $terminal) => $this->terminalPayload($terminal))
            ->all();
    }

    /**
     * Cashiers restricted to specific tills (via member terminal scopes) may
     * only trade on those terminals. Unscoped users (null) keep full access.
     */
    private function assertTerminalScopeAllows(User $user, Tenant $tenant, ?PosTerminal $terminal): void
    {
        if ($terminal === null) {
            return;
        }

        $scopeIds = $user->terminalScopeIds($tenant->id);
        if ($scopeIds !== null && ! in_array($terminal->id, $scopeIds, true)) {
            throw ValidationException::withMessages([
                'terminal_id' => ['You do not have access to this terminal. Ask a manager to update your terminal access.'],
            ]);
        }
    }

    public function listActivities(Tenant $tenant, string $terminalUuid, User $user): array
    {
        $terminal = PosTerminal::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $terminalUuid)
            ->first();

        if ($terminal === null) {
            throw ValidationException::withMessages([
                'terminal_id' => ['Select a POS terminal belonging to this business.'],
            ]);
        }

        $this->assertTerminalScopeAllows($user, $tenant, $terminal);

        $activities = $this->activityContext->activeActivities($tenant, $user);
        $assignedIds = $this->activityContext->assignedActivityIds($tenant, $terminal)
            ->filter(fn (int $id): bool => $activities->contains('id', $id))
            ->values();

        $default = $assignedIds->count() === 1
            ? $activities->firstWhere('id', $assignedIds->first())
            : ($activities->count() === 1 ? $activities->first() : null);

        return [
            'terminal_id' => $terminal->uuid,
            'default_activity_id' => $default?->uuid,
            'selection_required' => $default === null && $activities->count() > 1,
            'activities' => $activities->map(fn (TenantActivity $activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'is_primary' => (bool) $activity->is_primary,
                'assigned_to_terminal' => $assignedIds->contains($activity->id),
            ])->values()->all(),
        ];
    }

    public function listCategories(Tenant $tenant): array
    {
        return ProductCategory::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->with(['parent:id,uuid'])
            ->withCount('products')
            ->orderBy('name')
            ->get()
            ->map(fn (ProductCategory $category): array => [
                'id' => $category->uuid,
                'parent_id' => $category->parent?->uuid,
                'name' => $category->name,
                'products_count' => $category->products_count,
            ])
            ->all();
    }

    public function searchProducts(Tenant $tenant, array $filters, ?User $user = null): array
    {
        $terminal = null;
        if (! empty($filters['terminal_id'])) {
            $terminal = PosTerminal::query()
                ->where('tenant_id', $tenant->id)
                ->where('uuid', $filters['terminal_id'])
                ->first();

            if (! $terminal) {
                throw ValidationException::withMessages([
                    'terminal_id' => ['Select a POS terminal belonging to this business.'],
                ]);
            }

            if ($user !== null) {
                $this->assertTerminalScopeAllows($user, $tenant, $terminal);
            }
        }

        $activity = $terminal !== null
            ? $this->activityContext->resolve($tenant, $terminal, $filters['activity_id'] ?? null, $user)
            : null;
        $activeActivities = $this->activityContext->activeActivities($tenant, $user);
        $assignedActivityIds = $terminal !== null
            ? $this->activityContext->assignedActivityIds($tenant, $terminal)
                ->filter(fn (int $id): bool => $activeActivities->contains('id', $id))
                ->values()
            : collect();

        $query = Product::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'active')
            ->with([
                'category',
                'variants' => fn ($variants) => $variants
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->with(['baseUnit', 'barcodes']),
            ])
            ->when($filters['search'] ?? null, function ($products, $search) use ($tenant): void {
                $products->where(function ($matches) use ($search, $tenant): void {
                    $matches->where('name', 'like', "%{$search}%")
                        ->orWhere('brand', 'like', "%{$search}%")
                        ->orWhereHas('variants', fn ($variants) => $variants
                            ->where('tenant_id', $tenant->id)
                            ->where(fn ($variant) => $variant
                                ->where('sku', 'like', "%{$search}%")
                                ->orWhere('name', 'like', "%{$search}%")
                                ->orWhere('attributes->subcategory', 'like', "%{$search}%")))
                        ->orWhereHas('variants.barcodes', fn ($barcodes) => $barcodes
                            ->where('tenant_id', $tenant->id)
                            ->where('barcode', 'like', "%{$search}%"));
                });
            })
            ->when($filters['brand'] ?? null, fn ($products, $brand) => $products->where('brand', 'like', "%{$brand}%"))
            ->when($filters['category'] ?? null, function ($products, $category) use ($tenant): void {
                $selectedCategory = ProductCategory::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('uuid', $category)
                    ->first();

                if ($selectedCategory !== null) {
                    $categoryIds = $this->categoryDescendantIds($tenant, $selectedCategory->id);

                    $products->whereIn('category_id', $categoryIds);

                    return;
                }

                $namedCategoryIds = ProductCategory::query()
                    ->where('tenant_id', $tenant->id)
                    ->where('name', $category)
                    ->pluck('id');

                $categoryIds = $namedCategoryIds
                    ->flatMap(fn (int $id): array => $this->categoryDescendantIds($tenant, $id))
                    ->unique()
                    ->values();

                $products->whereIn('category_id', $categoryIds);
            })
            ->when($filters['letter'] ?? null, function ($products, $letter): void {
                if (strtoupper($letter) === '#') {
                    $products->whereRaw("name REGEXP '^[^A-Za-z]'");
                } else {
                    $products->where('name', 'like', strtoupper($letter).'%');
                }
            })
            ->when($activity !== null, fn ($products) => $products->whereHas(
                'activities',
                fn ($activities) => $activities
                    ->where('tenant_activities.id', $activity->id)
                    ->where('product_activities.is_available', true),
            ))
            ->whereHas('variants', fn ($variants) => $variants
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->orderBy('name');

        if ($terminal !== null
            && $terminal->branch_id !== null
            && InventoryBalance::query()->where('tenant_id', $tenant->id)->whereNotNull('branch_id')->exists()) {
            $query->where(function ($products) use ($tenant, $terminal): void {
                $products->whereExists(function ($branchStock) use ($tenant, $terminal): void {
                    $branchStock->selectRaw('1')
                        ->from('product_variants as pos_variants')
                        ->join('inventory_balances as pos_balances', 'pos_balances.variant_id', '=', 'pos_variants.id')
                        ->whereColumn('pos_variants.product_id', 'products.id')
                        ->where('pos_variants.tenant_id', $tenant->id)
                        ->where('pos_balances.tenant_id', $tenant->id)
                        ->where(function ($scope) use ($terminal): void {
                            $scope->where('pos_balances.branch_id', $terminal->branch_id)
                                ->orWhereNull('pos_balances.branch_id');
                        });
                })->orWhereNotExists(function ($unstockedProduct) use ($tenant): void {
                    $unstockedProduct->selectRaw('1')
                        ->from('product_variants as pos_variants')
                        ->join('inventory_balances as pos_balances', 'pos_balances.variant_id', '=', 'pos_variants.id')
                        ->whereColumn('pos_variants.product_id', 'products.id')
                        ->where('pos_variants.tenant_id', $tenant->id)
                        ->where('pos_balances.tenant_id', $tenant->id);
                });
            });
        }

        $page = $query->paginate($filters['per_page'] ?? 50);
        // Buying cost is management data — cashiers and portal shoppers never see it.
        $includeCost = $user !== null && $this->canViewSaleProfit($user, $tenant);
        $products = collect($page->items())->map(function (Product $product) use ($activity, $includeCost, $tenant, $terminal): array {
            $variants = $product->variants->map(function (ProductVariant $variant) use ($activity, $tenant, $terminal): array {
                $primaryBarcode = $variant->barcodes->firstWhere('is_primary', true)
                    ?? $variant->barcodes->first();

                return [
                    'id' => $variant->uuid,
                    'name' => $variant->name,
                    'sku' => $variant->sku,
                    'status' => $variant->status,
                    'base_unit' => $variant->baseUnit?->code,
                    'attributes' => (object) ($variant->attributes ?? []),
                    'barcodes' => $variant->barcodes->map(fn ($barcode) => [
                        'id' => $barcode->uuid,
                        'barcode' => $barcode->barcode,
                        'type' => $barcode->type,
                        'is_primary' => (bool) $barcode->is_primary,
                    ])->values(),
                    'barcode' => $primaryBarcode?->barcode,
                    'selling_price' => $this->configuredSellingPrice(
                        $variant,
                        $activity,
                        $this->locationPriceOverride($tenant, $variant->id, $terminal?->id, $terminal?->branch_id),
                    ),
                    'second_price' => $this->configuredSecondPrice($variant),
                ];
            })->values();
            $primary = $variants->first();

            return [
                'id' => $product->uuid,
                'name' => $product->name,
                'image_url' => $product->publicImageUrl(),
                'brand' => $product->brand,
                'category' => $product->category ? [
                    'id' => $product->category->uuid,
                    'name' => $product->category->name,
                ] : null,
                'description' => $product->description,
                'tracking_mode' => $product->tracking_mode,
                'pos_options' => $product->pos_options ?? [],
                'status' => $product->status,
                'sku' => $primary['sku'] ?? null,
                'barcode' => $primary['barcode'] ?? null,
                'base_unit' => $primary['base_unit'] ?? null,
                'variants_count' => $variants->count(),
                'cost_price' => $includeCost && $product->cost_price !== null ? (float) $product->cost_price : null,
                'variants' => $variants,
            ];
        })->values()->all();

        return [
            'products' => $products,
            'pagination' => [
                'current_page' => $page->currentPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
                'last_page' => $page->lastPage(),
            ],
            'terminal_id' => $terminal?->uuid,
            'branch_id' => $terminal?->branch?->uuid,
            'activity' => $activity !== null ? [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'is_primary' => (bool) $activity->is_primary,
            ] : null,
            'activities' => $activeActivities->map(fn (TenantActivity $item): array => [
                'id' => $item->uuid,
                'name' => $item->name,
                'is_primary' => (bool) $item->is_primary,
                'assigned_to_terminal' => $assignedActivityIds->contains($item->id),
            ])->values()->all(),
            'activity_selection_required' => $terminal !== null
                && $activity === null
                && $activeActivities->count() > 1,
        ];
    }

    public function createTerminal(Tenant $tenant, array $data, User $user): array
    {
        $data = $this->applyIndustryCategoryProfile($data);
        $profile = $this->profiles->validateTerminalProfile($data);
        $terminal = PosTerminal::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $this->resolveBranchId($data['branch_id'] ?? null, $tenant->id),
            'name' => $data['name'],
            'device_id' => $data['device_id'] ?? null,
            'profile_key' => $profile['profile_key'],
            'profile_settings' => $profile['profile_settings'],
            'cart_mode' => $profile['cart_mode'],
            'status' => $data['status'] ?? 'active',
            'notes' => $data['notes'] ?? null,
        ]);

        return $this->terminalPayload($terminal);
    }

    public function updateTerminal(PosTerminal $terminal, array $data): array
    {
        $data = $this->applyIndustryCategoryProfile($data, $terminal);
        if (array_key_exists('branch_id', $data)) {
            $data['branch_id'] = $this->resolveBranchId($data['branch_id'], $terminal->tenant_id);
        }
        if (array_key_exists('profile_key', $data)
            || array_key_exists('cart_mode', $data)
            || array_key_exists('profile_settings', $data)) {
            $profile = $this->profiles->validateTerminalProfile([
                'profile_key' => $data['profile_key'] ?? $terminal->profile_key,
                'cart_mode' => $data['cart_mode'] ?? $terminal->cart_mode,
                'profile_settings' => $data['profile_settings'] ?? $terminal->profile_settings,
            ]);
            $data = array_merge($data, $profile);
        }

        $terminal->update($data);

        return $this->terminalPayload($terminal->fresh());
    }

    private function applyIndustryCategoryProfile(array $data, ?PosTerminal $terminal = null): array
    {
        $categorySlug = $data['industry_category_slug']
            ?? $terminal?->profile_settings['industry_category_slug']
            ?? null;
        $profileSettings = $data['profile_settings'] ?? $terminal?->profile_settings ?? [];
        if (! is_array($profileSettings)) {
            throw ValidationException::withMessages([
                'profile_settings' => ['Profile settings must be a JSON object.'],
            ]);
        }

        foreach ([
            'industry_category_slug',
            'industry_category_name',
            'suggested_capabilities',
            'configuration_pack_refs',
            'suggested_catalogue_attributes',
            'risk_classification',
        ] as $reservedKey) {
            unset($profileSettings[$reservedKey]);
        }

        if ($categorySlug === null) {
            unset($data['industry_category_slug']);
            if (array_key_exists('profile_settings', $data)) {
                $data['profile_settings'] = $profileSettings;
            }

            return $data;
        }

        $versionId = IndustryTaxonomyVersion::query()
            ->where('status', 'active')
            ->latest('id')
            ->value('id');
        $category = IndustryCategory::query()
            ->with('parent')
            ->where('industry_taxonomy_version_id', $versionId)
            ->where('slug', $categorySlug)
            ->where('status', 'active')
            ->first();

        if ($category === null) {
            throw ValidationException::withMessages([
                'industry_category_slug' => ['Choose an active category from the published industry directory.'],
            ]);
        }

        $profile = $this->profiles->forIndustryCategory($category);
        $data['profile_key'] = $profile['profile_key'];
        $data['cart_mode'] = $profile['cart_mode'];
        $data['profile_settings'] = [
            ...$profileSettings,
            'industry_category_slug' => $category->slug,
            'industry_category_name' => $category->name,
            'suggested_capabilities' => $category->suggested_capabilities ?? [],
            'configuration_pack_refs' => $category->configuration_pack_refs ?? [],
            'suggested_catalogue_attributes' => $category->suggested_catalogue_attributes ?? [],
            'risk_classification' => $category->risk_classification,
        ];
        unset($data['industry_category_slug']);

        return $data;
    }

    public function openShift(PosTerminal $terminal, array $data, User $user, ?string $idempotencyKey = null): array
    {
        $this->assertTerminalScopeAllows($user, $terminal->tenant, $terminal);
        $this->operatingHours->assertOpen($terminal->tenant, 'open a shift', $user, $terminal);

        $hash = $idempotencyKey === null ? null : hash('sha256', json_encode([
            'terminal_id' => $terminal->uuid,
            'opening_float' => (float) ($data['opening_float'] ?? 0),
            'notes' => $data['notes'] ?? null,
        ], JSON_UNESCAPED_SLASHES));

        return DB::transaction(function () use ($terminal, $data, $user, $idempotencyKey, $hash): array {
            $lockedTerminal = PosTerminal::whereKey($terminal->id)->lockForUpdate()->firstOrFail();

            if ($idempotencyKey !== null) {
                $existing = PosShift::where('tenant_id', $lockedTerminal->tenant_id)
                    ->where('idempotency_key', $idempotencyKey)
                    ->lockForUpdate()
                    ->first();
                if ($existing !== null) {
                    if (! hash_equals((string) $existing->request_hash, (string) $hash)) {
                        throw ValidationException::withMessages([
                            'Idempotency-Key' => ['This idempotency key was already used for different shift details.'],
                        ]);
                    }

                    return $this->shiftPayload($existing->fresh('sales'));
                }
            }

            // Cashiers are bound to one terminal per shift: an open shift must
            // be closed before another terminal can be opened. Managers keep
            // the freedom to oversee multiple tills.
            if (! $user->hasPermission('pos.manage', $lockedTerminal->tenant_id)) {
                $openShift = PosShift::where('tenant_id', $lockedTerminal->tenant_id)
                    ->where('opened_by', $user->id)
                    ->where('status', 'open')
                    ->with('terminal:id,name')
                    ->first();

                if ($openShift !== null) {
                    $detail = $openShift->terminal_id === $lockedTerminal->id
                        ? 'You already have an open shift on this terminal.'
                        : 'You already have an open shift on "'.$openShift->terminal?->name.'".';

                    throw ValidationException::withMessages([
                        'terminal' => [$detail.' Close your current shift before switching terminals.'],
                    ]);
                }
            }

            if (PosShift::where('terminal_id', $lockedTerminal->id)
                ->where('status', 'open')
                ->exists()) {
                throw ValidationException::withMessages(['terminal' => ['Terminal already has an open shift.']]);
            }

            $openingFloat = (float) ($data['opening_float'] ?? 0);

            $shift = PosShift::create([
                'tenant_id' => $lockedTerminal->tenant_id,
                'terminal_id' => $lockedTerminal->id,
                'opened_by' => $user->id,
                'opening_float' => $openingFloat,
                'expected_cash' => $openingFloat,
                'status' => 'open',
                'opened_at' => now(),
                'notes' => $data['notes'] ?? null,
                'idempotency_key' => $idempotencyKey,
                'request_hash' => $hash,
            ]);

            return $this->shiftPayload($shift->fresh('sales'));
        });
    }

    public function closeShift(PosShift $shift, array $data, User $user): array
    {
        return DB::transaction(function () use ($shift, $data, $user): array {
            // Lock the shift row so a sale committing mid-close cannot leave
            // the expected cash computed from stale totals.
            $shift = PosShift::whereKey($shift->id)->lockForUpdate()->firstOrFail();

            if ($shift->status !== 'open') {
                throw ValidationException::withMessages(['shift' => ['Shift is not open.']]);
            }

            if ($shift->opened_by !== null && $shift->opened_by !== $user->id) {
                throw ValidationException::withMessages([
                    'shift' => ['Only the cashier who opened this shift can close it.'],
                ]);
            }

            $actualCash = (float) ($data['actual_cash'] ?? 0);
            $expectedCash = (float) $shift->opening_float + $shift->totalCashSales() - $shift->totalCashRefunds();
            $variance = $actualCash - $expectedCash;

            $shift->update([
                'closed_by' => $user->id,
                'actual_cash' => $actualCash,
                'expected_cash' => $expectedCash,
                'cash_variance' => $variance,
                'status' => 'closed',
                'closed_at' => now(),
                'notes' => $data['notes'] ?? $shift->notes,
            ]);

            // Record cash difference if there's a variance
            if (abs($variance) > 0.01) {
                $this->recordCashDifference($shift, $user, $variance, $expectedCash, $actualCash, $data);
            }

            try {
                $this->fraud->afterShiftClose($shift);
            } catch (\Throwable $exception) {
                report($exception);
            }

            return $this->shiftPayload($shift->fresh('sales'));
        });
    }

    private function recordCashDifference(PosShift $shift, User $user, float $variance, float $expectedCash, float $actualCash, array $data): void
    {
        $type = $variance > 0 ? 'overage' : 'shortage';
        $amount = abs($variance);

        $difference = PosCashDifference::create([
            'tenant_id' => $shift->tenant_id,
            'shift_id' => $shift->id,
            'user_id' => $shift->opened_by ?? $user->id,
            'type' => $type,
            'amount' => $amount,
            'expected_amount' => $expectedCash,
            'actual_amount' => $actualCash,
            'variance' => $variance,
            'reason' => $data['variance_reason'] ?? null,
            'explanation' => $data['variance_explanation'] ?? null,
            'status' => 'pending',
        ]);

        $this->notifyCashDifferenceAdmins(Tenant::findOrFail($shift->tenant_id), $shift, $difference, $user);
    }

    /**
     * Alert managers the moment a shift closes with a cash shortage or
     * overage, so the difference can be reviewed and accepted promptly.
     * The cashier who closed the shift is excluded — they already know.
     */
    private function notifyCashDifferenceAdmins(Tenant $tenant, PosShift $shift, PosCashDifference $difference, User $user): void
    {
        $admins = User::query()
            ->where('id', '!=', $user->id)
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $cashierName = $difference->user?->name ?? $user->name;
        $terminalName = $shift->terminal?->name ?? 'a terminal';
        $label = $difference->type === 'shortage' ? 'shortage' : 'overage';
        $reason = $difference->reason ? " Reason given: {$difference->reason}." : '';

        $this->notifications->notify(
            $admins,
            'pos_alerts',
            "Cash {$label} — {$cashierName}",
            "{$cashierName} closed a shift on {$terminalName} with a cash {$label} of "
                .number_format((float) $difference->amount, 2)
                .' (expected '.number_format((float) $difference->expected_amount, 2)
                .', counted '.number_format((float) $difference->actual_amount, 2).').'
                .$reason.' Review and accept or reject it under Cash differences.',
            [
                'event' => 'pos_cash_difference',
                'cash_difference_id' => $difference->uuid,
                'shift_id' => $shift->uuid,
                'terminal_name' => $terminalName,
                'cashier_name' => $cashierName,
                'type' => $difference->type,
                'amount' => (float) $difference->amount,
                'expected_amount' => (float) $difference->expected_amount,
                'actual_amount' => (float) $difference->actual_amount,
                'variance' => (float) $difference->variance,
                'reason' => $difference->reason,
            ],
            $tenant->id,
        );
    }

    /**
     * @return array{paginator: LengthAwarePaginator, stats: array{pending_count: int, total_overage: float, total_shortage: float}}
     */
    public function listCashDifferences(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $query = PosCashDifference::where('tenant_id', $tenant->id)
            ->orderByDesc('created_at');

        if (! empty($filters['user_id'])) {
            $query->where('user_id', $filters['user_id']);
        }

        if (! empty($filters['type'])) {
            $query->where('type', $filters['type']);
        }

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        if (! empty($filters['date_from'])) {
            $query->where('created_at', '>=', Carbon::parse($filters['date_from'])->startOfDay());
        }

        if (! empty($filters['date_to'])) {
            $query->where('created_at', '<', Carbon::parse($filters['date_to'])->addDay()->startOfDay());
        }

        $statsQuery = clone $query;
        $stats = [
            'pending_count' => (clone $statsQuery)->where('status', 'pending')->count(),
            'total_overage' => round((float) (clone $statsQuery)->where('type', 'overage')->sum('amount'), 2),
            'total_shortage' => round((float) (clone $statsQuery)->where('type', 'shortage')->sum('amount'), 2),
        ];

        $paginator = $query
            ->with(['shift.terminal', 'user', 'approvedBy', 'redeemedBy'])
            ->paginate($perPage)
            ->withQueryString();
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosCashDifference $diff) => $this->cashDifferencePayload($diff)),
        );

        return ['paginator' => $paginator, 'stats' => $stats];
    }

    public function approveCashDifference(Tenant $tenant, PosCashDifference $difference, User $approver): array
    {
        $this->assertTenant($tenant, $difference);

        if ($difference->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ['Cash difference is not pending approval.']]);
        }

        $difference->update([
            'status' => 'approved',
            'approved_by' => $approver->id,
            'approved_at' => now(),
        ]);

        return $this->cashDifferencePayload($difference->fresh());
    }

    public function rejectCashDifference(Tenant $tenant, PosCashDifference $difference, User $approver, string $reason): array
    {
        $this->assertTenant($tenant, $difference);

        if ($difference->status !== 'pending') {
            throw ValidationException::withMessages(['status' => ['Cash difference is not pending approval.']]);
        }

        $difference->update([
            'status' => 'rejected',
            'approved_by' => $approver->id,
            'approved_at' => now(),
            'explanation' => $reason,
        ]);

        return $this->cashDifferencePayload($difference->fresh());
    }

    /**
     * Mark a shortage/overage as settled once the cause has been resolved —
     * e.g. the cashier repaid the loss, lost-and-found money was recovered,
     * or a manager wrote it off. Only management (`pos.manage`) can redeem —
     * a cashier cannot settle their own difference.
     *
     * @param  array{resolution_method?: ?string, resolution_note?: ?string}  $data
     */
    public function redeemCashDifference(Tenant $tenant, PosCashDifference $difference, User $user, array $data = []): array
    {
        $this->assertTenant($tenant, $difference);

        if (! in_array($difference->status, ['pending', 'approved'], true)) {
            throw ValidationException::withMessages(['status' => ['Only pending or approved cash differences can be redeemed.']]);
        }

        if (! $user->hasPermission('pos.manage', $tenant->id)) {
            throw ValidationException::withMessages(['difference' => ['Only a manager can redeem a cash difference.']]);
        }

        $difference->update([
            'status' => 'redeemed',
            'resolution_method' => $data['resolution_method'] ?? null,
            'resolution_note' => $data['resolution_note'] ?? null,
            'redeemed_by' => $user->id,
            'redeemed_at' => now(),
        ]);

        return $this->cashDifferencePayload($difference->fresh(['redeemedBy']));
    }

    public function cashierPerformance(Tenant $tenant, ?string $dateFrom = null, ?string $dateTo = null): array
    {
        $query = PosCashDifference::where('tenant_id', $tenant->id)
            ->with(['user', 'shift.terminal'])
            ->orderByDesc('created_at');

        if ($dateFrom) {
            $query->where('created_at', '>=', Carbon::parse($dateFrom)->startOfDay());
        }

        if ($dateTo) {
            $query->where('created_at', '<', Carbon::parse($dateTo)->addDay()->startOfDay());
        }

        $differences = $query->get();

        return $differences
            ->groupBy('user_id')
            ->map(function ($userDifferences, $userId) {
                $user = $userDifferences->first()->user;
                $overages = $userDifferences->where('type', 'overage');
                $shortages = $userDifferences->where('type', 'shortage');

                return [
                    'user_id' => $user?->uuid,
                    'user_name' => $user?->name ?? 'Unknown',
                    'total_differences' => $userDifferences->count(),
                    'overage_count' => $overages->count(),
                    'shortage_count' => $shortages->count(),
                    'total_overage_amount' => (float) $overages->sum('amount'),
                    'total_shortage_amount' => (float) $shortages->sum('amount'),
                    'net_variance' => (float) ($overages->sum('amount') - $shortages->sum('amount')),
                    'pending_count' => $userDifferences->where('status', 'pending')->count(),
                    'approved_count' => $userDifferences->where('status', 'approved')->count(),
                    'rejected_count' => $userDifferences->where('status', 'rejected')->count(),
                    'redeemed_count' => $userDifferences->where('status', 'redeemed')->count(),
                    'last_difference_at' => $userDifferences->first()->created_at?->toIso8601String(),
                ];
            })
            ->sortByDesc('total_differences')
            ->values()
            ->all();
    }

    private function cashDifferencePayload(PosCashDifference $difference): array
    {
        return [
            'id' => $difference->uuid,
            'shift_id' => $difference->shift?->uuid,
            'terminal_name' => $difference->shift?->terminal?->name,
            'user_id' => $difference->user?->uuid,
            'user_name' => $difference->user?->name,
            'type' => $difference->type,
            'amount' => (float) $difference->amount,
            'expected_amount' => (float) $difference->expected_amount,
            'actual_amount' => (float) $difference->actual_amount,
            'variance' => (float) $difference->variance,
            'reason' => $difference->reason,
            'explanation' => $difference->explanation,
            'status' => $difference->status,
            'approved_by' => $difference->approvedBy?->name,
            'approved_at' => $difference->approved_at?->toIso8601String(),
            'resolution_method' => $difference->resolution_method,
            'resolution_note' => $difference->resolution_note,
            'redeemed_by' => $difference->redeemedBy?->name,
            'redeemed_at' => $difference->redeemed_at?->toIso8601String(),
            'created_at' => $difference->created_at?->toIso8601String(),
        ];
    }

    public function createSale(Tenant $tenant, array $data, User $user, ?string $idempotencyKey = null): array
    {
        $terminal = PosTerminal::query()
            ->where('uuid', $data['terminal_id'] ?? '')
            ->where('tenant_id', $tenant->id)
            ->first();
        $this->operatingHours->assertOpen($tenant, 'complete a sale', $user, $terminal);

        $hash = $idempotencyKey === null ? null : hash('sha256', json_encode([
            'tenant_id' => $tenant->uuid,
            'sale' => $data,
        ], JSON_UNESCAPED_SLASHES));

        $outcome = DB::transaction(function () use ($tenant, $data, $user, $idempotencyKey, $hash): array {
            if ($idempotencyKey !== null) {
                $existing = PosSale::where('tenant_id', $tenant->id)
                    ->where('idempotency_key', $idempotencyKey)
                    ->lockForUpdate()
                    ->first();
                if ($existing !== null) {
                    if (! hash_equals((string) $existing->request_hash, (string) $hash)) {
                        throw ValidationException::withMessages([
                            'Idempotency-Key' => ['This idempotency key was already used for different POS sale details.'],
                        ]);
                    }

                    return [
                        'created' => false,
                        'payload' => $this->salePayload($existing->fresh([
                            'items.variant.product',
                            'payments',
                            'receipt',
                            'terminal',
                            'activity',
                            'shift',
                            'user',
                            'customer',
                            'discountRequest',
                        ]), $this->canViewSaleProfit($user, $tenant)),
                    ];
                }
            }

            return [
                'created' => true,
                'payload' => $this->createSaleWithinTransaction($tenant, $data, $user, $idempotencyKey, $hash),
            ];
        });

        $payload = $outcome['payload'];
        if ($outcome['created'] && ($payload['used_second_price'] ?? false)) {
            $this->notifySecondPriceSaleAdmins($tenant, $payload, $user);
        }
        if ($outcome['created'] && ($payload['used_custom_price'] ?? false)) {
            $this->notifyPriceOverrideSaleAdmins($tenant, $payload, $user);
        }

        return $this->attachMpesaResult($tenant, $payload, $data['mpesa_phone'] ?? null);
    }

    /**
     * After the sale commits, fire real STK pushes for mpesa tenders when the
     * tenant has Daraja credentials. Runs outside the DB transaction so the
     * provider HTTP call never holds row locks.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    private function attachMpesaResult(Tenant $tenant, array $payload, ?string $phone): array
    {
        $sale = PosSale::query()
            ->where('tenant_id', $tenant->id)
            ->where('uuid', $payload['id'] ?? '')
            ->first();

        if ($sale === null) {
            return $payload;
        }

        $mpesa = $this->mpesa->pushForSale($sale, is_string($phone) ? $phone : null);
        if ($mpesa !== null) {
            $payload['mpesa'] = $mpesa;
            $tenders = PosSalePayment::query()
                ->where('sale_id', $sale->id)
                ->get()
                ->keyBy('uuid');
            foreach ($payload['payments'] ?? [] as $index => $payment) {
                $tender = $tenders->get($payment['id'] ?? '');
                if ($tender !== null) {
                    $payload['payments'][$index]['status'] = $tender->status;
                    $payload['payments'][$index]['provider_reference'] = $tender->provider_reference;
                    $payload['payments'][$index]['reference'] = $tender->reference;
                    $payload['payments'][$index]['phone'] = $tender->phone;
                }
            }
        }

        return $payload;
    }

    /**
     * After a credit collection commits, fire STK pushes for any mpesa tenders
     * that chose the STK channel. Runs outside the DB transaction so the
     * provider HTTP call never holds row locks.
     *
     * @param  array<string, mixed>  $payload
     * @param  list<PosSalePayment>  $createdPayments
     * @return array<string, mixed>
     */
    private function attachCollectionMpesaResult(array $payload, array $createdPayments, ?string $phone): array
    {
        $mpesa = $this->mpesa->pushForTenders(collect($createdPayments), $phone);
        if ($mpesa === null) {
            return $payload;
        }

        $payload['mpesa'] = $mpesa;
        $tenders = collect($createdPayments)->keyBy('uuid');
        foreach ($payload['payments'] ?? [] as $index => $payment) {
            $tender = $tenders->get($payment['id'] ?? '');
            if ($tender !== null) {
                $payload['payments'][$index]['status'] = $tender->status;
                $payload['payments'][$index]['provider_reference'] = $tender->provider_reference;
                $payload['payments'][$index]['reference'] = $tender->reference;
                $payload['payments'][$index]['phone'] = $tender->phone;
            }
        }

        return $payload;
    }

    private function createSaleWithinTransaction(
        Tenant $tenant,
        array $data,
        User $user,
        ?string $idempotencyKey = null,
        ?string $requestHash = null,
    ): array {
        $terminal = PosTerminal::where('uuid', $data['terminal_id'])->first();
        if (! $terminal || $terminal->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages(['terminal_id' => ['Terminal not found.']]);
        }

        $this->assertTerminalScopeAllows($user, $tenant, $terminal);

        $activity = $this->activityContext->resolve($tenant, $terminal, $data['activity_id'] ?? null, $user);
        $activityResolution = null;
        if ($activity !== null) {
            $activityResolution = ! empty($data['activity_id'])
                ? 'explicit'
                : ($this->activityContext->assignedActivityIds($tenant, $terminal)->isNotEmpty()
                    ? 'terminal_assignment'
                    : 'single_activity');
        }

        $profileContext = $this->profiles->validateSaleContext(
            $terminal,
            $data['profile_context'] ?? [],
        );

        $shift = PosShift::where('tenant_id', $tenant->id)
            ->where('terminal_id', $terminal->id)
            ->where('status', 'open')
            ->lockForUpdate()
            ->first();
        if (! $shift) {
            throw ValidationException::withMessages(['shift' => ['No open shift found. Open a shift before making sales.']]);
        }

        $this->assertShiftTillAccess($shift, $user, $tenant);

        $items = $data['items'] ?? [];
        if (empty($items)) {
            throw ValidationException::withMessages(['items' => ['At least one item is required.']]);
        }

        $subtotal = 0.0;
        $taxAmount = 0.0;
        $discountAmount = 0.0;
        $lines = [];

        foreach ($items as $item) {
            $variant = ProductVariant::with(['product', 'baseUnit', 'barcodes'])
                ->where('uuid', $item['variant_id'])
                ->first();
            if (! $variant || $variant->tenant_id !== $tenant->id) {
                throw ValidationException::withMessages(['items' => ['One of the selected products is not in this catalogue.']]);
            }
            if ($variant->status !== 'active' || $variant->product?->status !== 'active') {
                throw ValidationException::withMessages(['items' => ['Only active catalogue products can be sold.']]);
            }

            if ($activity !== null) {
                $this->activityCatalogue->assertAvailable($variant, $activity);
            }

            $quantity = (float) $item['quantity'];
            if ($quantity <= 0) {
                throw ValidationException::withMessages(['items' => ['Item quantities must be greater than zero.']]);
            }

            // An explicit unit price always wins — including on products with
            // no catalogue price, so unpriced items can still be sold.
            $customPrice = isset($item['unit_price']) && $item['unit_price'] !== null && $item['unit_price'] !== ''
                ? round((float) $item['unit_price'], 2)
                : null;
            $priceOverridden = false;
            if ($customPrice !== null) {
                if ($customPrice <= 0) {
                    throw ValidationException::withMessages(['items' => ['Item prices must be greater than zero.']]);
                }
                $unitPrice = $customPrice;
                $priceType = 'standard';
                $priceOverridden = true;
            } else {
                $priceType = ($item['price_type'] ?? null) === 'second' ? 'second' : 'standard';
                if ($priceType === 'second') {
                    $unitPrice = $this->configuredSecondPrice($variant);
                    if ($unitPrice === null || $unitPrice <= 0) {
                        throw ValidationException::withMessages([
                            'items' => ["No second price is configured for {$variant->product->name}. Set a second price on the catalogue variant before selling at it."],
                        ]);
                    }
                } else {
                    $unitPrice = $this->configuredSellingPrice(
                        $variant,
                        $activity,
                        $this->locationPriceOverride($tenant, $variant->id, $terminal->id, $terminal->branch_id),
                    );
                    if ($unitPrice === null) {
                        throw ValidationException::withMessages([
                            'items' => ["No selling price is configured for {$variant->product->name}. Add a retail_price, selling_price, unit_price or price to the catalogue variant, or sell it at a custom price."],
                        ]);
                    }
                    if ($unitPrice <= 0) {
                        throw ValidationException::withMessages(['items' => ['Item prices must be greater than zero.']]);
                    }
                }
            }

            $options = $this->resolveProductOptions($variant->product, $item['options'] ?? []);
            $optionTotal = array_sum(array_column($options, 'price'));
            $lineTotal = round($quantity * ($unitPrice + $optionTotal), 2);
            $tax = (float) ($item['tax_amount'] ?? 0);
            $discount = (float) ($item['discount_amount'] ?? 0);
            if ($discount > $lineTotal) {
                throw ValidationException::withMessages(['items' => ['A line discount cannot exceed its selling amount.']]);
            }
            if ($tax > $lineTotal) {
                throw ValidationException::withMessages(['items' => ['A line tax amount cannot exceed its selling amount.']]);
            }

            $subtotal += $lineTotal;
            $taxAmount += $tax;
            $discountAmount += $discount;

            // Catalogue-configured product discount (percent or fixed amount)
            // applies automatically at the till on top of any manual line discount.
            $autoDiscount = $this->catalogueAutoDiscount($variant->product, $lineTotal, $quantity);

            $lines[] = [
                'variant' => $variant,
                'batch_id' => $this->resolveBatchId($item['batch_id'] ?? null),
                'product_name' => $variant->product->name.($variant->name ? ' — '.$variant->name : ''),
                'sku' => $variant->sku,
                'barcode' => $this->saleBarcode($variant, $item['barcode'] ?? null),
                'quantity' => $quantity,
                'unit' => $variant->baseUnit?->code ?? 'pcs',
                'unit_price' => $unitPrice,
                'cost_price' => $variant->product->cost_price !== null ? (float) $variant->product->cost_price : null,
                'price_overridden' => $priceOverridden,
                'price_type' => $priceType,
                'options' => $options,
                'line_total' => $lineTotal,
                'tax_amount' => $tax,
                'discount_amount' => round(min($discount + $autoDiscount, $lineTotal), 2),
                'auto_discount' => $autoDiscount,
            ];
        }

        $subtotal = round($subtotal, 2);
        $taxAmount = round($taxAmount, 2);
        $discountAmount = round($discountAmount, 2);

        // Optional whole-checkout discount entered directly at the till. Like
        // line discounts it bypasses the approval workflow, so it requires the
        // discount permission checked below.
        $saleDiscount = round((float) ($data['sale_discount_amount'] ?? 0), 2);
        if ($saleDiscount > $subtotal + 0.005) {
            throw ValidationException::withMessages([
                'sale_discount_amount' => ['A sale discount cannot exceed the subtotal.'],
            ]);
        }
        $discountAmount = round($discountAmount + $saleDiscount, 2);

        // Client-supplied line discounts bypass the approval workflow, so they
        // require the discount permission. Approved discount requests are
        // authorised upstream and handled below.
        $this->assertCanApplyDirectDiscounts($tenant, $user, $discountAmount, $lines, $saleDiscount, $subtotal);

        // Catalogue product discounts are the tenant's own configured offers —
        // they do not consume the cashier's manual-discount allowance.
        $discountAmount = round($discountAmount + array_sum(array_map(
            fn (array $line): float => (float) ($line['auto_discount'] ?? 0.0),
            $lines,
        )), 2);

        $discountRequest = null;
        $discountReason = null;
        if (! empty($data['discount_request_id'])) {
            $applied = $this->discounts->applyToSale(
                $tenant,
                $terminal,
                $activity,
                (string) $data['discount_request_id'],
                array_map(fn (array $line): array => [
                    'variant_id' => $line['variant']->id,
                    'variant_uuid' => $line['variant']->uuid,
                    'line_total' => $line['line_total'],
                ], $lines),
                $subtotal,
            );
            $discountRequest = $applied['request'];
            $discountReason = $applied['reason'];
            $discountAmount = round($discountAmount + $applied['sale_discount'], 2);

            foreach ($applied['line_discounts'] as $lineIndex => $approvedLineDiscount) {
                $lines[$lineIndex]['discount_amount'] = round(
                    $lines[$lineIndex]['discount_amount'] + $approvedLineDiscount,
                    2,
                );
                if ($lines[$lineIndex]['discount_amount'] > $lines[$lineIndex]['line_total'] + 0.005) {
                    throw ValidationException::withMessages([
                        'discount_request_id' => ['The approved discount exceeds the discounted line.'],
                    ]);
                }
                $discountAmount = round($discountAmount + $approvedLineDiscount, 2);
            }
        }

        if ($discountAmount > $subtotal + $taxAmount + 0.005) {
            throw ValidationException::withMessages([
                'items' => ['Combined discounts cannot exceed the sale total.'],
            ]);
        }

        if ($discountRequest !== null || $discountAmount > 0.005) {
            $authorisedInPreviousShift = $discountRequest !== null && (
                $discountRequest->shift_id !== null
                    ? $discountRequest->shift_id !== $shift->id
                    : (
                        $shift->opened_at !== null
                        && $discountRequest->created_at !== null
                        && $discountRequest->created_at->lt($shift->opened_at)
                    )
            );
            if ($authorisedInPreviousShift) {
                throw ValidationException::withMessages([
                    'discount_request_id' => ['This discount was authorised during a previous shift. Request a new discount.'],
                ]);
            }

            $this->discounts->assertDiscountAllowance($tenant, $shift, $user, $discountRequest?->id);
        }

        // Loyalty redemption is a customer-funded discount: it bypasses the
        // staff discount workflow but is validated against the member's
        // points balance and the programme configuration.
        $loyaltyCustomer = $this->resolveCustomer($data['customer_id'] ?? null);
        $loyaltyRedeemPoints = (int) ($data['loyalty_redeem_points'] ?? 0);
        $loyaltyDiscount = 0.0;
        if ($loyaltyRedeemPoints > 0) {
            $loyaltyDiscount = $this->loyalty
                ->quoteRedemption($tenant, $loyaltyCustomer, $loyaltyRedeemPoints)['discount'];
        }

        $amountBeforeLoyalty = round($subtotal + $taxAmount - $discountAmount, 2);
        if ($loyaltyDiscount > $amountBeforeLoyalty + 0.005) {
            throw ValidationException::withMessages([
                'loyalty_redeem_points' => ['The point redemption exceeds the amount due — redeem fewer points.'],
            ]);
        }
        $totalAmount = round($amountBeforeLoyalty - $loyaltyDiscount, 2);
        if ($totalAmount < 0.01) {
            throw ValidationException::withMessages([
                'loyalty_redeem_points' => ['The point redemption would make the sale free — redeem fewer points or remove the redemption.'],
            ]);
        }
        $loyaltyEarnPoints = $this->loyalty->pointsForAmount($tenant, $totalAmount, $loyaltyCustomer);

        [$paymentMethod, $cashTendered, $cashChange, $payments] = $this->resolveSalePayments($data, $totalAmount);

        if (collect($payments)->contains(fn (array $payment): bool => $payment['method'] === 'credit')) {
            throw ValidationException::withMessages([
                'payment_method' => ['Products cannot be sold on credit at the POS terminal. Record the sale under external sales instead.'],
            ]);
        }

        $sale = PosSale::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $terminal->branch_id,
            'terminal_id' => $terminal->id,
            'activity_id' => $activity?->id,
            'activity_resolution' => $activityResolution,
            'activity_resolved_at' => $activity !== null ? now() : null,
            'shift_id' => $shift->id,
            'user_id' => $user->id,
            'customer_id' => $loyaltyCustomer?->id,
            'reference' => 'POS-'.Str::upper(Str::random(8)),
            'status' => 'completed',
            'subtotal' => $subtotal,
            'tax_amount' => $taxAmount,
            'discount_amount' => $discountAmount,
            'loyalty_discount_amount' => $loyaltyDiscount,
            'loyalty_points_redeemed' => $loyaltyRedeemPoints,
            'loyalty_points_earned' => $loyaltyEarnPoints,
            'total_amount' => $totalAmount,
            'currency' => $data['currency'] ?? 'KES',
            'payment_method' => $paymentMethod,
            'cash_tendered' => $cashTendered,
            'cash_change' => $cashChange,
            'notes' => $data['notes'] ?? null,
            'idempotency_key' => $idempotencyKey,
            'request_hash' => $requestHash,
            'profile_context' => $profileContext,
            'discount_request_id' => $discountRequest?->id,
            'discount_reason' => $discountReason,
        ]);

        foreach ($payments as $payment) {
            PosSalePayment::create([
                'tenant_id' => $tenant->id,
                'sale_id' => $sale->id,
                'activity_id' => $activity?->id,
                'method' => $payment['method'],
                'mpesa_channel' => $payment['mpesa_channel'] ?? null,
                'amount' => $payment['amount'],
                'reference' => $payment['reference'],
                'user_id' => $user->id,
            ]);
        }

        foreach ($lines as $line) {
            PosSaleItem::create([
                'sale_id' => $sale->id,
                'activity_id' => $activity?->id,
                'variant_id' => $line['variant']->id,
                'batch_id' => $line['batch_id'],
                'product_name' => $line['product_name'],
                'sku' => $line['sku'],
                'barcode' => $line['barcode'],
                'quantity' => $line['quantity'],
                'unit' => $line['unit'],
                'unit_price' => $line['unit_price'],
                'cost_price' => $line['cost_price'] ?? null,
                'price_overridden' => $line['price_overridden'],
                'price_type' => $line['price_type'] ?? 'standard',
                'options' => $line['options'],
                'line_total' => $line['line_total'],
                'tax_amount' => $line['tax_amount'],
                'discount_amount' => $line['discount_amount'],
            ]);

            $this->recordMovement(
                $tenant,
                $sale->branch_id,
                $line['variant'],
                -$line['quantity'],
                $sale->reference,
                'sale',
                'brathamatu_pos',
                $sale->uuid,
                $user,
                0,
                $line['batch_id'],
                ['sale_id' => $sale->id, 'terminal_id' => $sale->terminal_id],
                $activity?->id,
            );
        }

        if ($discountRequest !== null) {
            $this->discounts->consume($tenant, $discountRequest, $sale, $user);
        }

        if ($loyaltyCustomer !== null) {
            if ($loyaltyRedeemPoints > 0) {
                $this->loyalty->applyRedemption($tenant, $loyaltyCustomer, $loyaltyRedeemPoints, $sale, $user);
            }
            $this->loyalty->applyEarn($tenant, $loyaltyCustomer, $loyaltyEarnPoints, $sale, $user);
        }

        $receiptNumber = $this->nextReceiptNumber($tenant);
        $sale->load('items.variant.product');

        PosReceipt::create([
            'tenant_id' => $tenant->id,
            'sale_id' => $sale->id,
            'shift_id' => $shift->id,
            'receipt_number' => $receiptNumber,
            'type' => 'sale',
            'amount' => $totalAmount,
            'currency' => $sale->currency,
            'content' => json_encode([
                'receipt_number' => $receiptNumber,
                'sale_reference' => $sale->reference,
                'terminal' => $terminal->name,
                'activity' => $activity?->name,
                'shift' => $shift->uuid,
                'cashier' => $user->name,
                'items' => $sale->items->map(fn (PosSaleItem $item) => [
                    'product_name' => $item->product_name,
                    'quantity' => (float) $item->quantity,
                    'unit_price' => (float) $item->unit_price,
                    'options' => $item->options ?? [],
                    'line_total' => (float) $item->line_total,
                ])->all(),
                'subtotal' => $subtotal,
                'tax_amount' => $taxAmount,
                'discount_amount' => $discountAmount,
                'loyalty_discount_amount' => $loyaltyDiscount,
                'loyalty_points_redeemed' => $loyaltyRedeemPoints,
                'loyalty_points_earned' => $loyaltyEarnPoints,
                'total' => $totalAmount,
                'payment_method' => $paymentMethod,
                'cash_tendered' => $cashTendered,
                'cash_change' => $cashChange,
                'payments' => $payments,
            ]),
            'printed' => true,
            'printed_at' => now(),
        ]);

        $sale->update(['receipt_number' => $receiptNumber]);

        try {
            $this->fraud->afterSale($sale);
        } catch (\Throwable $exception) {
            report($exception);
        }

        return $this->salePayload($sale->fresh(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest']), $this->canViewSaleProfit($user, $tenant));
    }

    /**
     * @return array{0: string, 1: ?float, 2: float, 3: list<array{method: string, amount: float, reference: ?string}>}
     */
    private function assertCanApplyDirectDiscounts(
        Tenant $tenant,
        User $user,
        float $discountAmount,
        array $lines = [],
        float $saleDiscount = 0.0,
        float $subtotal = 0.0,
    ): void {
        if ($discountAmount <= 0.005) {
            return;
        }

        $allowed = $user->hasPermission('pos.discount.create', $tenant->id)
            || $user->hasPermission('pos.discount.approve', $tenant->id)
            || $user->hasPermission('pos.manage', $tenant->id);

        if (! $allowed) {
            throw ValidationException::withMessages([
                'items' => ['You need permission to give discounts. Ask a manager or request approval.'],
            ]);
        }

        // Staff relying only on the optional pos.discount.create grant are
        // capped by the tenant-wide per-item limit. Approvers and managers are
        // trusted and may discount without the cap (or via approved requests).
        $trusted = $user->isPlatformAdmin()
            || $user->hasPermission('pos.discount.approve', $tenant->id)
            || $user->hasPermission('pos.manage', $tenant->id);
        if ($trusted) {
            return;
        }

        $limit = $this->discounts->directItemLimitPercent($tenant, $user);

        // A whole-sale discount is spread across the cart proportionally, so
        // each item's effective discount is its line discount plus its share of
        // the sale discount — that combined amount must stay under the cap.
        $saleShare = $subtotal > 0.005 ? $saleDiscount / $subtotal : 0.0;
        if ($limit !== null && $limit < 100.0 && $saleShare * 100 > $limit + 0.005) {
            throw ValidationException::withMessages([
                'sale_discount_amount' => ["The sale discount exceeds the {$limit}% per-item limit. Ask a manager to approve a larger discount."],
            ]);
        }

        foreach ($lines as $line) {
            $lineTotal = (float) $line['line_total'];
            if ($lineTotal <= 0.005) {
                continue;
            }
            // Catalogue product discounts are pre-authorised offers, so only
            // the manual portion counts against the staff discount cap.
            $manualDiscount = (float) ($line['discount_amount'] ?? 0)
                - (float) ($line['auto_discount'] ?? 0.0);
            $effective = $manualDiscount + $saleShare * $lineTotal;

            // A product-level limit tightens (never loosens) the tenant cap.
            $cap = $limit;
            $productCap = $line['variant']?->product?->max_discount_percent;
            if ($productCap !== null && (float) $productCap > 0 && (float) $productCap < 100) {
                $cap = $cap === null ? (float) $productCap : min($cap, (float) $productCap);
            }

            // A fixed product discount limit is an absolute ceiling that always
            // applies, independent of any percentage cap.
            $productAmountCap = $line['variant']?->product?->max_discount_amount;
            if ($productAmountCap !== null && (float) $productAmountCap > 0) {
                if ($effective > (float) $productAmountCap + 0.005) {
                    throw ValidationException::withMessages([
                        'items' => ["The discount on {$line['product_name']} exceeds the ".number_format((float) $productAmountCap, 2).' limit for this product. Ask a manager to approve a larger discount.'],
                    ]);
                }
            }
            if ($cap === null || $cap >= 100.0) {
                continue;
            }

            $max = round($lineTotal * $cap / 100, 2);
            if ($effective > $max + 0.005) {
                throw ValidationException::withMessages([
                    'items' => ["The discount on {$line['product_name']} exceeds the {$cap}% limit for this product. Ask a manager to approve a larger discount."],
                ]);
            }
        }
    }

    private function resolveSalePayments(array $data, float $totalAmount): array
    {
        $method = $data['payment_method'] ?? 'cash';
        $providedPayments = $data['payments'] ?? [];
        $totalCents = (int) round($totalAmount * 100);

        if ($method === 'mixed') {
            $payments = array_map(fn (array $payment): array => [
                'method' => $payment['method'],
                'amount' => round((float) $payment['amount'], 2),
                'reference' => $payment['reference'] ?? null,
                'mpesa_channel' => $payment['method'] === 'mpesa'
                    ? ($this->mpesaChannel($payment['mpesa_channel'] ?? null) ?? 'stk')
                    : null,
            ], $providedPayments);
            $paidCents = array_sum(array_map(
                fn (array $payment): int => (int) round($payment['amount'] * 100),
                $payments,
            ));

            if ($paidCents !== $totalCents) {
                throw ValidationException::withMessages([
                    'payments' => ['Split payment amounts must add up exactly to the sale total.'],
                ]);
            }

            if (count(array_unique(array_column($payments, 'method'))) < 2) {
                throw ValidationException::withMessages([
                    'payments' => ['A mixed payment must use at least two different payment methods.'],
                ]);
            }

            $cashCents = array_sum(array_map(
                fn (array $payment): int => $payment['method'] === 'cash'
                    ? (int) round($payment['amount'] * 100)
                    : 0,
                $payments,
            ));
            $cashTendered = $cashCents > 0
                ? round((float) ($data['cash_tendered'] ?? ($cashCents / 100)), 2)
                : null;
            $cashTenderedCents = (int) round(($cashTendered ?? 0) * 100);

            if ($cashTenderedCents < $cashCents) {
                throw ValidationException::withMessages([
                    'cash_tendered' => ['Cash received must cover the cash portion of the split payment.'],
                ]);
            }

            return ['mixed', $cashTendered, round(($cashTenderedCents - $cashCents) / 100, 2), $payments];
        }

        if ($providedPayments !== []) {
            throw ValidationException::withMessages([
                'payments' => ['Provide payment lines only when using the mixed payment method.'],
            ]);
        }

        $tendered = $method === 'cash'
            ? round((float) ($data['cash_tendered'] ?? $totalAmount), 2)
            : null;
        if ($method === 'cash' && (int) round(($tendered ?? 0) * 100) < $totalCents) {
            throw ValidationException::withMessages([
                'cash_tendered' => ['Cash tendered must be at least the sale total.'],
            ]);
        }

        return [
            $method,
            $tendered,
            $method === 'cash' ? round(($tendered ?? 0) - $totalAmount, 2) : 0.0,
            [[
                'method' => $method,
                'amount' => $totalAmount,
                'reference' => $method === 'mpesa'
                    ? $this->blankToNull($data['mpesa_reference'] ?? null)
                    : null,
                'mpesa_channel' => $method === 'mpesa'
                    ? ($this->mpesaChannel($data['mpesa_channel'] ?? null) ?? 'stk')
                    : null,
            ]],
        ];
    }

    /**
     * Normalise an M-Pesa tender channel. Only the three supported channels
     * are kept; anything else falls back to the caller's default.
     */
    private function mpesaChannel(mixed $channel): ?string
    {
        return in_array($channel, ['stk', 'paybill', 'till'], true) ? $channel : null;
    }

    /**
     * @param  list<string>  $selectedIds
     * @return list<array{id: string, label: string, price: float}>
     */
    private function resolveProductOptions(Product $product, array $selectedIds): array
    {
        $configured = $product->pos_options ?? [];
        $resolved = [];

        foreach ($selectedIds as $selectedId) {
            $option = collect($configured)->first(
                fn ($configuredOption): bool => is_array($configuredOption)
                    && ($configuredOption['id'] ?? null) === $selectedId,
            );

            if (! is_array($option)
                || ! is_string($option['label'] ?? null)
                || ! is_numeric($option['price'] ?? null)
                || (float) $option['price'] < 0) {
                throw ValidationException::withMessages([
                    'items' => ["The selected checkout option is unavailable for {$product->name}."],
                ]);
            }

            $resolved[] = [
                'id' => $selectedId,
                'label' => $option['label'],
                'price' => round((float) $option['price'], 2),
            ];
        }

        return $resolved;
    }

    /**
     * Paginated sales history. Filters, stats and paging all run in the
     * database so tenants with large sales volumes never load the full
     * ledger into memory.
     *
     * @param  array{status?: ?string, terminal_id?: ?string, activity_id?: ?string, source?: ?string, channel?: ?string, customer_id?: ?string, payment_status?: ?string, payment_method?: ?string, cashier?: ?string, cashier_id?: ?string, search?: ?string, from?: ?string, to?: ?string, discount?: ?string}  $filters
     * @return array{paginator: LengthAwarePaginator, stats: array{total: float, count: int, credit_total: float, returned: int, discount_total: float, discounted_count: int}}
     */
    public function listSales(Tenant $tenant, array $filters = [], int $perPage = 50, bool $includeCostProfit = true): array
    {
        $query = PosSale::where('tenant_id', $tenant->id)
            ->with(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest', 'returns', 'branch'])
            ->orderByDesc('created_at');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }
        if (! empty($filters['source'])) {
            $query->where('source', $filters['source']);
        }
        if (! empty($filters['channel'])) {
            $query->where('channel', $filters['channel']);
        }
        if (! empty($filters['customer_id'])) {
            $query->whereHas('customer', fn ($customer) => $customer->where('uuid', $filters['customer_id']));
        }
        if (! empty($filters['terminal_id'])) {
            $query->whereHas('terminal', fn ($terminal) => $terminal->where('uuid', $filters['terminal_id']));
        }
        if (! empty($filters['activity_id'])) {
            $query->whereHas('activity', fn ($activity) => $activity->where('uuid', $filters['activity_id']));
        }
        if (! empty($filters['from'])) {
            $query->where('created_at', '>=', Carbon::parse($filters['from'])->startOfDay());
        }
        if (! empty($filters['to'])) {
            $query->where('created_at', '<', Carbon::parse($filters['to'])->addDay()->startOfDay());
        }

        $methods = array_values(array_filter(array_map('trim', explode(',', (string) ($filters['payment_method'] ?? '')))));
        if ($methods !== []) {
            $query->whereIn('payment_method', $methods);
        }

        if (! empty($filters['cashier'])) {
            $query->whereHas('user', fn ($user) => $user->where('name', $filters['cashier']));
        }

        if (! empty($filters['cashier_id'])) {
            $query->whereHas('user', fn ($user) => $user->where('uuid', $filters['cashier_id']));
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(fn ($inner) => $inner
                ->where('reference', 'like', $like)
                ->orWhere('receipt_number', 'like', $like)
                ->orWhere('external_reference', 'like', $like)
                ->orWhere('channel', 'like', $like)
                ->orWhereHas('customer', fn ($customer) => $customer->where('name', 'like', $like))
                ->orWhereHas('user', fn ($user) => $user->where('name', 'like', $like)));
        }

        $paymentStatuses = array_values(array_intersect(
            array_map('trim', explode(',', (string) ($filters['payment_status'] ?? ''))),
            ['paid', 'partial', 'unpaid', 'closed'],
        ));
        if ($paymentStatuses !== []) {
            $this->applySalePaymentStatusFilter($query, $tenant, $paymentStatuses);
        }

        $discountFilter = (string) ($filters['discount'] ?? '');
        if (in_array($discountFilter, ['with', 'without'], true)) {
            $discountExpr = 'discount_amount + COALESCE(loyalty_discount_amount, 0)';
            $query->whereRaw($discountFilter === 'with' ? "{$discountExpr} > 0" : "{$discountExpr} <= 0");
        }

        $statsRow = (clone $query)->reorder()->toBase()
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'voided' THEN total_amount ELSE 0 END), 0) AS sales_total")
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'voided' THEN 1 ELSE 0 END), 0) AS transaction_count")
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'voided' AND payment_method IN ('credit', 'mixed') THEN total_amount ELSE 0 END), 0) AS credit_total")
            ->selectRaw("COALESCE(SUM(CASE WHEN status = 'returned' THEN 1 ELSE 0 END), 0) AS returned_count")
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'voided' THEN discount_amount + COALESCE(loyalty_discount_amount, 0) ELSE 0 END), 0) AS discount_total")
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'voided' AND discount_amount + COALESCE(loyalty_discount_amount, 0) > 0 THEN 1 ELSE 0 END), 0) AS discounted_count")
            ->first();

        $paginator = $query->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosSale $sale) => $this->salePayload($sale, $includeCostProfit))
        );

        return [
            'paginator' => $paginator,
            'stats' => [
                'total' => round((float) ($statsRow->sales_total ?? 0), 2),
                'count' => (int) ($statsRow->transaction_count ?? 0),
                'credit_total' => round((float) ($statsRow->credit_total ?? 0), 2),
                'returned' => (int) ($statsRow->returned_count ?? 0),
                'discount_total' => round((float) ($statsRow->discount_total ?? 0), 2),
                'discounted_count' => (int) ($statsRow->discounted_count ?? 0),
            ],
        ];
    }

    /**
     * Distinct cashier names that have recorded sales for this tenant.
     *
     * @return list<string>
     */
    public function listSaleCashiers(Tenant $tenant): array
    {
        return DB::table('pos_sales')
            ->join('users', 'users.id', '=', 'pos_sales.user_id')
            ->where('pos_sales.tenant_id', $tenant->id)
            ->whereNotNull('pos_sales.user_id')
            ->distinct()
            ->orderBy('users.name')
            ->pluck('users.name')
            ->all();
    }

    /**
     * Filter sales by their computed payment status (paid / partial /
     * unpaid / closed) using the same formula as saleBalanceInfo(),
     * aggregated in SQL so the filter works across the whole ledger.
     *
     * @param  \Illuminate\Database\Eloquent\Builder<PosSale>  $query
     * @param  list<string>  $statuses
     */
    private function applySalePaymentStatusFilter($query, Tenant $tenant, array $statuses): void
    {
        $paidSub = DB::table('pos_sale_payments')
            ->select('sale_id')
            ->selectRaw('SUM(amount) AS paid_total')
            ->where('tenant_id', $tenant->id)
            ->where('method', '!=', 'credit')
            ->groupBy('sale_id');

        $returnsSub = DB::table('pos_returns')
            ->select('sale_id')
            ->selectRaw('SUM(total_amount) AS returned_total')
            ->selectRaw('SUM(CASE WHEN refund_method <> \'none\' THEN total_amount ELSE 0 END) AS refunded_total')
            ->where('tenant_id', $tenant->id)
            ->where('status', 'completed')
            ->groupBy('sale_id');

        $query
            ->leftJoinSub($paidSub, 'pay', 'pay.sale_id', '=', 'pos_sales.id')
            ->leftJoinSub($returnsSub, 'ret', 'ret.sale_id', '=', 'pos_sales.id');

        $active = "pos_sales.status IN ('completed', 'partially_returned')";
        $paid = 'COALESCE(pay.paid_total, 0)';
        $net = "pos_sales.total_amount - COALESCE(ret.returned_total, 0) - {$paid} + COALESCE(ret.refunded_total, 0)";
        $balance = "CASE WHEN {$active} THEN CASE WHEN ({$net}) > 0.0 THEN ({$net}) ELSE 0.0 END ELSE 0.0 END";
        $statusExpr = 'CASE WHEN NOT ('.$active.") THEN 'closed' WHEN ({$balance}) <= 0.004 THEN 'paid' WHEN ({$paid}) > 0.004 THEN 'partial' ELSE 'unpaid' END";

        $placeholders = implode(',', array_fill(0, count($statuses), '?'));
        $query->whereRaw("({$statusExpr}) IN ({$placeholders})", $statuses);
    }

    public function getSale(Tenant $tenant, PosSale $sale, bool $includeCostProfit = true): array
    {
        abort_unless($sale->tenant_id === $tenant->id, 404);

        return $this->salePayload($sale->fresh(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest']), $includeCostProfit);
    }

    /**
     * Record a sale that happened outside a POS terminal — another shop,
     * WhatsApp, phone order, market stall. These sales carry no terminal or
     * shift; stock only moves when a branch is chosen for the record.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function recordExternalSale(Tenant $tenant, array $data, User $user): array
    {
        $branch = null;
        if (! empty($data['branch_id'])) {
            $branch = Branch::where('tenant_id', $tenant->id)
                ->where('uuid', $data['branch_id'])
                ->first();
            if ($branch === null) {
                throw ValidationException::withMessages(['branch_id' => ['Branch not found.']]);
            }
        }

        $activity = null;
        if (! empty($data['activity_id'])) {
            $activity = $this->activityCatalogue->resolveActivity($tenant, (string) $data['activity_id'], $user);
        }

        $customer = $this->resolveSaleCustomer($tenant, $data['customer_id'] ?? null);

        $items = $data['items'] ?? [];
        if (empty($items)) {
            throw ValidationException::withMessages(['items' => ['At least one item is required.']]);
        }

        $subtotal = 0.0;
        $taxAmount = round((float) ($data['tax_amount'] ?? 0), 2);
        $discountAmount = 0.0;
        $lines = [];

        foreach ($items as $item) {
            $variant = ProductVariant::with(['product', 'baseUnit', 'barcodes'])
                ->where('uuid', $item['variant_id'] ?? '')
                ->first();
            if (! $variant || $variant->tenant_id !== $tenant->id) {
                throw ValidationException::withMessages(['items' => ['One of the selected products is not in this catalogue.']]);
            }
            if ($variant->status !== 'active' || $variant->product?->status !== 'active') {
                throw ValidationException::withMessages(['items' => ['Only active catalogue products can be sold.']]);
            }

            $quantity = (float) $item['quantity'];
            if ($quantity <= 0) {
                throw ValidationException::withMessages(['items' => ['Item quantities must be greater than zero.']]);
            }

            $priceType = ($item['price_type'] ?? null) === 'second' ? 'second' : 'standard';
            $cataloguePrice = $priceType === 'second'
                ? $this->configuredSecondPrice($variant)
                : $this->configuredSellingPrice(
                    $variant,
                    $activity,
                    $this->locationPriceOverride($tenant, $variant->id, null, $branch?->id),
                );
            $customPrice = $item['unit_price'] ?? null;
            $priceOverridden = $customPrice !== null && $customPrice !== ''
                && ($cataloguePrice === null
                    || abs(round((float) $customPrice, 2) - round($cataloguePrice, 2)) > 0.005);
            if ($priceOverridden && ! $user->hasPermission('pos.manage', $tenant->id)) {
                throw ValidationException::withMessages([
                    'items' => ['Changing an item price on an external sale requires POS manager approval. Record the catalogue price or ask a manager to record the sale.'],
                ]);
            }
            $unitPrice = $customPrice !== null && $customPrice !== ''
                ? round((float) $customPrice, 2)
                : $cataloguePrice;
            if ($unitPrice === null) {
                throw ValidationException::withMessages([
                    'items' => [$priceType === 'second'
                        ? "No second price is configured for {$variant->product->name}. Set a second price on the catalogue variant before selling at it."
                        : "No selling price is configured for {$variant->product->name}. Add a retail_price, selling_price, unit_price or price to the catalogue variant before selling."],
                ]);
            }
            if ($unitPrice <= 0) {
                throw ValidationException::withMessages(['items' => ['Item prices must be greater than zero.']]);
            }

            $lineTotal = round($quantity * $unitPrice, 2);
            $discount = round((float) ($item['discount_amount'] ?? 0), 2);
            if ($discount > $lineTotal) {
                throw ValidationException::withMessages(['items' => ['A line discount cannot exceed its selling amount.']]);
            }

            $primaryBarcode = $variant->barcodes->firstWhere('is_primary', true)
                ?? $variant->barcodes->first();

            $subtotal += $lineTotal;
            $discountAmount += $discount;

            $lines[] = [
                'variant' => $variant,
                'product_name' => $variant->product->name.($variant->name ? ' — '.$variant->name : ''),
                'sku' => $variant->sku,
                'barcode' => $primaryBarcode?->barcode,
                'quantity' => $quantity,
                'unit' => $variant->baseUnit?->code ?? 'pcs',
                'unit_price' => $unitPrice,
                'cost_price' => $variant->product->cost_price !== null ? (float) $variant->product->cost_price : null,
                'price_overridden' => $customPrice !== null && $customPrice !== '',
                'price_type' => $priceOverridden ? 'standard' : $priceType,
                'line_total' => $lineTotal,
                'discount_amount' => $discount,
            ];
        }

        $subtotal = round($subtotal, 2);
        $discountAmount = round($discountAmount, 2);
        if ($taxAmount > $subtotal) {
            throw ValidationException::withMessages(['tax_amount' => ['The tax amount cannot exceed the sale subtotal.']]);
        }
        $this->assertCanApplyDirectDiscounts($tenant, $user, $discountAmount, $lines, 0.0, $subtotal);
        $totalAmount = round($subtotal + $taxAmount - $discountAmount, 2);

        [$paymentMethod, $cashTendered, $cashChange, $payments] = $this->resolveSalePayments($data, $totalAmount);
        $this->assertCreditAllowed($customer, $payments);

        $soldAt = ! empty($data['sold_at'])
            ? Carbon::parse((string) $data['sold_at'])
            : now();

        $creditAmount = round(collect($payments)->where('method', 'credit')->sum('amount'), 2);
        $dueDate = ! empty($data['credit_due_date'])
            ? Carbon::parse((string) $data['credit_due_date'])->toDateString()
            : null;

        $result = DB::transaction(function () use (
            $tenant, $data, $user, $branch, $activity, $customer,
            $lines, $subtotal, $taxAmount, $discountAmount, $totalAmount,
            $paymentMethod, $cashTendered, $cashChange, $payments, $soldAt, $dueDate,
        ): array {
            $loyaltyEarnPoints = $this->loyalty->pointsForAmount($tenant, $totalAmount, $customer);

            $sale = PosSale::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch?->id,
                'terminal_id' => null,
                'activity_id' => $activity?->id,
                'shift_id' => null,
                'user_id' => $user->id,
                'customer_id' => $customer?->id,
                'reference' => 'EXT-'.Str::upper(Str::random(8)),
                'receipt_number' => $this->nextReceiptNumber($tenant),
                'external_reference' => $this->blankToNull($data['external_reference'] ?? null),
                'source' => 'external',
                'channel' => $this->blankToNull($data['channel'] ?? null),
                'credit_due_date' => $dueDate,
                'status' => 'completed',
                'subtotal' => $subtotal,
                'tax_amount' => $taxAmount,
                'discount_amount' => $discountAmount,
                'loyalty_points_earned' => $loyaltyEarnPoints,
                'total_amount' => $totalAmount,
                'currency' => $data['currency'] ?? 'KES',
                'payment_method' => $paymentMethod,
                'cash_tendered' => $cashTendered,
                'cash_change' => $cashChange,
                'notes' => $data['notes'] ?? null,
                'created_at' => $soldAt,
                'updated_at' => $soldAt,
            ]);

            foreach ($payments as $payment) {
                PosSalePayment::create([
                    'tenant_id' => $tenant->id,
                    'sale_id' => $sale->id,
                    'activity_id' => $activity?->id,
                    'method' => $payment['method'],
                    'mpesa_channel' => $payment['mpesa_channel'] ?? null,
                    'amount' => $payment['amount'],
                    'reference' => $payment['reference'],
                    'user_id' => $user->id,
                ]);
            }

            foreach ($lines as $line) {
                PosSaleItem::create([
                    'sale_id' => $sale->id,
                    'activity_id' => $activity?->id,
                    'variant_id' => $line['variant']->id,
                    'product_name' => $line['product_name'],
                    'sku' => $line['sku'],
                    'barcode' => $line['barcode'],
                    'quantity' => $line['quantity'],
                    'unit' => $line['unit'],
                    'unit_price' => $line['unit_price'],
                    'cost_price' => $line['cost_price'] ?? null,
                    'price_overridden' => $line['price_overridden'],
                    'price_type' => $line['price_type'] ?? 'standard',
                    'line_total' => $line['line_total'],
                    'tax_amount' => 0,
                    'discount_amount' => $line['discount_amount'],
                ]);

                if ($branch !== null) {
                    $this->recordMovement(
                        $tenant,
                        $branch->id,
                        $line['variant'],
                        -$line['quantity'],
                        $sale->reference,
                        'sale',
                        'external_sale',
                        $sale->uuid,
                        $user,
                        0,
                        null,
                        ['sale_id' => $sale->id, 'channel' => $sale->channel],
                        $activity?->id,
                    );
                }
            }

            if ($customer !== null) {
                $this->loyalty->applyEarn($tenant, $customer, $loyaltyEarnPoints, $sale, $user);
            }

            return $this->salePayload($sale->fresh(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest', 'returns', 'branch']), $this->canViewSaleProfit($user, $tenant));
        });

        if ($creditAmount > 0) {
            $this->notifyCreditSaleAdmins($tenant, $result, $customer, $creditAmount, $user);
        }
        if ($result['used_second_price'] ?? false) {
            $this->notifySecondPriceSaleAdmins($tenant, $result, $user);
        }
        if ($result['used_custom_price'] ?? false) {
            $this->notifyPriceOverrideSaleAdmins($tenant, $result, $user);
        }

        return $result;
    }

    /**
     * Alert tenant admins whenever a sale puts money on a customer's credit
     * account, so credit exposure is never silent.
     *
     * @param  array<string, mixed>  $salePayload
     */
    private function notifyCreditSaleAdmins(
        Tenant $tenant,
        array $salePayload,
        ?PosCustomer $customer,
        float $creditAmount,
        User $user,
    ): void {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $customerName = $customer?->name ?? 'a customer';
        $channel = $salePayload['channel'] ?? null;
        $channelLabel = $channel !== null ? " via {$channel}" : '';

        $this->notifications->notify(
            $admins,
            'pos_credit_sale',
            "Credit sale — {$customerName} owes ".number_format($creditAmount, 2),
            "{$user->name} recorded sale {$salePayload['reference']}{$channelLabel} for "
                .number_format((float) $salePayload['total_amount'], 2)
                .'; outstanding balance is now '.number_format((float) $salePayload['balance_due'], 2).'.',
            [
                'event' => 'pos_credit_sale',
                'sale_id' => $salePayload['id'],
                'sale_reference' => $salePayload['reference'],
                'customer_id' => $customer?->uuid,
                'customer_name' => $customerName,
                'channel' => $channel,
                'credit_amount' => $creditAmount,
                'total_amount' => (float) $salePayload['total_amount'],
                'balance_due' => (float) $salePayload['balance_due'],
                'due_date' => $salePayload['due_date'] ?? null,
                'recorded_by' => $user->name,
            ],
            $tenant->id,
        );
    }

    /**
     * Alert tenant admins whenever a sale charges the alternate "second
     * price" on any line, so reduced-rate selling is never silent.
     *
     * @param  array<string, mixed>  $salePayload
     */
    private function notifySecondPriceSaleAdmins(Tenant $tenant, array $salePayload, User $user): void
    {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $secondPriceItems = collect($salePayload['items'] ?? [])
            ->filter(fn (array $item): bool => ($item['price_type'] ?? 'standard') === 'second')
            ->map(fn (array $item): string => "{$item['product_name']} × ".rtrim(rtrim(number_format((float) $item['quantity'], 3, '.', ''), '0'), '.').' @ '.number_format((float) $item['unit_price'], 2))
            ->implode('; ');

        $this->notifications->notify(
            $admins,
            'pos_alerts',
            "Second price used — {$salePayload['reference']}",
            "{$user->name} recorded sale {$salePayload['reference']} charging the second "
                .'price on: '.$secondPriceItems.'. Review it under Sales history.',
            [
                'event' => 'pos_second_price_sale',
                'sale_id' => $salePayload['id'],
                'sale_reference' => $salePayload['reference'],
                'items' => $secondPriceItems,
                'total_amount' => (float) ($salePayload['total_amount'] ?? 0),
                'currency' => $salePayload['currency'] ?? null,
                'recorded_by' => $user->name,
            ],
            $tenant->id,
        );
    }

    /**
     * The catalogue-configured product discount for a line: a fixed amount
     * takes precedence over a percentage when both are set.
     */
    private function catalogueAutoDiscount(Product $product, float $lineTotal, float $quantity): float
    {
        $amount = $product->discount_amount !== null ? (float) $product->discount_amount : 0.0;
        if ($amount > 0) {
            // A fixed product discount is per unit sold.
            return round(min($amount * $quantity, $lineTotal), 2);
        }

        $percent = (float) ($product->discount_percent ?? 0);

        return $percent > 0 ? round(min($lineTotal * $percent / 100, $lineTotal), 2) : 0.0;
    }

    /**
     * Alert tenant admins whenever a sale line was charged a cashier-entered
     * price instead of the catalogue price, so price overrides are never silent.
     */
    private function notifyPriceOverrideSaleAdmins(Tenant $tenant, array $salePayload, User $user): void
    {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $overriddenItems = collect($salePayload['items'] ?? [])
            ->filter(fn (array $item): bool => (bool) ($item['price_overridden'] ?? false))
            ->map(fn (array $item): string => "{$item['product_name']} × ".rtrim(rtrim(number_format((float) $item['quantity'], 3, '.', ''), '0'), '.').' @ '.number_format((float) $item['unit_price'], 2))
            ->implode('; ');

        $this->notifications->notify(
            $admins,
            'pos_alerts',
            "Custom price used — {$salePayload['reference']}",
            "{$user->name} recorded sale {$salePayload['reference']} charging a custom "
                .'price on: '.$overriddenItems.'. Review it under Sales history.',
            [
                'event' => 'pos_price_override_sale',
                'sale_id' => $salePayload['id'],
                'sale_reference' => $salePayload['reference'],
                'items' => $overriddenItems,
                'total_amount' => (float) ($salePayload['total_amount'] ?? 0),
                'currency' => $salePayload['currency'] ?? null,
                'recorded_by' => $user->name,
            ],
            $tenant->id,
        );
    }

    /**
     * Alert tenant admins whenever a completed sale is voided, so stock
     * restoration and revenue reversal are never silent.
     */
    private function notifyVoidSaleAdmins(Tenant $tenant, PosSale $sale, User $user, ?string $reason): void
    {
        $admins = User::query()
            ->whereHas('memberships', fn ($query) => $query
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active'))
            ->whereHas('roles', fn ($query) => $query
                ->where('user_roles.tenant_id', $tenant->id)
                ->whereIn('roles.slug', ['business-owner', 'business-admin', 'pos-manager']))
            ->get();

        if ($admins->isEmpty()) {
            return;
        }

        $this->notifications->notify(
            $admins,
            'pos_alerts',
            "Sale voided — {$sale->reference}",
            "{$user->name} voided sale {$sale->reference} for "
                .number_format((float) $sale->total_amount, 2)
                .($reason ? " — reason: {$reason}." : '.'),
            [
                'event' => 'pos_sale_voided',
                'sale_id' => $sale->uuid,
                'sale_reference' => $sale->reference,
                'receipt_number' => $sale->receipt_number,
                'total_amount' => (float) $sale->total_amount,
                'currency' => $sale->currency,
                'voided_by' => $user->name,
                'reason' => $reason,
            ],
            $tenant->id,
        );
    }

    /**
     * One terminal, one cashier: while a cashier's shift is open on a till,
     * other cashiers cannot ring up sales on it. Shifts opened by managers
     * stay usable by any cashier, and managers may always step in.
     */
    private function assertShiftTillAccess(PosShift $shift, User $user, Tenant $tenant): void
    {
        if ($shift->opened_by === null || $shift->opened_by === $user->id) {
            return;
        }

        if ($user->hasPermission('pos.manage', $tenant->id)) {
            return;
        }

        $opener = $shift->openedBy;
        if ($opener !== null && $opener->hasPermission('pos.manage', $tenant->id)) {
            return;
        }

        $name = $opener?->name ?? 'another cashier';
        throw ValidationException::withMessages([
            'terminal' => ["This till is locked to {$name}'s shift. Wait for them to close it or ask a manager."],
        ]);
    }

    /**
     * Collect money owed on a credit sale. Cash collections are attributed to
     * the tenant's currently open shift so drawer reconciliation stays correct.
     * Payments may exceed the sale balance — the surplus becomes credit on the
     * customer's account.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function recordSalePayment(Tenant $tenant, PosSale $sale, array $data, User $user): array
    {
        abort_unless($sale->tenant_id === $tenant->id, 404);

        if (! in_array($sale->status, ['completed', 'partially_returned'], true)) {
            throw ValidationException::withMessages(['sale' => ['Payments can only be collected on completed sales.']]);
        }

        $balance = $this->saleBalanceInfo($sale)['balance'];
        if ($balance <= 0.004) {
            throw ValidationException::withMessages(['sale' => ['This sale has no outstanding balance.']]);
        }

        $amount = round((float) $data['amount'], 2);
        if ($amount <= 0) {
            throw ValidationException::withMessages(['amount' => ['Payment amount must be greater than zero.']]);
        }

        $method = (string) $data['method'];
        $shift = $this->openShiftForCollection($tenant, $sale);
        if ($method === 'cash' && $shift === null) {
            throw ValidationException::withMessages([
                'shift' => ['Open a shift before recording a cash collection.'],
            ]);
        }

        $createdPayments = [];
        $payload = DB::transaction(function () use ($tenant, $sale, $data, $user, $method, $amount, &$createdPayments): array {
            $result = $this->allocateCustomerPayment($tenant, $sale->customer, $sale, $amount, $method, $data, $user);
            $createdPayments = $result['payments'];

            return $this->salePayload($sale->fresh(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest', 'returns', 'branch']), $this->canViewSaleProfit($user, $tenant));
        });

        return $this->attachCollectionMpesaResult($payload, $createdPayments, $data['phone'] ?? null);
    }

    /**
     * Record a standalone payment against a customer's account — no specific
     * sale required. Money is applied to the customer's open invoices oldest
     * first; any surplus stays on the account as credit.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public function recordCustomerPayment(Tenant $tenant, PosCustomer $customer, array $data, User $user): array
    {
        abort_unless($customer->tenant_id === $tenant->id, 404);

        // A collection can be a single tender or a mixed split (cash + M-Pesa
        // + card). Each tender is allocated independently so every payment row
        // keeps its own method, reference and phone for reconciliation.
        $tenders = [];
        if (! empty($data['payments']) && is_array($data['payments'])) {
            foreach ($data['payments'] as $payment) {
                $tenders[] = [
                    'method' => (string) ($payment['method'] ?? ''),
                    'amount' => round((float) ($payment['amount'] ?? 0), 2),
                    'reference' => $payment['reference'] ?? null,
                    'phone' => $payment['phone'] ?? null,
                    'mpesa_channel' => $payment['mpesa_channel'] ?? null,
                ];
            }
        } else {
            $tenders[] = [
                'method' => (string) ($data['method'] ?? ''),
                'amount' => round((float) ($data['amount'] ?? 0), 2),
                'reference' => $data['reference'] ?? null,
                'phone' => $data['phone'] ?? null,
                'mpesa_channel' => $data['mpesa_channel'] ?? null,
            ];
        }

        foreach ($tenders as $tender) {
            if (! in_array($tender['method'], ['cash', 'mpesa', 'card'], true)) {
                throw ValidationException::withMessages(['payments' => ['Each payment needs a cash, M-Pesa or card method.']]);
            }
            if ($tender['amount'] <= 0) {
                throw ValidationException::withMessages(['payments' => ['Each payment amount must be greater than zero.']]);
            }
        }

        if (collect($tenders)->contains(fn (array $tender): bool => $tender['method'] === 'cash')
            && $this->latestOpenShift($tenant) === null) {
            throw ValidationException::withMessages([
                'shift' => ['Open a shift before recording a cash collection.'],
            ]);
        }

        $createdPayments = [];
        $response = DB::transaction(function () use ($tenant, $customer, $tenders, $user, &$createdPayments): array {
            $allocated = [];
            $unallocated = 0.0;
            foreach ($tenders as $tender) {
                $result = $this->allocateCustomerPayment(
                    $tenant,
                    $customer,
                    null,
                    $tender['amount'],
                    $tender['method'],
                    $tender,
                    $user,
                );
                $allocated = array_merge($allocated, $result['allocated']);
                $unallocated = round($unallocated + $result['unallocated'], 2);
                $createdPayments = array_merge($createdPayments, $result['payments']);
            }

            return [
                'customer_id' => $customer->uuid,
                'allocated' => $allocated,
                'unallocated' => $unallocated,
                'balance' => $this->customerCreditBalance($customer->fresh()),
            ];
        });

        $mpesa = $this->mpesa->pushForTenders(collect($createdPayments), null);
        if ($mpesa !== null) {
            $response['mpesa'] = $mpesa;
        }

        return $response;
    }

    /**
     * Distribute a collected amount across a customer's debt. When a specific
     * sale is targeted it is settled first; any surplus then flows to the
     * customer's other open invoices oldest-first, and whatever remains is
     * kept as unallocated account credit.
     *
     * @param  array<string, mixed>  $data
     * @return array{allocated: list<array{sale_id: string, amount: float}>, unallocated: float, payments: list<PosSalePayment>}
     */
    private function allocateCustomerPayment(
        Tenant $tenant,
        ?PosCustomer $customer,
        ?PosSale $prioritySale,
        float $amount,
        string $method,
        array $data,
        User $user,
    ): array {
        $remaining = $amount;
        $allocated = [];
        $createdPayments = [];

        $targets = [];
        if ($prioritySale !== null) {
            $targets[] = $prioritySale;
        }
        if ($customer !== null) {
            PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->where('customer_id', $customer->id)
                ->whereIn('status', ['completed', 'partially_returned'])
                ->orderBy('created_at')
                ->with(['payments', 'returns'])
                ->get()
                ->each(function (PosSale $open) use (&$targets, $prioritySale): void {
                    if ($prioritySale === null || $open->id !== $prioritySale->id) {
                        $targets[] = $open;
                    }
                });
        }

        foreach ($targets as $target) {
            if ($remaining <= 0.004) {
                break;
            }
            $balance = $this->saleBalanceInfo($target)['balance'];
            if ($balance <= 0.004) {
                continue;
            }
            $portion = round(min($remaining, $balance), 2);
            $createdPayments[] = PosSalePayment::create([
                'tenant_id' => $tenant->id,
                'sale_id' => $target->id,
                'customer_id' => $customer?->id,
                'activity_id' => $target->activity_id,
                'method' => $method,
                'mpesa_channel' => $method === 'mpesa'
                    ? ($this->mpesaChannel($data['mpesa_channel'] ?? null) ?? 'stk')
                    : null,
                'collection_type' => 'credit_collection',
                'amount' => $portion,
                'reference' => $this->blankToNull($data['reference'] ?? null),
                'phone' => $this->blankToNull($data['phone'] ?? null),
                'shift_id' => $this->openShiftForCollection($tenant, $target)?->id,
                'user_id' => $user->id,
            ]);
            $remaining = round($remaining - $portion, 2);
            $allocated[] = ['sale_id' => $target->uuid, 'amount' => $portion];
        }

        $unallocated = 0.0;
        if ($remaining > 0.004) {
            if ($customer === null) {
                // Walk-in sale with no customer: keep the surplus on the sale
                // itself, matching historical behaviour.
                if ($prioritySale === null) {
                    return ['allocated' => $allocated, 'unallocated' => 0.0, 'payments' => $createdPayments];
                }
                $createdPayments[] = PosSalePayment::create([
                    'tenant_id' => $tenant->id,
                    'sale_id' => $prioritySale?->id,
                    'activity_id' => $prioritySale?->activity_id,
                    'method' => $method,
                    'mpesa_channel' => $method === 'mpesa'
                        ? ($this->mpesaChannel($data['mpesa_channel'] ?? null) ?? 'stk')
                        : null,
                    'collection_type' => 'credit_collection',
                    'amount' => $remaining,
                    'reference' => $this->blankToNull($data['reference'] ?? null),
                    'phone' => $this->blankToNull($data['phone'] ?? null),
                    'shift_id' => $this->openShiftForCollection($tenant, $prioritySale)?->id,
                    'user_id' => $user->id,
                ]);
                $allocated[] = ['sale_id' => $prioritySale->uuid, 'amount' => $remaining];
            } else {
                $createdPayments[] = PosSalePayment::create([
                    'tenant_id' => $tenant->id,
                    'sale_id' => null,
                    'customer_id' => $customer->id,
                    'activity_id' => null,
                    'method' => $method,
                    'mpesa_channel' => $method === 'mpesa'
                        ? ($this->mpesaChannel($data['mpesa_channel'] ?? null) ?? 'stk')
                        : null,
                    'collection_type' => 'credit_collection',
                    'amount' => $remaining,
                    'reference' => $this->blankToNull($data['reference'] ?? null),
                    'phone' => $this->blankToNull($data['phone'] ?? null),
                    'shift_id' => $this->latestOpenShift($tenant)?->id,
                    'user_id' => $user->id,
                ]);
                $unallocated = $remaining;
            }
        }

        return ['allocated' => $allocated, 'unallocated' => $unallocated, 'payments' => $createdPayments];
    }

    private function latestOpenShift(Tenant $tenant): ?PosShift
    {
        return PosShift::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'open')
            ->orderByDesc('opened_at')
            ->first();
    }

    private function assertTenant(Tenant $tenant, Model $model): void
    {
        abort_unless($model->tenant_id === $tenant->id, 404);
    }

    /**
     * @param  list<array{method: string, amount: float, reference: ?string}>  $payments
     */
    private function assertCreditAllowed(?PosCustomer $customer, array $payments): void
    {
        $creditAmount = round(collect($payments)
            ->where('method', 'credit')
            ->sum('amount'), 2);
        if ($creditAmount <= 0) {
            return;
        }

        if ($customer === null) {
            throw ValidationException::withMessages([
                'customer_id' => ['A customer is required to sell on credit.'],
            ]);
        }
        if (! $customer->active) {
            throw ValidationException::withMessages([
                'customer_id' => ['This customer is inactive and cannot buy on credit.'],
            ]);
        }

        if ($customer->credit_limit !== null) {
            $outstanding = $this->customerCreditBalance($customer);
            if ($outstanding + $creditAmount > (float) $customer->credit_limit + 0.005) {
                throw ValidationException::withMessages([
                    'customer_id' => ['This sale would exceed the customer\'s credit limit of '.number_format((float) $customer->credit_limit, 2).'.'],
                ]);
            }
        }
    }

    private function resolveSaleCustomer(Tenant $tenant, ?string $uuid): ?PosCustomer
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        $customer = PosCustomer::where('tenant_id', $tenant->id)->where('uuid', $uuid)->first();
        if ($customer === null) {
            throw ValidationException::withMessages(['customer_id' => ['Customer not found.']]);
        }

        return $customer;
    }

    private function openShiftForCollection(Tenant $tenant, PosSale $sale): ?PosShift
    {
        $base = PosShift::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'open')
            ->orderByDesc('opened_at');

        if ($sale->terminal_id !== null) {
            $shift = (clone $base)->where('terminal_id', $sale->terminal_id)->first();
            if ($shift !== null) {
                return $shift;
            }
        }

        if ($sale->branch_id !== null) {
            $shift = (clone $base)
                ->whereHas('terminal', fn ($terminal) => $terminal->where('branch_id', $sale->branch_id))
                ->first();
            if ($shift !== null) {
                return $shift;
            }
        }

        return $base->first();
    }

    /**
     * @return array{paid: float, balance: float, payment_status: string}
     */
    private function saleBalanceInfo(PosSale $sale): array
    {
        $sale->loadMissing(['payments', 'returns']);

        $paid = round((float) $sale->payments
            ->where('method', '!=', 'credit')
            ->sum('amount'), 2);

        $active = in_array($sale->status, ['completed', 'partially_returned'], true);
        $returns = $active
            ? $sale->returns->where('status', 'completed')
            : collect();
        $returned = round((float) $returns->sum('total_amount'), 2);
        $refunded = round((float) $returns->where('refund_method', '!=', 'none')->sum('total_amount'), 2);

        $balance = $active
            ? max(0.0, round((float) $sale->total_amount - $returned - $paid + $refunded, 2))
            : 0.0;

        $paymentStatus = match (true) {
            ! $active => 'closed',
            $balance <= 0.004 => 'paid',
            $paid > 0.004 => 'partial',
            default => 'unpaid',
        };

        return ['paid' => $paid, 'balance' => $balance, 'payment_status' => $paymentStatus];
    }

    private function customerCreditBalance(PosCustomer $customer): float
    {
        return $this->customerCreditBalances($customer->tenant, new Collection([$customer]))[$customer->id] ?? 0.0;
    }

    /**
     * Outstanding credit per customer: sale totals less completed returns,
     * less money actually collected (non-credit payments), plus cash/card
     * refunds already handed back.
     *
     * @param  Collection<int, PosCustomer>  $customers
     * @return array<int, float>
     */
    private function customerCreditBalances(Tenant $tenant, Collection $customers): array
    {
        $ids = $customers->modelKeys();
        if ($ids === []) {
            return [];
        }

        $sales = PosSale::query()
            ->where('tenant_id', $tenant->id)
            ->whereIn('customer_id', $ids)
            ->whereIn('status', ['completed', 'partially_returned'])
            ->withSum(['payments as paid_amount' => fn ($payments) => $payments->where('method', '!=', 'credit')], 'amount')
            ->get(['id', 'customer_id', 'total_amount', 'paid_amount']);

        // Payments not tied to a specific sale sit on the customer's account
        // as credit and reduce the overall balance.
        $unallocated = PosSalePayment::query()
            ->where('tenant_id', $tenant->id)
            ->whereNull('sale_id')
            ->whereIn('customer_id', $ids)
            ->where('method', '!=', 'credit')
            ->selectRaw('customer_id, COALESCE(SUM(amount), 0) AS total')
            ->groupBy('customer_id')
            ->pluck('total', 'customer_id');

        $balances = [];
        foreach ($unallocated as $customerId => $total) {
            $balances[(int) $customerId] = -1 * round((float) $total, 2);
        }

        if ($sales->isEmpty()) {
            return $balances;
        }

        $returns = PosReturn::query()
            ->where('tenant_id', $tenant->id)
            ->where('status', 'completed')
            ->whereIn('sale_id', $sales->pluck('id')->all())
            ->selectRaw('sale_id, COALESCE(SUM(total_amount), 0) AS returned_total, COALESCE(SUM(CASE WHEN refund_method <> "none" THEN total_amount ELSE 0 END), 0) AS refunded_total')
            ->groupBy('sale_id')
            ->get()
            ->keyBy('sale_id');

        foreach ($sales as $sale) {
            $returned = $returns->get($sale->id);
            // Not clamped per sale: an overpayment on one sale becomes credit
            // that offsets the customer's other outstanding balances, so the
            // customer-level figure may go negative (customer in credit).
            $balance = round(
                (float) $sale->total_amount
                    - (float) ($returned->returned_total ?? 0)
                    - (float) $sale->paid_amount
                    + (float) ($returned->refunded_total ?? 0),
                2,
            );
            $balances[$sale->customer_id] = round(($balances[$sale->customer_id] ?? 0.0) + $balance, 2);
        }

        return $balances;
    }

    /**
     * Sequential per-tenant receipt numbers so receipts follow sale order.
     * Must be called inside a database transaction — the counter row is
     * locked to keep concurrent tills from issuing duplicates.
     */
    private function nextReceiptNumber(Tenant $tenant): string
    {
        $counter = DB::table('pos_receipt_counters')
            ->where('tenant_id', $tenant->id)
            ->lockForUpdate()
            ->first();

        $next = ((int) ($counter->last_number ?? 0)) + 1;
        if ($counter === null) {
            DB::table('pos_receipt_counters')->insert([
                'tenant_id' => $tenant->id,
                'last_number' => $next,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } else {
            DB::table('pos_receipt_counters')
                ->where('tenant_id', $tenant->id)
                ->update(['last_number' => $next, 'updated_at' => now()]);
        }

        return 'RCPT-'.str_pad((string) $next, 6, '0', STR_PAD_LEFT);
    }

    private function blankToNull(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }
        $trimmed = trim($value);

        return $trimmed === '' ? null : $trimmed;
    }

    public function reconcileShift(PosShift $shift, User $user): array
    {
        if ($shift->status !== 'closed') {
            throw ValidationException::withMessages(['shift' => ['Shift must be closed before reconciliation.']]);
        }

        $shift->update([
            'status' => 'reconciled',
            'reconciled_at' => now(),
        ]);

        return $this->shiftPayload($shift->fresh('sales'));
    }

    public function listShifts(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $query = PosShift::where('tenant_id', $tenant->id)
            ->with(['terminal', 'openedBy', 'closedBy', 'sales'])
            ->orderByDesc('opened_at');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $paginator = $query->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosShift $shift) => $this->shiftPayload($shift))
        );

        return ['paginator' => $paginator];
    }

    public function createSupplier(Tenant $tenant, array $data): array
    {
        $supplier = PosSupplier::create([
            'tenant_id' => $tenant->id,
            'name' => $data['name'],
            'contact_person' => $data['contact_person'] ?? null,
            'phone' => $data['phone'] ?? null,
            'email' => $data['email'] ?? null,
            'address' => $data['address'] ?? null,
            'tax_pin' => $data['tax_pin'] ?? null,
            'notes' => $data['notes'] ?? null,
            'active' => true,
        ]);

        return $this->supplierPayload($supplier);
    }

    /**
     * Paginated supplier directory. Large tenants (tens of thousands of
     * suppliers) must never load the whole table at once.
     *
     * @param  array{search?: ?string, filter?: ?string, status?: ?string}  $filters
     */
    public function listSuppliers(Tenant $tenant, array $filters = [], int $perPage = 50): LengthAwarePaginator
    {
        $query = PosSupplier::where('tenant_id', $tenant->id);

        $status = $filters['status'] ?? 'active';
        if ($status === 'active') {
            $query->where('active', true);
        } elseif ($status === 'inactive') {
            $query->where('active', false);
        }

        if (($filters['filter'] ?? '') === 'contact') {
            $query->where(fn ($inner) => $inner
                ->where(fn ($c) => $c->whereNotNull('contact_person')->where('contact_person', '!=', ''))
                ->orWhere(fn ($c) => $c->whereNotNull('phone')->where('phone', '!=', '')));
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(fn ($inner) => $inner
                ->where('name', 'like', $like)
                ->orWhere('contact_person', 'like', $like)
                ->orWhere('phone', 'like', $like)
                ->orWhere('email', 'like', $like));
        }

        $paginator = $query->orderBy('name')->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosSupplier $supplier) => $this->supplierPayload($supplier))
        );

        return $paginator;
    }

    /**
     * Headline counts for the supplier directory, independent of the
     * current search/filter so the stat cards stay stable while paging.
     *
     * @return array{total: int, with_contact: int, inactive: int}
     */
    public function supplierStats(Tenant $tenant): array
    {
        $base = PosSupplier::where('tenant_id', $tenant->id);

        return [
            'total' => (clone $base)->where('active', true)->count(),
            'with_contact' => (clone $base)->where('active', true)
                ->where(fn ($inner) => $inner
                    ->where(fn ($c) => $c->whereNotNull('contact_person')->where('contact_person', '!=', ''))
                    ->orWhere(fn ($c) => $c->whereNotNull('phone')->where('phone', '!=', '')))
                ->count(),
            'inactive' => (clone $base)->where('active', false)->count(),
        ];
    }

    public function supplierProfile(Tenant $tenant, PosSupplier $supplier): array
    {
        $this->assertTenant($tenant, $supplier);

        $purchases = PosPurchase::where('tenant_id', $tenant->id)
            ->where('supplier_id', $supplier->id)
            ->orderByDesc('created_at')
            ->take(50)
            ->with(['items'])
            ->get()
            ->map(fn (PosPurchase $purchase) => [
                'id' => $purchase->uuid,
                'reference' => $purchase->reference,
                'status' => $purchase->status,
                'subtotal' => (float) $purchase->subtotal,
                'tax_amount' => (float) $purchase->tax_amount,
                'total_amount' => (float) $purchase->total_amount,
                'currency' => $purchase->currency,
                'notes' => $purchase->notes,
                'created_at' => $purchase->created_at?->toIso8601String(),
                'items' => $purchase->items->map(fn ($item) => [
                    'product_name' => $item->product_name,
                    'sku' => $item->sku,
                    'quantity' => (float) $item->quantity,
                    'unit' => $item->unit,
                    'unit_cost' => (float) $item->unit_cost,
                    'line_total' => (float) $item->line_total,
                ])->all(),
            ])
            ->all();

        $totalPurchases = PosPurchase::where('tenant_id', $tenant->id)
            ->where('supplier_id', $supplier->id)
            ->sum('total_amount');

        $totalOrders = PosPurchase::where('tenant_id', $tenant->id)
            ->where('supplier_id', $supplier->id)
            ->count();

        return [
            'supplier' => $this->supplierPayload($supplier),
            'purchases' => $purchases,
            'stats' => [
                'total_orders' => $totalOrders,
                'total_purchases' => (float) $totalPurchases,
                'open_orders' => PosPurchase::where('tenant_id', $tenant->id)
                    ->where('supplier_id', $supplier->id)
                    ->where('status', '!=', 'received')
                    ->count(),
            ],
        ];
    }

    public function updateSupplier(Tenant $tenant, PosSupplier $supplier, array $data): array
    {
        $this->assertTenant($tenant, $supplier);

        $supplier->update([
            'name' => $data['name'] ?? $supplier->name,
            'contact_person' => $data['contact_person'] ?? $supplier->contact_person,
            'phone' => $data['phone'] ?? $supplier->phone,
            'email' => $data['email'] ?? $supplier->email,
            'address' => $data['address'] ?? $supplier->address,
            'tax_pin' => $data['tax_pin'] ?? $supplier->tax_pin,
            'notes' => $data['notes'] ?? $supplier->notes,
            'active' => $data['active'] ?? $supplier->active,
        ]);

        return $this->supplierPayload($supplier->fresh());
    }

    public function createPurchase(Tenant $tenant, array $data, User $user): array
    {
        $supplier = null;
        if (! empty($data['supplier_id'] ?? null)) {
            $supplier = PosSupplier::where('uuid', $data['supplier_id'])->first();
            if (! $supplier || $supplier->tenant_id !== $tenant->id) {
                throw ValidationException::withMessages(['supplier_id' => ['Supplier not found.']]);
            }
        }

        $resolved = $this->resolvePurchaseLines($tenant, $data['items'] ?? []);
        $subtotal = $resolved['subtotal'];
        $taxAmount = round((float) ($data['tax_amount'] ?? 0), 2);
        $totalAmount = round((float) ($data['total_amount'] ?? ($subtotal + $taxAmount)), 2);
        $activity = ! empty($data['activity_id'])
            ? $this->activityCatalogue->resolveActivity($tenant, (string) $data['activity_id'], $user)
            : null;

        $purchase = PosPurchase::create([
            'tenant_id' => $tenant->id,
            'reference' => 'PUR-'.Str::upper(Str::random(8)),
            'branch_id' => $this->resolveBranchId($data['branch_id'] ?? null, $tenant->id),
            'activity_id' => $activity?->id,
            'supplier_id' => $supplier?->id,
            'user_id' => $user->id,
            'status' => $data['status'] ?? 'received',
            'subtotal' => $subtotal,
            'tax_amount' => $taxAmount,
            'total_amount' => $totalAmount,
            'currency' => $data['currency'] ?? 'KES',
            'notes' => $data['notes'] ?? null,
        ]);

        foreach ($resolved['lines'] as $line) {
            PosPurchaseItem::create([
                'purchase_id' => $purchase->id,
                'activity_id' => $activity?->id,
                'variant_id' => $line['variant']->id,
                'batch_id' => $line['batch_id'],
                'product_name' => $line['product_name'],
                'sku' => $line['sku'],
                'quantity' => $line['quantity'],
                'unit' => $line['unit'],
                'unit_cost' => $line['unit_cost'],
                'line_total' => $line['line_total'],
            ]);

            if ($purchase->status === 'received') {
                $this->recordMovement(
                    $tenant,
                    $purchase->branch_id,
                    $line['variant'],
                    $line['quantity'],
                    $purchase->reference,
                    'purchase',
                    'brathamatu_pos',
                    $purchase->uuid,
                    $user,
                    $line['unit_cost'],
                    $line['batch_id'],
                    ['purchase_id' => $purchase->id],
                    $activity?->id,
                );
            }
        }

        return $this->purchasePayload($purchase->fresh(['supplier', 'user', 'branch', 'activity', 'items.variant']));
    }

    public function updatePurchase(Tenant $tenant, PosPurchase $purchase, array $data, User $user): array
    {
        if ($tenant->id !== $purchase->tenant_id) {
            throw ValidationException::withMessages(['purchase' => ['Purchase not found.']]);
        }
        if ($purchase->status === 'received') {
            throw ValidationException::withMessages(['purchase' => ['Received purchases cannot be edited — stock has already been booked. Process a return or stock adjustment instead.']]);
        }

        $supplier = null;
        if (! empty($data['supplier_id'] ?? null)) {
            $supplier = PosSupplier::where('uuid', $data['supplier_id'])->first();
            if (! $supplier || $supplier->tenant_id !== $tenant->id) {
                throw ValidationException::withMessages(['supplier_id' => ['Supplier not found.']]);
            }
        }

        $resolved = $this->resolvePurchaseLines($tenant, $data['items'] ?? []);
        $subtotal = $resolved['subtotal'];
        $taxAmount = round((float) ($data['tax_amount'] ?? 0), 2);
        $totalAmount = round((float) ($data['total_amount'] ?? ($subtotal + $taxAmount)), 2);
        $activity = array_key_exists('activity_id', $data)
            ? (! empty($data['activity_id'])
                ? $this->activityCatalogue->resolveActivity($tenant, (string) $data['activity_id'], $user)
                : null)
            : $purchase->activity;

        return DB::transaction(function () use ($tenant, $purchase, $data, $supplier, $resolved, $subtotal, $taxAmount, $totalAmount, $activity): array {
            $purchase->update([
                'branch_id' => $this->resolveBranchId($data['branch_id'] ?? null, $tenant->id),
                'activity_id' => $activity?->id,
                'supplier_id' => $supplier?->id,
                'status' => $data['status'] ?? $purchase->status,
                'subtotal' => $subtotal,
                'tax_amount' => $taxAmount,
                'total_amount' => $totalAmount,
                'currency' => $data['currency'] ?? $purchase->currency,
                'notes' => $data['notes'] ?? null,
            ]);

            $purchase->items()->delete();
            foreach ($resolved['lines'] as $line) {
                PosPurchaseItem::create([
                    'purchase_id' => $purchase->id,
                    'activity_id' => $activity?->id,
                    'variant_id' => $line['variant']->id,
                    'batch_id' => $line['batch_id'],
                    'product_name' => $line['product_name'],
                    'sku' => $line['sku'],
                    'quantity' => $line['quantity'],
                    'unit' => $line['unit'],
                    'unit_cost' => $line['unit_cost'],
                    'line_total' => $line['line_total'],
                ]);
            }

            return $this->purchasePayload($purchase->fresh(['supplier', 'user', 'branch', 'activity', 'items.variant']));
        });
    }

    public function destroyPurchase(Tenant $tenant, PosPurchase $purchase): void
    {
        if ($tenant->id !== $purchase->tenant_id) {
            throw ValidationException::withMessages(['purchase' => ['Purchase not found.']]);
        }
        if ($purchase->status === 'received') {
            throw ValidationException::withMessages(['purchase' => ['Received purchases cannot be deleted — stock has already been booked. Process a return or stock adjustment instead.']]);
        }

        DB::transaction(function () use ($purchase): void {
            $purchase->items()->delete();
            $purchase->delete();
        });
    }

    /**
     * @return array{lines: array<int, array<string, mixed>>, subtotal: float}
     */
    private function resolvePurchaseLines(Tenant $tenant, array $items): array
    {
        if (empty($items)) {
            throw ValidationException::withMessages(['items' => ['At least one item is required.']]);
        }

        $lines = [];
        $subtotal = 0.0;

        foreach ($items as $item) {
            $variant = ProductVariant::where('uuid', $item['variant_id'])->first();
            if (! $variant || $variant->tenant_id !== $tenant->id) {
                throw ValidationException::withMessages(['items' => ['One of the selected products is not in this catalogue.']]);
            }

            $quantity = (float) $item['quantity'];
            $unitCost = (float) $item['unit_cost'];
            $lineTotal = round($quantity * $unitCost, 2);
            $subtotal += $lineTotal;

            $lines[] = [
                'variant' => $variant,
                'batch_id' => $this->resolveBatchId($item['batch_id'] ?? null),
                'product_name' => $item['product_name'],
                'sku' => $item['sku'] ?? $variant->sku,
                'quantity' => $quantity,
                'unit' => $item['unit'] ?? 'pcs',
                'unit_cost' => $unitCost,
                'line_total' => $lineTotal,
            ];
        }

        return ['lines' => $lines, 'subtotal' => round($subtotal, 2)];
    }

    public function receivePurchase(Tenant $tenant, PosPurchase $purchase, User $user): array
    {
        if ($purchase->tenant_id !== $tenant->id) {
            throw ValidationException::withMessages(['purchase' => ['Purchase not found.']]);
        }
        if ($purchase->status !== 'ordered') {
            throw ValidationException::withMessages(['purchase' => ['Only ordered purchases can be received.']]);
        }

        return DB::transaction(function () use ($tenant, $purchase, $user): array {
            $purchase->loadMissing('items.variant');

            foreach ($purchase->items as $item) {
                if ($item->variant === null) {
                    continue;
                }
                $this->recordMovement(
                    $tenant,
                    $purchase->branch_id,
                    $item->variant,
                    (float) $item->quantity,
                    $purchase->reference,
                    'purchase',
                    'brathamatu_pos',
                    $purchase->uuid,
                    $user,
                    (float) $item->unit_cost,
                    $item->batch_id !== null ? (int) $item->batch_id : null,
                    ['purchase_id' => $purchase->id],
                    $purchase->activity_id,
                );
            }

            $purchase->update(['status' => 'received']);

            return $this->purchasePayload($purchase->fresh(['supplier', 'user', 'branch', 'activity', 'items.variant']));
        });
    }

    /**
     * Paginated purchase orders with status/search filters and headline
     * stats, so large tenants never load the full purchase ledger.
     *
     * @param  array{status?: ?string, search?: ?string}  $filters
     * @return array{paginator: LengthAwarePaginator, stats: array{total: int, received: int, spend: float}}
     */
    public function listPurchases(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $query = PosPurchase::where('tenant_id', $tenant->id)
            ->with(['supplier', 'user', 'branch', 'activity', 'items.variant'])
            ->orderByDesc('created_at');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(fn ($inner) => $inner
                ->where('reference', 'like', $like)
                ->orWhereHas('supplier', fn ($supplier) => $supplier->where('name', 'like', $like))
                ->orWhereHas('user', fn ($user) => $user->where('name', 'like', $like))
                ->orWhereHas('branch', fn ($branch) => $branch->where('name', 'like', $like))
                ->orWhereHas('activity', fn ($activity) => $activity->where('name', 'like', $like))
                ->orWhereHas('items', fn ($items) => $items->where('product_name', 'like', $like)));
        }

        $statsRow = (clone $query)->reorder()->toBase()
            ->selectRaw('COUNT(*) AS total')
            ->selectRaw("COALESCE(SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END), 0) AS received")
            ->selectRaw("COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_amount ELSE 0 END), 0) AS spend")
            ->first();

        $paginator = $query->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosPurchase $purchase) => $this->purchasePayload($purchase))
        );

        return [
            'paginator' => $paginator,
            'stats' => [
                'total' => (int) ($statsRow->total ?? 0),
                'received' => (int) ($statsRow->received ?? 0),
                'spend' => round((float) ($statsRow->spend ?? 0), 2),
            ],
        ];
    }

    public function cashReconciliation(Tenant $tenant, string $shiftId): array
    {
        $shift = PosShift::where('tenant_id', $tenant->id)->where('uuid', $shiftId)->firstOrFail();
        $sales = $shift->sales()
            ->with('payments')
            ->whereIn('status', ['completed', 'partially_returned', 'returned'])
            ->get();
        $returns = $shift->returns()->where('status', 'completed')->get();

        // Payments attribute to a shift explicitly (debt collections recorded
        // during the shift) or implicitly through their sale's shift.
        $tendered = PosSalePayment::query()
            ->where('tenant_id', $tenant->id)
            ->where(function ($query) use ($shift): void {
                $query->where('shift_id', $shift->id)
                    ->orWhere(fn ($inner) => $inner
                        ->whereNull('shift_id')
                        ->whereHas('sale', fn ($sale) => $sale
                            ->where('shift_id', $shift->id)
                            ->whereIn('status', ['completed', 'partially_returned', 'returned'])));
            })
            ->get(['method', 'amount', 'collection_type']);
        $tenderedSales = $tendered->where('collection_type', '!=', 'credit_collection');
        $tenderedCollections = $tendered->where('collection_type', 'credit_collection');
        $salesByMethod = fn (string $method): float => (float) $tenderedSales->where('method', $method)->sum('amount');
        $collectionsByMethod = fn (string $method): float => (float) $tenderedCollections->where('method', $method)->sum('amount');
        $cashSales = $salesByMethod('cash');
        $cashCollections = $collectionsByMethod('cash');
        $cashRefunds = (float) $returns->where('refund_method', 'cash')->sum('total_amount');

        return [
            'shift_id' => $shift->uuid,
            'opening_float' => (float) $shift->opening_float,
            'expected_cash' => (float) $shift->opening_float + $cashSales + $cashCollections - $cashRefunds,
            'actual_cash' => $shift->actual_cash !== null ? (float) $shift->actual_cash : null,
            'cash_variance' => $shift->cash_variance !== null ? (float) $shift->cash_variance : null,
            'cash_sales' => $cashSales,
            'cash_collections' => $cashCollections,
            'card_sales' => $salesByMethod('card'),
            'card_collections' => $collectionsByMethod('card'),
            'mpesa_sales' => $salesByMethod('mpesa'),
            'mpesa_collections' => $collectionsByMethod('mpesa'),
            'cash_refunds' => $cashRefunds,
            'total_sales' => $shift->totalSales(),
            'transaction_count' => $sales->count(),
            'return_count' => $returns->count(),
            'status' => $shift->status,
            'reconciled_at' => $shift->reconciled_at?->toIso8601String(),
        ];
    }

    public function posSummary(Tenant $tenant, ?int $branchId = null): array
    {
        $startOfDay = Carbon::today()->startOfDay();
        $endOfDay = Carbon::today()->endOfDay();

        // When the caller pinned a branch in the workspace switcher, every
        // branch-attributable figure below is scoped to it. Receivables stay
        // tenant-wide because customers are not branch-bound.
        $inBranch = fn ($query) => $branchId === null
            ? $query
            : $query->where('branch_id', $branchId);
        $saleInBranch = fn ($query) => $branchId === null
            ? $query
            : $query->whereHas('sale', fn ($sale) => $sale->where('branch_id', $branchId));
        $shiftInBranch = fn ($query) => $branchId === null
            ? $query
            : $query->whereHas('terminal', fn ($terminal) => $terminal->where('branch_id', $branchId));

        // Money received today. Payment rows are authoritative; legacy sales
        // without payment rows fall back to their payment_method.
        $payments = $saleInBranch(
            PosSalePayment::query()
                ->where('tenant_id', $tenant->id)
                ->whereBetween('created_at', [$startOfDay, $endOfDay])
        )->get(['method', 'amount', 'collection_type']);

        $legacySales = $inBranch(
            PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->whereBetween('created_at', [$startOfDay, $endOfDay])
                ->whereIn('status', ['completed', 'partially_returned', 'returned'])
                ->whereDoesntHave('payments')
        )->get(['payment_method', 'total_amount']);

        $tenders = $payments
            ->where('collection_type', '!=', 'credit_collection')
            ->map(fn (PosSalePayment $payment): array => [
                'method' => $payment->method,
                'amount' => (float) $payment->amount,
            ])
            ->concat($legacySales->map(fn (PosSale $sale): array => [
                'method' => in_array($sale->payment_method, ['cash', 'mpesa', 'card'], true)
                    ? $sale->payment_method
                    : 'credit',
                'amount' => (float) $sale->total_amount,
            ]));

        $collections = $payments
            ->where('collection_type', 'credit_collection')
            ->map(fn (PosSalePayment $payment): array => [
                'method' => $payment->method,
                'amount' => (float) $payment->amount,
            ]);

        $sumByMethod = function ($rows, string $method): float {
            return round((float) $rows->where('method', $method)->sum('amount'), 2);
        };

        $todaySales = $inBranch(
            PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->whereBetween('created_at', [$startOfDay, $endOfDay])
                ->whereIn('status', ['completed', 'partially_returned', 'returned'])
        );

        $todayReturns = $inBranch(
            PosReturn::query()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'completed')
                ->whereBetween('created_at', [$startOfDay, $endOfDay])
        )->get(['total_amount', 'refund_method']);

        // Receivables: outstanding balances aggregated in SQL — the full
        // customer table is never hydrated, so the summary stays fast for
        // tenants with tens of thousands of customers.
        $balances = $this->customerBalanceSubquery($tenant);

        $debtorQuery = DB::table('pos_customers as c')
            ->joinSub($balances, 'd', 'd.customer_id', '=', 'c.id')
            ->where('c.tenant_id', $tenant->id)
            ->whereRaw('d.balance > 0.005');

        $receivableTotals = (clone $debtorQuery)
            ->selectRaw('COUNT(*) AS debtors, COALESCE(SUM(d.balance), 0) AS outstanding')
            ->first();

        $topDebtors = (clone $debtorQuery)
            ->select('c.uuid', 'c.name', 'c.phone', 'c.email', 'd.balance')
            ->orderByDesc('d.balance')
            ->orderBy('c.id')
            ->limit(5)
            ->get()
            ->map(fn ($row): array => [
                'id' => $row->uuid,
                'name' => $row->name ?? 'Unknown',
                'phone' => $row->phone,
                'email' => $row->email,
                'balance' => round((float) $row->balance, 2),
            ])
            ->all();

        $customersInCredit = DB::table('pos_customers as c')
            ->joinSub($balances, 'd', 'd.customer_id', '=', 'c.id')
            ->where('c.tenant_id', $tenant->id)
            ->whereRaw('d.balance < -0.005')
            ->count();

        $pendingPurchases = $inBranch(
            PosPurchase::query()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'ordered')
        )
            ->selectRaw('COUNT(*) AS aggregate, COALESCE(SUM(total_amount), 0) AS total')
            ->first();

        // Last 7 days of sales for the trend chart — zero-filled so the
        // chart always shows a continuous week.
        $weekStart = Carbon::today()->subDays(6)->startOfDay();
        $dailyRows = $inBranch(
            PosSale::query()
                ->where('tenant_id', $tenant->id)
                ->where('created_at', '>=', $weekStart)
                ->whereIn('status', ['completed', 'partially_returned', 'returned'])
        )
            ->selectRaw('DATE(created_at) AS day, COALESCE(SUM(total_amount), 0) AS total, COUNT(*) AS transactions')
            ->groupBy('day')
            ->orderBy('day')
            ->get()
            ->keyBy('day');

        $trend = collect(range(6, 0))->map(function (int $daysAgo) use ($dailyRows): array {
            $day = Carbon::today()->subDays($daysAgo)->toDateString();
            $row = $dailyRows->get($day);

            return [
                'date' => $day,
                'sales_total' => round((float) ($row->total ?? 0), 2),
                'transaction_count' => (int) ($row->transactions ?? 0),
            ];
        })->all();

        $topProducts = PosSaleItem::query()
            ->whereIn('sale_id', (clone $todaySales)->pluck('id'))
            ->selectRaw('product_name, SUM(quantity) AS total_quantity, SUM(line_total) AS total_amount')
            ->groupBy('product_name')
            ->orderByDesc('total_amount')
            ->limit(5)
            ->get()
            ->map(fn ($item): array => [
                'product_name' => $item->product_name,
                'quantity' => (float) $item->total_quantity,
                'total_amount' => round((float) $item->total_amount, 2),
            ])
            ->all();

        return [
            'today' => [
                'date' => Carbon::today()->toDateString(),
                'sales_total' => round((float) (clone $todaySales)->sum('total_amount'), 2),
                'transaction_count' => (clone $todaySales)->count(),
                'cash_sales' => $sumByMethod($tenders, 'cash'),
                'mpesa_sales' => $sumByMethod($tenders, 'mpesa'),
                'card_sales' => $sumByMethod($tenders, 'card'),
                'credit_sales' => $sumByMethod($tenders, 'credit'),
                'cash_collections' => $sumByMethod($collections, 'cash'),
                'mpesa_collections' => $sumByMethod($collections, 'mpesa'),
                'card_collections' => $sumByMethod($collections, 'card'),
                'returns_total' => round((float) $todayReturns->sum('total_amount'), 2),
                'cash_refunds' => round((float) $todayReturns->where('refund_method', 'cash')->sum('total_amount'), 2),
                'discounts_total' => round((float) (clone $todaySales)->where('discount_amount', '>', 0)->sum('discount_amount'), 2),
                'discounted_sales' => (clone $todaySales)->where('discount_amount', '>', 0)->count(),
            ],
            'receivables' => [
                'debtor_count' => (int) ($receivableTotals->debtors ?? 0),
                'total_outstanding' => round((float) ($receivableTotals->outstanding ?? 0), 2),
                'customers_in_credit' => $customersInCredit,
                'top_debtors' => $topDebtors,
            ],
            'pending' => [
                'purchase_orders' => (int) ($pendingPurchases->aggregate ?? 0),
                'purchase_orders_total' => round((float) ($pendingPurchases->total ?? 0), 2),
                'discount_requests' => $inBranch(
                    PosDiscountRequest::query()
                        ->where('tenant_id', $tenant->id)
                        ->where('status', 'pending')
                )->count(),
                'cash_differences' => ($branchId === null
                    ? PosCashDifference::query()
                    : PosCashDifference::query()->whereHas('shift.terminal', fn ($terminal) => $terminal->where('branch_id', $branchId)))
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'pending')
                    ->count(),
                'open_shifts' => $shiftInBranch(
                    PosShift::query()
                        ->where('tenant_id', $tenant->id)
                        ->where('status', 'open')
                )->count(),
            ],
            'analytics' => [
                'trend_7d' => $trend,
                'top_products' => $topProducts,
            ],
        ];
    }

    public function dailySummary(Tenant $tenant, ?string $date = null): array
    {
        $date = $date ?? now()->toDateString();
        $startOfDay = Carbon::parse($date)->startOfDay();
        $endOfDay = Carbon::parse($date)->endOfDay();

        $terminals = PosTerminal::where('tenant_id', $tenant->id)
            ->with(['shifts' => function ($query) use ($startOfDay, $endOfDay) {
                $query->whereBetween('opened_at', [$startOfDay, $endOfDay])
                    ->with(['openedBy', 'closedBy', 'sales.payments', 'sales.user', 'returns'])
                    ->orderByDesc('opened_at');
            }])
            ->orderBy('name')
            ->get();

        $terminalSummaries = [];
        $grandTotals = [
            'total_sales' => 0.0,
            'total_cash_sales' => 0.0,
            'total_mpesa_sales' => 0.0,
            'total_card_sales' => 0.0,
            'total_cash_collections' => 0.0,
            'total_mpesa_collections' => 0.0,
            'total_card_collections' => 0.0,
            'total_returns' => 0.0,
            'total_transactions' => 0,
            'total_variance' => 0.0,
            'terminals_with_variance' => 0,
        ];

        foreach ($terminals as $terminal) {
            $shiftSummaries = [];
            $terminalTotals = [
                'total_sales' => 0.0,
                'total_cash_sales' => 0.0,
                'total_mpesa_sales' => 0.0,
                'total_card_sales' => 0.0,
                'total_cash_collections' => 0.0,
                'total_mpesa_collections' => 0.0,
                'total_card_collections' => 0.0,
                'total_returns' => 0.0,
                'total_transactions' => 0,
                'total_variance' => 0.0,
                'shifts_count' => 0,
            ];

            foreach ($terminal->shifts as $shift) {
                $reconciliation = $this->cashReconciliation($tenant, $shift->uuid);
                $shiftSummary = [
                    'shift_id' => $shift->uuid,
                    'opened_by' => $shift->openedBy?->name,
                    'closed_by' => $shift->closedBy?->name,
                    'opened_at' => $shift->opened_at?->toIso8601String(),
                    'closed_at' => $shift->closed_at?->toIso8601String(),
                    'status' => $shift->status,
                    'reconciled_at' => $shift->reconciled_at?->toIso8601String(),
                    'opening_float' => (float) $shift->opening_float,
                    'expected_cash' => $reconciliation['expected_cash'],
                    'actual_cash' => $reconciliation['actual_cash'],
                    'cash_variance' => $reconciliation['cash_variance'],
                    'cash_sales' => $reconciliation['cash_sales'],
                    'cash_collections' => $reconciliation['cash_collections'],
                    'card_sales' => $reconciliation['card_sales'],
                    'card_collections' => $reconciliation['card_collections'],
                    'mpesa_sales' => $reconciliation['mpesa_sales'],
                    'mpesa_collections' => $reconciliation['mpesa_collections'],
                    'cash_refunds' => $reconciliation['cash_refunds'],
                    'total_sales' => $reconciliation['total_sales'],
                    'transaction_count' => $reconciliation['transaction_count'],
                    'return_count' => $reconciliation['return_count'],
                    'variance_explanation' => $this->explainVariance($reconciliation),
                    'sales_by_user' => $this->salesByUserForShift($shift),
                    'top_products' => $this->topProductsForShift($shift),
                ];

                $shiftSummaries[] = $shiftSummary;

                $terminalTotals['total_sales'] += $reconciliation['total_sales'];
                $terminalTotals['total_cash_sales'] += $reconciliation['cash_sales'];
                $terminalTotals['total_mpesa_sales'] += $reconciliation['mpesa_sales'];
                $terminalTotals['total_card_sales'] += $reconciliation['card_sales'];
                $terminalTotals['total_cash_collections'] += $reconciliation['cash_collections'];
                $terminalTotals['total_mpesa_collections'] += $reconciliation['mpesa_collections'];
                $terminalTotals['total_card_collections'] += $reconciliation['card_collections'];
                $terminalTotals['total_returns'] += $reconciliation['cash_refunds'];
                $terminalTotals['total_transactions'] += $reconciliation['transaction_count'];
                $terminalTotals['total_variance'] += abs($reconciliation['cash_variance'] ?? 0);
                $terminalTotals['shifts_count']++;

                $grandTotals['total_sales'] += $reconciliation['total_sales'];
                $grandTotals['total_cash_sales'] += $reconciliation['cash_sales'];
                $grandTotals['total_mpesa_sales'] += $reconciliation['mpesa_sales'];
                $grandTotals['total_card_sales'] += $reconciliation['card_sales'];
                $grandTotals['total_cash_collections'] += $reconciliation['cash_collections'];
                $grandTotals['total_mpesa_collections'] += $reconciliation['mpesa_collections'];
                $grandTotals['total_card_collections'] += $reconciliation['card_collections'];
                $grandTotals['total_returns'] += $reconciliation['cash_refunds'];
                $grandTotals['total_transactions'] += $reconciliation['transaction_count'];
                $grandTotals['total_variance'] += abs($reconciliation['cash_variance'] ?? 0);
            }

            if ($terminalTotals['total_variance'] > 0.01) {
                $grandTotals['terminals_with_variance']++;
            }

            $terminalSummaries[] = [
                'terminal_id' => $terminal->uuid,
                'terminal_name' => $terminal->name,
                'shifts' => $shiftSummaries,
                'totals' => $terminalTotals,
            ];
        }

        return [
            'date' => $date,
            'terminals' => $terminalSummaries,
            'grand_totals' => $grandTotals,
        ];
    }

    private function explainVariance(array $reconciliation): ?string
    {
        $variance = $reconciliation['cash_variance'];
        if ($variance === null || abs($variance) < 0.01) {
            return null;
        }

        $direction = $variance > 0 ? 'over' : 'short';
        $amount = abs($variance);

        $explanations = [];

        if ($reconciliation['cash_refunds'] > 0) {
            $explanations[] = "Cash refunds of KES {$reconciliation['cash_refunds']} were processed during this shift.";
        }

        if ($reconciliation['cash_collections'] > 0) {
            $explanations[] = "Cash debt collections of KES {$reconciliation['cash_collections']} were recorded.";
        }

        if ($reconciliation['transaction_count'] > 50) {
            $explanations[] = "High transaction volume ({$reconciliation['transaction_count']} sales) may increase counting errors.";
        }

        if (empty($explanations)) {
            $explanations[] = 'No specific explanation identified. Please verify cash handling procedures.';
        }

        return "Cash {$direction} by KES {$amount}. ".implode(' ', $explanations);
    }

    private function salesByUserForShift(PosShift $shift): array
    {
        return $shift->sales()
            ->whereIn('status', ['completed', 'partially_returned', 'returned'])
            ->with('user')
            ->get()
            ->groupBy('user_id')
            ->map(function ($sales, $userId) {
                $user = $sales->first()->user;

                return [
                    'user_id' => $user?->uuid,
                    'user_name' => $user?->name ?? 'Unknown',
                    'sale_count' => $sales->count(),
                    'total_amount' => (float) $sales->sum('total_amount'),
                    'cash_amount' => (float) $sales->where('payment_method', 'cash')->sum('total_amount'),
                    'mpesa_amount' => (float) $sales->where('payment_method', 'mpesa')->sum('total_amount'),
                    'card_amount' => (float) $sales->where('payment_method', 'card')->sum('total_amount'),
                ];
            })
            ->values()
            ->all();
    }

    private function topProductsForShift(PosShift $shift): array
    {
        return PosSaleItem::whereIn('sale_id', $shift->sales()->pluck('id'))
            ->selectRaw('product_name, SUM(quantity) as total_quantity, SUM(line_total) as total_amount')
            ->groupBy('product_name')
            ->orderByDesc('total_amount')
            ->limit(10)
            ->get()
            ->map(fn ($item) => [
                'product_name' => $item->product_name,
                'quantity' => (float) $item->total_quantity,
                'total_amount' => (float) $item->total_amount,
            ])
            ->all();
    }

    /**
     * Paginated customer directory. Tenants can hold tens of thousands of
     * customers, so the full set is never loaded at once — search, filters
     * and sorts run in the database (or over the bounded debtor set).
     *
     * @param  array{search?: ?string, filter?: ?string, sort?: ?string, over_limit?: mixed, page?: mixed}  $filters
     * @return array{paginator: LengthAwarePaginator, stats: array<string, int|float|string|null>}
     */
    public function listCustomers(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $stats = $this->customerStats($tenant);

        if (($filters['filter'] ?? '') === 'debtors') {
            $result = $this->listDebtorCustomers($tenant, $filters, $perPage);

            return [
                'paginator' => $result['paginator'],
                'stats' => [...$stats, ...$result['stats']],
            ];
        }

        $query = PosCustomer::where('tenant_id', $tenant->id)->orderBy('name');

        if (! empty($filters['search'])) {
            $search = '%'.$filters['search'].'%';
            $query->where(fn ($inner) => $inner
                ->where('name', 'like', $search)
                ->orWhere('phone', 'like', $search)
                ->orWhere('email', 'like', $search)
                ->orWhere('customer_number', 'like', $search));
        }

        match ($filters['filter'] ?? '') {
            'active' => $query->where('active', true),
            'reward' => $query->where('reward_member', true),
            'recent' => $query->where('created_at', '>=', now()->subDays(30)),
            default => null,
        };

        match ($filters['sort'] ?? 'name') {
            'newest' => $query->reorder()->orderByDesc('created_at'),
            'oldest' => $query->reorder()->orderBy('created_at'),
            default => null,
        };

        $paginator = $query->paginate($perPage);
        $customers = $paginator->getCollection();
        $balances = $this->customerCreditBalances($tenant, $customers);
        $paginator->setCollection(
            $customers->map(fn (PosCustomer $customer) => $this->customerPayload($customer, $balances[$customer->id] ?? 0.0))
        );

        return ['paginator' => $paginator, 'stats' => $stats];
    }

    /**
     * Headline counts for the customer directory, independent of the
     * current search/filter so the stat cards stay stable while paging.
     *
     * @return array{total: int, active: int, reward: int, recent: int}
     */
    public function customerStats(Tenant $tenant): array
    {
        $base = PosCustomer::where('tenant_id', $tenant->id);

        return [
            'total' => (clone $base)->count(),
            'active' => (clone $base)->where('active', true)->count(),
            'reward' => (clone $base)->where('reward_member', true)->count(),
            'recent' => (clone $base)->where('created_at', '>=', now()->subDays(30))->count(),
        ];
    }

    /**
     * Customers with an outstanding credit balance. Balances are aggregated
     * in SQL per customer so the debtor set is never hydrated — tenants can
     * hold tens of thousands of customers and debtors without the directory
     * loading every sale, payment and return into memory.
     *
     * @param  array{search?: ?string, sort?: ?string, over_limit?: mixed, page?: mixed}  $filters
     * @return array{paginator: LengthAwarePaginator, stats: array{outstanding: float, debtors: int, over_limit: int, no_limit: int, largest_balance: float, largest_name: ?string}}
     */
    private function listDebtorCustomers(Tenant $tenant, array $filters, int $perPage): array
    {
        $debtors = $this->customerBalanceSubquery($tenant);

        $statsQuery = DB::table('pos_customers as c')
            ->joinSub($debtors, 'd', 'd.customer_id', '=', 'c.id')
            ->where('c.tenant_id', $tenant->id)
            ->whereRaw('d.balance > 0.004');

        $statsRow = (clone $statsQuery)->selectRaw(
            'COUNT(*) AS debtors, '
            .'COALESCE(SUM(d.balance), 0) AS outstanding, '
            .'COALESCE(SUM(CASE WHEN c.credit_limit IS NOT NULL AND d.balance > c.credit_limit + 0.004 THEN 1 ELSE 0 END), 0) AS over_limit, '
            .'COALESCE(SUM(CASE WHEN c.credit_limit IS NULL THEN 1 ELSE 0 END), 0) AS no_limit'
        )->first();

        $largest = (clone $statsQuery)
            ->select('c.name', 'd.balance')
            ->orderByDesc('d.balance')
            ->orderBy('c.id')
            ->first();

        $stats = [
            'outstanding' => round((float) ($statsRow->outstanding ?? 0), 2),
            'debtors' => (int) ($statsRow->debtors ?? 0),
            'over_limit' => (int) ($statsRow->over_limit ?? 0),
            'no_limit' => (int) ($statsRow->no_limit ?? 0),
            'largest_balance' => round((float) ($largest->balance ?? 0), 2),
            'largest_name' => $largest->name ?? null,
        ];

        $query = (clone $statsQuery);

        if (! empty($filters['over_limit'])) {
            $query->whereNotNull('c.credit_limit')
                ->whereRaw('d.balance > c.credit_limit + 0.004');
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(fn ($inner) => $inner
                ->where('c.name', 'like', $like)
                ->orWhere('c.phone', 'like', $like)
                ->orWhere('c.email', 'like', $like)
                ->orWhere('c.customer_number', 'like', $like));
        }

        match ($filters['sort'] ?? 'balance') {
            'name' => $query->orderBy('c.name'),
            'oldest' => $query->orderBy('c.created_at'),
            default => $query->orderByDesc('d.balance')->orderBy('c.id'),
        };

        $page = max(1, (int) ($filters['page'] ?? 1));
        $total = (clone $query)->count();
        $rows = $query->forPage($page, $perPage)->get(['c.*', 'd.balance']);

        $customers = PosCustomer::whereIn('id', $rows->pluck('id')->all())->get()->keyBy('id');
        $items = $rows
            ->map(fn ($row) => ($customer = $customers->get($row->id))
                ? $this->customerPayload($customer, round((float) $row->balance, 2))
                : null)
            ->filter()
            ->values()
            ->all();

        return [
            'paginator' => new \Illuminate\Pagination\LengthAwarePaginator($items, $total, $perPage, $page, [
                'path' => \Illuminate\Pagination\LengthAwarePaginator::resolveCurrentPath(),
            ]),
            'stats' => $stats,
        ];
    }

    /**
     * Per-customer credit balance as a subquery, mirroring
     * customerCreditBalances(): sale totals less completed returns, less
     * non-credit payments collected against those sales, plus cash/card
     * refunds handed back, less unallocated customer payments. Covers every
     * customer who has sales or unallocated payments — including customers
     * in credit — so callers can filter on the balance in SQL. The full
     * customer table is never hydrated.
     */
    private function customerBalanceSubquery(Tenant $tenant): Builder
    {
        $returns = DB::table('pos_returns')
            ->select('sale_id')
            ->selectRaw('SUM(total_amount) AS returned_total')
            ->selectRaw('SUM(CASE WHEN refund_method <> \'none\' THEN total_amount ELSE 0 END) AS refunded_total')
            ->where('tenant_id', $tenant->id)
            ->where('status', 'completed')
            ->groupBy('sale_id');

        $salePayments = DB::table('pos_sale_payments')
            ->select('sale_id')
            ->selectRaw('SUM(amount) AS paid_total')
            ->where('tenant_id', $tenant->id)
            ->where('method', '!=', 'credit')
            ->whereNotNull('sale_id')
            ->groupBy('sale_id');

        $unallocated = DB::table('pos_sale_payments')
            ->select('customer_id')
            ->selectRaw('SUM(amount) AS unallocated_total')
            ->where('tenant_id', $tenant->id)
            ->whereNull('sale_id')
            ->where('method', '!=', 'credit')
            ->whereNotNull('customer_id')
            ->groupBy('customer_id');

        $saleSide = DB::table('pos_sales as s')
            ->leftJoinSub($returns, 'ret', 'ret.sale_id', '=', 's.id')
            ->leftJoinSub($salePayments, 'pay', 'pay.sale_id', '=', 's.id')
            ->where('s.tenant_id', $tenant->id)
            ->whereIn('s.status', ['completed', 'partially_returned'])
            ->whereNotNull('s.customer_id')
            ->groupBy('s.customer_id')
            ->select('s.customer_id')
            ->selectRaw('SUM(s.total_amount - COALESCE(ret.returned_total, 0) - COALESCE(pay.paid_total, 0) + COALESCE(ret.refunded_total, 0)) AS sale_balance');

        // Customers enter the balance set through credit sales or through
        // unallocated payments (money held on account with no sale yet).
        $universe = DB::table('pos_sales')
            ->select('customer_id')
            ->where('tenant_id', $tenant->id)
            ->whereIn('status', ['completed', 'partially_returned'])
            ->whereNotNull('customer_id')
            ->union(
                DB::table('pos_sale_payments')
                    ->select('customer_id')
                    ->where('tenant_id', $tenant->id)
                    ->whereNull('sale_id')
                    ->where('method', '!=', 'credit')
                    ->whereNotNull('customer_id')
            );

        return DB::query()
            ->fromSub($universe, 'u')
            ->leftJoinSub($saleSide, 'b', 'b.customer_id', '=', 'u.customer_id')
            ->leftJoinSub($unallocated, 'un', 'un.customer_id', '=', 'u.customer_id')
            ->select('u.customer_id')
            ->selectRaw('(COALESCE(b.sale_balance, 0) - COALESCE(un.unallocated_total, 0)) AS balance');
    }

    public function createCustomer(Tenant $tenant, array $data): array
    {
        $customer = PosCustomer::create([
            'tenant_id' => $tenant->id,
            'name' => $data['name'],
            'phone' => $data['phone'] ?? null,
            'email' => $data['email'] ?? null,
            'address' => $data['address'] ?? null,
            'loyalty_id' => $data['loyalty_id'] ?? null,
            'reward_member' => (bool) ($data['reward_member'] ?? false),
            'credit_limit' => $data['credit_limit'] ?? 0,
            'notes' => $data['notes'] ?? null,
            'active' => true,
        ]);

        $customer->assignTrackingNumber();

        return $this->customerPayload($customer, 0.0);
    }

    public function updateCustomer(PosCustomer $customer, array $data): array
    {
        $customer->update($data);

        return $this->customerPayload($customer->fresh(), $this->customerCreditBalance($customer->fresh()));
    }

    /**
     * Everything the customer profile page needs in one payload: contact and
     * credit details, lifetime stats, their sales and every payment collected.
     *
     * @return array<string, mixed>
     */
    public function customerProfile(Tenant $tenant, PosCustomer $customer, bool $includeCostProfit = true): array
    {
        abort_unless($customer->tenant_id === $tenant->id, 404);

        $sales = PosSale::query()
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->with(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest', 'returns', 'branch'])
            ->orderByDesc('created_at')
            ->limit(100)
            ->get();

        $salePayloads = $sales->map(fn (PosSale $sale) => $this->salePayload($sale, $includeCostProfit))->all();

        $openSales = array_values(array_filter(
            $salePayloads,
            fn (array $sale): bool => in_array($sale['status'], ['completed', 'partially_returned'], true)
                && ($sale['balance_due'] ?? 0) > 0.004,
        ));
        $overdueSales = array_values(array_filter(
            $openSales,
            fn (array $sale): bool => (bool) ($sale['is_overdue'] ?? false),
        ));

        $balance = $this->customerCreditBalance($customer);
        $limit = $customer->credit_limit !== null ? (float) $customer->credit_limit : null;

        $activeSales = $sales->whereIn('status', ['completed', 'partially_returned']);
        $lifetimeTotal = round((float) $activeSales->sum('total_amount'), 2);
        $unallocatedCollected = round((float) PosSalePayment::query()
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->whereNull('sale_id')
            ->where('method', '!=', 'credit')
            ->sum('amount'), 2);
        $amountCollected = round((float) $activeSales
            ->flatMap(fn (PosSale $sale) => $sale->payments)
            ->where('method', '!=', 'credit')
            ->sum('amount') + $unallocatedCollected, 2);

        $payments = PosSalePayment::query()
            ->where('tenant_id', $tenant->id)
            ->where(fn ($query) => $query
                ->whereIn('sale_id', $sales->pluck('id')->all())
                ->orWhere(fn ($inner) => $inner
                    ->where('customer_id', $customer->id)
                    ->whereNull('sale_id')))
            ->with(['sale', 'user'])
            ->orderByDesc('created_at')
            ->limit(100)
            ->get()
            ->map(fn (PosSalePayment $payment) => [
                'id' => $payment->uuid,
                'sale_id' => $payment->sale?->uuid,
                'sale_reference' => $payment->sale?->reference,
                'method' => $payment->method,
                'mpesa_channel' => $payment->mpesa_channel,
                'collection_type' => $payment->collection_type,
                'amount' => (float) $payment->amount,
                'reference' => $payment->reference,
                'phone' => $payment->phone,
                'status' => $payment->status ?? 'recorded',
                'collected_by' => $payment->user?->name,
                'created_at' => $payment->created_at?->toIso8601String(),
            ])->all();

        $oldestOpen = collect($openSales)
            ->sortBy('created_at')
            ->first();

        return [
            'customer' => $this->customerPayload($customer, $balance),
            'stats' => [
                'balance' => $balance,
                'credit_limit' => $limit,
                'available_credit' => $limit !== null ? round($limit - $balance, 2) : null,
                'overdue_balance' => round(array_sum(array_map(
                    fn (array $sale): float => (float) ($sale['balance_due'] ?? 0),
                    $overdueSales,
                )), 2),
                'overdue_sales' => count($overdueSales),
                'open_sales' => count($openSales),
                'total_sales' => $sales->count(),
                'lifetime_total' => $lifetimeTotal,
                'amount_collected' => $amountCollected,
                'oldest_unpaid_at' => $oldestOpen['created_at'] ?? null,
            ],
            'sales' => $salePayloads,
            'payments' => $payments,
            'loyalty' => [
                'config' => $this->loyalty->config($tenant),
                'entries' => $this->loyalty->entries($tenant, $customer, 50),
            ],
        ];
    }

    /**
     * Date-ordered account statement: every invoice, return, refund and
     * payment with a running balance, oldest first.
     *
     * @return array<string, mixed>
     */
    public function customerStatement(Tenant $tenant, PosCustomer $customer, ?string $from = null, ?string $to = null): array
    {
        abort_unless($customer->tenant_id === $tenant->id, 404);

        // Bound the ledger build: a customer with an extreme history would
        // otherwise hydrate every sale/payment into memory. When the cap is
        // hit we keep the most recent entries and flag the statement as
        // truncated so the UI can prompt for a narrower date range.
        $statementLimit = 5000;
        $sales = PosSale::query()
            ->where('tenant_id', $tenant->id)
            ->where('customer_id', $customer->id)
            ->whereIn('status', ['completed', 'partially_returned'])
            ->with(['payments', 'returns'])
            ->orderByDesc('created_at')
            ->limit($statementLimit + 1)
            ->get();
        $truncated = $sales->count() > $statementLimit;
        $sales = $sales->take($statementLimit)
            ->sortBy([['created_at', 'asc'], ['id', 'asc']])
            ->values();

        $saleIds = $sales->pluck('id')->all();
        $entries = [];

        foreach ($sales as $sale) {
            $entries[] = [
                'date' => $sale->created_at?->toIso8601String(),
                'type' => 'sale',
                'reference' => $sale->reference,
                'description' => 'Invoice '.$sale->reference.($sale->channel ? ' · '.$sale->channel : ''),
                'debit' => round((float) $sale->total_amount, 2),
                'credit' => 0.0,
                'order' => 0,
            ];
        }

        foreach ($sales as $sale) {
            foreach ($sale->returns->where('status', 'completed') as $return) {
                $entries[] = [
                    'date' => ($return->returned_at ?? $return->created_at)?->toIso8601String(),
                    'type' => 'return',
                    'reference' => $return->reference,
                    'description' => 'Return '.$return->reference.' against '.$sale->reference,
                    'debit' => 0.0,
                    'credit' => round((float) $return->total_amount, 2),
                    'order' => 1,
                ];
                if ($return->refund_method !== 'none') {
                    $entries[] = [
                        'date' => ($return->returned_at ?? $return->created_at)?->toIso8601String(),
                        'type' => 'refund',
                        'reference' => $return->reference,
                        'description' => 'Refund ('.$return->refund_method.') '.$return->reference,
                        'debit' => round((float) $return->total_amount, 2),
                        'credit' => 0.0,
                        'order' => 2,
                    ];
                }
            }
        }

        $payments = PosSalePayment::query()
            ->where('tenant_id', $tenant->id)
            ->where('method', '!=', 'credit')
            ->where(fn ($query) => $query
                ->whereIn('sale_id', $saleIds)
                ->orWhere(fn ($inner) => $inner
                    ->where('customer_id', $customer->id)
                    ->whereNull('sale_id')))
            ->with(['sale', 'user'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit($statementLimit + 1)
            ->get();
        $truncated = $truncated || $payments->count() > $statementLimit;
        $payments = $payments->take($statementLimit)
            ->sortBy([['created_at', 'asc'], ['id', 'asc']])
            ->values();

        foreach ($payments as $payment) {
            $via = $payment->sale !== null ? ' on '.$payment->sale->reference : ' (account payment)';
            $kind = $payment->collection_type === 'credit_collection' ? ' credit collection' : ' payment';
            $entries[] = [
                'date' => $payment->created_at?->toIso8601String(),
                'type' => 'payment',
                'reference' => $payment->reference,
                'description' => ucfirst($payment->method).$kind.$via
                    .($payment->reference ? ' · ref '.$payment->reference : '')
                    .($payment->user ? ' · '.$payment->user->name : ''),
                'debit' => 0.0,
                'credit' => round((float) $payment->amount, 2),
                'order' => 3,
            ];
        }

        usort($entries, function (array $a, array $b): int {
            $byDate = strcmp((string) $a['date'], (string) $b['date']);

            return $byDate !== 0 ? $byDate : $a['order'] <=> $b['order'];
        });

        // Optional date range: entries before `from` fold into an opening
        // balance so the running balance stays accurate, and entries after
        // `to` are excluded entirely.
        $fromDate = $from !== null ? Carbon::parse($from)->startOfDay() : null;
        $toDate = $to !== null ? Carbon::parse($to)->endOfDay() : null;
        $openingBalance = 0.0;
        if ($fromDate !== null || $toDate !== null) {
            $entries = array_values(array_filter($entries, function (array $entry) use ($fromDate, $toDate, &$openingBalance): bool {
                $entryDate = Carbon::parse((string) $entry['date']);
                if ($fromDate !== null && $entryDate->lt($fromDate)) {
                    $openingBalance = round($openingBalance + $entry['debit'] - $entry['credit'], 2);

                    return false;
                }

                return $toDate === null || $entryDate->lte($toDate);
            }));
        }

        $balance = $openingBalance;
        $billed = 0.0;
        $paid = 0.0;
        $returned = 0.0;
        $ledger = [];
        foreach ($entries as $entry) {
            $balance = round($balance + $entry['debit'] - $entry['credit'], 2);
            $billed = round($billed + $entry['debit'] * ($entry['type'] === 'sale' ? 1 : 0), 2);
            if ($entry['type'] === 'payment') {
                $paid = round($paid + $entry['credit'], 2);
            }
            if ($entry['type'] === 'return') {
                $returned = round($returned + $entry['credit'], 2);
            }
            $ledger[] = [
                'date' => $entry['date'],
                'type' => $entry['type'],
                'reference' => $entry['reference'],
                'description' => $entry['description'],
                'debit' => $entry['debit'],
                'credit' => $entry['credit'],
                'balance' => $balance,
            ];
        }

        return [
            'customer' => $this->customerPayload($customer, $this->customerCreditBalance($customer)),
            'currency' => $sales->first()?->currency ?? 'KES',
            'generated_at' => now()->toIso8601String(),
            'entries' => $ledger,
            'period' => [
                'from' => $from,
                'to' => $to,
                'opening_balance' => $openingBalance,
            ],
            'totals' => [
                'billed' => $billed,
                'paid' => $paid,
                'returned' => $returned,
                'closing_balance' => $balance,
            ],
            'truncated' => $truncated,
        ];
    }

    public function voidSale(Tenant $tenant, PosSale $sale, User $user, ?string $reason = null): array
    {
        abort_unless($sale->tenant_id === $tenant->id, 404);

        if ($sale->status !== 'completed') {
            throw ValidationException::withMessages(['sale' => ['Only completed sales can be voided.']]);
        }

        $hasReturns = PosReturnItem::query()
            ->whereHas('return', fn ($query) => $query->where('sale_id', $sale->id)->where('status', 'completed'))
            ->exists();
        if ($hasReturns) {
            throw ValidationException::withMessages(['sale' => ['This sale has returns against it — process a full return instead of voiding.']]);
        }

        return DB::transaction(function () use ($tenant, $sale, $user, $reason): array {
            $sale->loadMissing(['items.variant', 'payments', 'terminal', 'shift']);

            foreach ($sale->items as $item) {
                if ($sale->source !== 'pos' || $item->variant === null) {
                    continue;
                }
                $this->recordMovement(
                    $tenant,
                    $sale->branch_id,
                    $item->variant,
                    (float) $item->quantity,
                    $sale->reference,
                    'sale_void',
                    'brathamatu_pos',
                    $sale->uuid,
                    $user,
                    0,
                    $item->batch_id !== null ? (int) $item->batch_id : null,
                    ['sale_id' => $sale->id, 'voided_by' => $user->id],
                    $sale->activity_id,
                );
            }

            $sale->update(['status' => 'voided']);

            $this->loyalty->reverseSale($tenant, $sale, $user);

            $this->notifyVoidSaleAdmins($tenant, $sale, $user, $reason);

            PosReceipt::create([
                'tenant_id' => $tenant->id,
                'sale_id' => $sale->id,
                'shift_id' => $sale->shift_id,
                'receipt_number' => $this->nextReceiptNumber($tenant),
                'type' => 'void',
                'amount' => (float) $sale->total_amount,
                'currency' => $sale->currency,
                'content' => json_encode([
                    'voided_sale_reference' => $sale->reference,
                    'receipt_number' => $sale->receipt_number,
                    'terminal' => $sale->terminal?->name,
                    'voided_by' => $user->name,
                    'reason' => $reason,
                    'total' => (float) $sale->total_amount,
                    'payment_method' => $sale->payment_method,
                    'payments' => $sale->payments->map(fn ($payment) => [
                        'method' => $payment->method,
                        'amount' => (float) $payment->amount,
                        'reference' => $payment->reference,
                    ])->all(),
                    'items' => $sale->items->map(fn (PosSaleItem $item) => [
                        'product_name' => $item->product_name,
                        'quantity' => (float) $item->quantity,
                        'line_total' => (float) $item->line_total,
                    ])->all(),
                ]),
                'printed' => true,
                'printed_at' => now(),
            ]);

            return $this->salePayload($sale->fresh(['items.variant.product', 'payments', 'receipt', 'terminal', 'activity', 'shift', 'user', 'customer', 'discountRequest']), $this->canViewSaleProfit($user, $tenant));
        });
    }

    /**
     * Paginated returns ledger. Pass sale_id (uuid) to fetch only the
     * returns linked to one sale.
     *
     * @param  array{sale_id?: ?string}  $filters
     * @return array{paginator: LengthAwarePaginator}
     */
    public function listReturns(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $query = PosReturn::where('tenant_id', $tenant->id)
            ->with(['sale', 'user', 'items'])
            ->orderByDesc('created_at');

        if (! empty($filters['sale_id'])) {
            $query->whereHas('sale', fn ($sale) => $sale->where('uuid', $filters['sale_id']));
        }

        $paginator = $query->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosReturn $return) => $this->returnPayload($return))
        );

        return ['paginator' => $paginator];
    }

    public function createReturn(Tenant $tenant, array $data, User $user): array
    {
        $sale = PosSale::where('uuid', $data['sale_id'])->where('tenant_id', $tenant->id)->first();
        if (! $sale) {
            throw ValidationException::withMessages(['sale_id' => ['Sale not found.']]);
        }

        if (! in_array($sale->status, ['completed', 'partially_returned'], true)) {
            throw ValidationException::withMessages(['sale_id' => ['Only completed sales can be returned.']]);
        }

        $this->operatingHours->assertOpen($tenant, 'process a return', $user, $sale->terminal);

        $sale->load('items');
        $alreadyReturned = PosReturnItem::query()
            ->whereHas('return', fn ($query) => $query->where('sale_id', $sale->id)->where('status', 'completed'))
            ->get()
            ->groupBy('sale_item_id')
            ->map(fn ($items) => (float) $items->sum('quantity'));

        $lines = [];
        $total = 0.0;
        $taxTotal = 0.0;

        foreach ($data['items'] as $input) {
            $saleItem = $sale->items->firstWhere('uuid', $input['sale_item_id']);
            if (! $saleItem) {
                throw ValidationException::withMessages(['items' => ['Return line does not belong to this sale.']]);
            }

            $quantity = (float) $input['quantity'];
            $remaining = (float) $saleItem->quantity - (float) ($alreadyReturned[$saleItem->id] ?? 0);
            if ($quantity <= 0 || $quantity > $remaining) {
                throw ValidationException::withMessages(['items' => ["Return quantity for {$saleItem->product_name} exceeds the unreturned quantity."]]);
            }

            $unitPrice = $saleItem->quantity > 0
                ? (float) $saleItem->line_total / (float) $saleItem->quantity
                : (float) $saleItem->unit_price;
            $lineTotal = round($quantity * $unitPrice, 2);
            $tax = $saleItem->quantity > 0 ? round((float) $saleItem->tax_amount * ($quantity / (float) $saleItem->quantity), 2) : 0;
            $total += $lineTotal;
            $taxTotal += $tax;

            $lines[] = [
                'sale_item' => $saleItem,
                'quantity' => $quantity,
                'unit_price' => $unitPrice,
                'line_total' => $lineTotal,
                'tax_amount' => $tax,
            ];
        }

        return DB::transaction(function () use ($tenant, $sale, $data, $user, $lines, $total, $taxTotal): array {
            $reference = 'RET-'.Str::upper(Str::random(8));
            $return = PosReturn::create([
                'tenant_id' => $tenant->id,
                'reference' => $reference,
                'branch_id' => $sale->branch_id,
                'activity_id' => $sale->activity_id,
                'sale_id' => $sale->id,
                'shift_id' => $sale->shift_id,
                'user_id' => $user->id,
                'status' => 'completed',
                'subtotal' => round($total - $taxTotal, 2),
                'tax_amount' => $taxTotal,
                'total_amount' => round($total, 2),
                'currency' => $sale->currency,
                'refund_method' => $data['refund_method'] ?? $sale->payment_method ?? 'cash',
                'reason' => $data['reason'] ?? null,
                'notes' => $data['notes'] ?? null,
                'returned_at' => now(),
            ]);

            foreach ($lines as $line) {
                /** @var PosSaleItem $saleItem */
                $saleItem = $line['sale_item'];
                PosReturnItem::create([
                    'return_id' => $return->id,
                    'activity_id' => $sale->activity_id,
                    'sale_item_id' => $saleItem->id,
                    'variant_id' => $saleItem->variant_id,
                    'batch_id' => $saleItem->batch_id,
                    'product_name' => $saleItem->product_name,
                    'sku' => $saleItem->sku,
                    'quantity' => $line['quantity'],
                    'unit' => $saleItem->unit,
                    'unit_price' => $line['unit_price'],
                    'line_total' => $line['line_total'],
                ]);

                if ($sale->source === 'pos' && $saleItem->variant !== null) {
                    $this->recordMovement(
                        $tenant,
                        $sale->branch_id,
                        $saleItem->variant,
                        $line['quantity'],
                        $reference,
                        'return',
                        'brathamatu_pos',
                        $return->uuid,
                        $user,
                        0,
                        $saleItem->batch_id,
                        ['return_id' => $return->id, 'sale_id' => $sale->id],
                        $sale->activity_id,
                    );
                }
            }

            $fullyReturned = PosReturnItem::query()
                ->whereHas('return', fn ($query) => $query->where('sale_id', $sale->id)->where('status', 'completed'))
                ->get()
                ->groupBy('sale_item_id')
                ->every(fn ($items, $saleItemId) => (float) $items->sum('quantity') >= (float) $sale->items->firstWhere('id', $saleItemId)?->quantity);

            $sale->update(['status' => $fullyReturned ? 'returned' : 'partially_returned']);

            PosReceipt::create([
                'tenant_id' => $tenant->id,
                'sale_id' => $sale->id,
                'shift_id' => $sale->shift_id,
                'receipt_number' => $this->nextReceiptNumber($tenant),
                'type' => 'refund',
                'amount' => $return->total_amount,
                'currency' => $return->currency,
                'content' => json_encode([
                    'return_reference' => $reference,
                    'sale_reference' => $sale->reference,
                    'refund_method' => $return->refund_method,
                    'total' => (float) $return->total_amount,
                ]),
                'printed' => true,
                'printed_at' => now(),
            ]);

            try {
                $this->fraud->afterReturn($return);
            } catch (\Throwable $exception) {
                report($exception);
            }

            return $this->returnPayload($return->fresh(['sale', 'user', 'items']));
        });
    }

    /**
     * Paginated stock transfers with status/search filters and headline
     * stats.
     *
     * @param  array{status?: ?string, search?: ?string}  $filters
     * @return array{paginator: LengthAwarePaginator, stats: array{total: int, in_transit: int, received: int}}
     */
    public function listTransfers(Tenant $tenant, array $filters = [], int $perPage = 50): array
    {
        $query = PosTransfer::where('tenant_id', $tenant->id)
            ->with(['fromBranch', 'toBranch', 'user', 'items'])
            ->orderByDesc('created_at');

        if (! empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        $search = trim((string) ($filters['search'] ?? ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(fn ($inner) => $inner
                ->where('reference', 'like', $like)
                ->orWhereHas('fromBranch', fn ($branch) => $branch->where('name', 'like', $like))
                ->orWhereHas('toBranch', fn ($branch) => $branch->where('name', 'like', $like))
                ->orWhereHas('user', fn ($user) => $user->where('name', 'like', $like)));
        }

        $statsRow = (clone $query)->reorder()->toBase()
            ->selectRaw('COUNT(*) AS total')
            ->selectRaw("COALESCE(SUM(CASE WHEN status = 'in_transit' THEN 1 ELSE 0 END), 0) AS in_transit")
            ->selectRaw("COALESCE(SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END), 0) AS received")
            ->first();

        $paginator = $query->paginate($perPage);
        $paginator->setCollection(
            $paginator->getCollection()->map(fn (PosTransfer $transfer) => $this->transferPayload($transfer))
        );

        return [
            'paginator' => $paginator,
            'stats' => [
                'total' => (int) ($statsRow->total ?? 0),
                'in_transit' => (int) ($statsRow->in_transit ?? 0),
                'received' => (int) ($statsRow->received ?? 0),
            ],
        ];
    }

    public function createTransfer(Tenant $tenant, array $data, User $user): array
    {
        $fromBranchId = $this->resolveBranchId($data['from_branch_id'], $tenant->id);
        $toBranchId = $this->resolveBranchId($data['to_branch_id'], $tenant->id);

        if ($fromBranchId === null || $toBranchId === null) {
            throw ValidationException::withMessages(['branch' => ['Both source and destination branches are required.']]);
        }
        if ($fromBranchId === $toBranchId) {
            throw ValidationException::withMessages(['to_branch_id' => ['Destination branch must differ from the source branch.']]);
        }

        $lines = [];
        foreach ($data['items'] as $item) {
            $variant = ProductVariant::where('uuid', $item['variant_id'])->where('tenant_id', $tenant->id)->first();
            if (! $variant) {
                throw ValidationException::withMessages(['items' => ['One of the selected products is not in this catalogue.']]);
            }
            $quantity = (float) $item['quantity'];
            if ($quantity <= 0) {
                throw ValidationException::withMessages(['items' => ['Transfer quantities must be greater than zero.']]);
            }
            $lines[] = ['variant' => $variant, 'quantity' => $quantity, 'unit' => $item['unit'] ?? 'pcs'];
        }

        $status = $data['status'] ?? 'received';
        $activity = ! empty($data['activity_id'])
            ? $this->activityCatalogue->resolveActivity($tenant, (string) $data['activity_id'], $user)
            : null;

        return DB::transaction(function () use ($tenant, $data, $user, $fromBranchId, $toBranchId, $lines, $status, $activity): array {
            $transfer = PosTransfer::create([
                'tenant_id' => $tenant->id,
                'reference' => 'TRF-'.Str::upper(Str::random(8)),
                'from_branch_id' => $fromBranchId,
                'to_branch_id' => $toBranchId,
                'activity_id' => $activity?->id,
                'from_location_id' => $this->resolveLocationId($tenant, $data['from_location_id'] ?? null),
                'to_location_id' => $this->resolveLocationId($tenant, $data['to_location_id'] ?? null),
                'user_id' => $user->id,
                'status' => $status,
                'notes' => $data['notes'] ?? null,
                'shipped_at' => now(),
                'received_at' => $status === 'received' ? now() : null,
            ]);

            foreach ($lines as $line) {
                PosTransferItem::create([
                    'transfer_id' => $transfer->id,
                    'variant_id' => $line['variant']->id,
                    'product_name' => $line['variant']->product?->name ?? $line['variant']->sku,
                    'sku' => $line['variant']->sku,
                    'quantity' => $line['quantity'],
                    'unit' => $line['unit'],
                ]);
            }

            if ($status === 'received') {
                $this->applyTransferMovements($tenant, $transfer, $user);
            }

            return $this->transferPayload($transfer->fresh(['fromBranch', 'toBranch', 'user', 'items']));
        });
    }

    public function receiveTransfer(Tenant $tenant, PosTransfer $transfer, User $user): array
    {
        if ($transfer->status !== 'in_transit') {
            throw ValidationException::withMessages(['transfer' => ['Only in-transit transfers can be received.']]);
        }

        return DB::transaction(function () use ($tenant, $transfer, $user): array {
            $transfer->update(['status' => 'received', 'received_at' => now()]);
            $this->applyTransferMovements($tenant, $transfer, $user);

            return $this->transferPayload($transfer->fresh(['fromBranch', 'toBranch', 'user', 'items']));
        });
    }

    private function applyTransferMovements(Tenant $tenant, PosTransfer $transfer, User $user): void
    {
        foreach ($transfer->items as $item) {
            $this->recordMovement(
                $tenant,
                $transfer->from_branch_id,
                $item->variant,
                -(float) $item->quantity,
                $transfer->reference,
                'transfer_out',
                'brathamatu_pos',
                $transfer->uuid,
                $user,
                0,
                null,
                ['transfer_id' => $transfer->id, 'direction' => 'out'],
                $transfer->activity_id,
            );

            $this->recordMovement(
                $tenant,
                $transfer->to_branch_id,
                $item->variant,
                (float) $item->quantity,
                $transfer->reference,
                'transfer_in',
                'brathamatu_pos',
                $transfer->uuid,
                $user,
                0,
                null,
                ['transfer_id' => $transfer->id, 'direction' => 'in'],
                $transfer->activity_id,
            );
        }
    }

    private function recordMovement(
        Tenant $tenant,
        ?int $branchId,
        ProductVariant $variant,
        float $quantity,
        string $reference,
        string $type,
        string $source,
        ?string $externalId,
        User $user,
        float $unitCost = 0,
        ?int $batchId = null,
        array $metadata = [],
        ?int $activityId = null,
    ): void {
        if ($variant->product?->tracking_mode === 'service') {
            return;
        }

        $location = StockLocation::query()
            ->where('tenant_id', $tenant->id)
            ->when($branchId, fn ($query, $id) => $query->where(fn ($inner) => $inner
                ->where('branch_id', $id)
                ->orWhereNull('branch_id')))
            ->orderByRaw('branch_id IS NULL')
            ->orderBy('id')
            ->first();

        // Branch-specific stock must stay attributable even when the branch has no location yet.
        if ($location === null && $branchId !== null) {
            $branchName = Branch::whereKey($branchId)->value('name') ?? 'Branch';
            $location = StockLocation::firstOrCreate(
                ['tenant_id' => $tenant->id, 'branch_id' => $branchId, 'name' => $branchName.' stock'],
                ['type' => 'branch', 'status' => 'active'],
            );
        }

        $batchKey = $batchId !== null ? (string) $batchId : '';

        if ($location !== null) {
            InventoryBalance::adjust(
                $tenant->id,
                $location->id,
                $variant->id,
                $batchKey,
                $location->branch_id,
                $batchId,
                $quantity,
                now(),
            );
        }

        $movement = InventoryMovement::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchId,
            'stock_location_id' => $location?->id,
            'activity_id' => $activityId,
            'type' => $type,
            'source' => $source,
            'external_id' => $externalId,
            'reference' => $reference,
            'occurred_at' => now(),
            'recorded_by' => $user->id,
            'status' => 'posted',
            'notes' => "POS {$type} {$reference}",
            'metadata' => $metadata,
            'line_count' => 1,
        ]);

        InventoryMovementLine::create([
            'tenant_id' => $tenant->id,
            'activity_id' => $activityId,
            'movement_id' => $movement->id,
            'variant_id' => $variant->id,
            'batch_id' => $batchId,
            'batch_key' => $batchKey,
            'quantity' => $quantity,
            'unit_cost' => $unitCost,
            'metadata' => $metadata,
        ]);
    }

    private function resolveBranchId(?string $uuid, ?int $tenantId = null): ?int
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        $id = Branch::query()
            ->where('uuid', $uuid)
            ->when($tenantId !== null, fn ($query) => $query->where('tenant_id', $tenantId))
            ->value('id');
        if ($id === null) {
            throw ValidationException::withMessages(['branch_id' => ['Branch not found.']]);
        }

        return (int) $id;
    }

    /**
     * @return array<int, int>
     */
    private function categoryDescendantIds(Tenant $tenant, int $categoryId): array
    {
        $ids = [$categoryId];
        $frontier = [$categoryId];

        while ($frontier !== []) {
            $children = ProductCategory::query()
                ->where('tenant_id', $tenant->id)
                ->whereIn('parent_id', $frontier)
                ->pluck('id')
                ->all();

            $children = array_values(array_diff($children, $ids));
            $ids = array_merge($ids, $children);
            $frontier = $children;
        }

        return $ids;
    }

    /**
     * Per-request cache of resolved location prices, keyed by
     * tenant:variant:terminal:branch so a sale with repeated variants only
     * queries the overrides table once per variant.
     *
     * @var array<string, float|null>
     */
    private array $locationPriceCache = [];

    /**
     * The admin-configured selling price for a variant at a specific terminal
     * or branch. Terminal overrides win over branch overrides; either beats
     * the catalogue price but not an explicit activity price.
     */
    private function locationPriceOverride(Tenant $tenant, int $variantId, ?int $terminalId, ?int $branchId): ?float
    {
        $key = implode(':', [$tenant->id, $variantId, $terminalId ?? 0, $branchId ?? 0]);
        if (array_key_exists($key, $this->locationPriceCache)) {
            return $this->locationPriceCache[$key];
        }

        $price = null;
        if ($terminalId !== null || $branchId !== null) {
            $overrides = ProductPriceOverride::query()
                ->where('tenant_id', $tenant->id)
                ->where('product_variant_id', $variantId)
                ->get(['target_type', 'terminal_id', 'branch_id', 'price']);

            $match = $terminalId !== null
                ? $overrides->first(fn (ProductPriceOverride $override): bool => $override->target_type === ProductPriceOverride::TARGET_TERMINAL && $override->terminal_id === $terminalId)
                : null;
            $match ??= $branchId !== null
                ? $overrides->first(fn (ProductPriceOverride $override): bool => $override->target_type === ProductPriceOverride::TARGET_BRANCH && $override->branch_id === $branchId)
                : null;

            $price = $match !== null ? (float) $match->price : null;
        }

        return $this->locationPriceCache[$key] = $price;
    }

    private function configuredSellingPrice(ProductVariant $variant, ?TenantActivity $activity = null, ?float $locationPrice = null): ?float
    {
        if ($activity !== null) {
            $override = $this->activityCatalogue->sellingPriceOverride($variant, $activity);
            if ($override !== null) {
                return $override;
            }
        }

        if ($locationPrice !== null && $locationPrice > 0) {
            return round($locationPrice, 2);
        }

        foreach (['retail_price', 'selling_price', 'unit_price', 'price'] as $key) {
            $raw = $variant->attributes[$key] ?? null;
            if (is_numeric($raw) && is_finite((float) $raw) && (float) $raw > 0) {
                return round((float) $raw, 2);
            }
        }

        return null;
    }

    /**
     * The optional second selling price configured on a variant. Unlike the
     * primary price it is not activity-scoped — it is a single alternate tier
     * the cashier can choose per line.
     */
    private function configuredSecondPrice(ProductVariant $variant): ?float
    {
        foreach (['second_price', 'second_selling_price'] as $key) {
            $raw = $variant->attributes[$key] ?? null;
            if (is_numeric($raw) && is_finite((float) $raw) && (float) $raw > 0) {
                return round((float) $raw, 2);
            }
        }

        return null;
    }

    private function saleBarcode(ProductVariant $variant, ?string $requestedBarcode): ?string
    {
        if ($requestedBarcode !== null && $requestedBarcode !== '') {
            $barcode = $variant->barcodes->firstWhere('barcode', $requestedBarcode);
            if (! $barcode) {
                throw ValidationException::withMessages([
                    'items' => ['The selected barcode does not belong to this catalogue variant.'],
                ]);
            }

            return $barcode->barcode;
        }

        return $variant->barcodes->firstWhere('is_primary', true)?->barcode
            ?? $variant->barcodes->first()?->barcode;
    }

    private function resolveBatchId(?string $uuid): ?int
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        return InventoryBatch::where('uuid', $uuid)->value('id');
    }

    private function resolveCustomer(?string $uuid): ?PosCustomer
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        return PosCustomer::where('uuid', $uuid)->first();
    }

    private function resolveCustomerId(?string $uuid): ?int
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        return PosCustomer::where('uuid', $uuid)->value('id');
    }

    private function resolveLocationId(Tenant $tenant, ?string $uuid): ?int
    {
        if ($uuid === null || $uuid === '') {
            return null;
        }

        $id = StockLocation::where('tenant_id', $tenant->id)->where('uuid', $uuid)->value('id');
        if ($id === null) {
            throw ValidationException::withMessages(['stock_location_id' => ['Stock location not found.']]);
        }

        return (int) $id;
    }

    private function customerPayload(PosCustomer $customer, ?float $creditBalance = null): array
    {
        return [
            'id' => $customer->uuid,
            'customer_number' => $customer->customer_number,
            'name' => $customer->name,
            'phone' => $customer->phone,
            'email' => $customer->email,
            'address' => $customer->address,
            'loyalty_id' => $customer->loyalty_id,
            'reward_member' => (bool) $customer->reward_member,
            'points_balance' => (int) ($customer->points_balance ?? 0),
            'credit_limit' => $customer->credit_limit !== null ? (float) $customer->credit_limit : null,
            'credit_balance' => $creditBalance,
            'active' => (bool) $customer->active,
            'portal_access' => $customer->portal_user_id !== null,
            'notes' => $customer->notes,
            'created_at' => $customer->created_at?->toIso8601String(),
        ];
    }

    private function returnPayload(PosReturn $return): array
    {
        return [
            'id' => $return->uuid,
            'reference' => $return->reference,
            'sale_id' => $return->sale?->uuid,
            'sale_reference' => $return->sale?->reference,
            'user' => $return->user?->name,
            'status' => $return->status,
            'refund_method' => $return->refund_method,
            'subtotal' => (float) $return->subtotal,
            'tax_amount' => (float) $return->tax_amount,
            'total_amount' => (float) $return->total_amount,
            'currency' => $return->currency,
            'reason' => $return->reason,
            'returned_at' => $return->returned_at?->toIso8601String(),
            'items' => $return->items->map(fn (PosReturnItem $item) => [
                'product_name' => $item->product_name,
                'sku' => $item->sku,
                'quantity' => (float) $item->quantity,
                'unit' => $item->unit,
                'unit_price' => (float) $item->unit_price,
                'line_total' => (float) $item->line_total,
            ])->all(),
        ];
    }

    private function transferPayload(PosTransfer $transfer): array
    {
        return [
            'id' => $transfer->uuid,
            'reference' => $transfer->reference,
            'from_branch' => $transfer->fromBranch?->name,
            'to_branch' => $transfer->toBranch?->name,
            'user' => $transfer->user?->name,
            'status' => $transfer->status,
            'notes' => $transfer->notes,
            'shipped_at' => $transfer->shipped_at?->toIso8601String(),
            'received_at' => $transfer->received_at?->toIso8601String(),
            'created_at' => $transfer->created_at?->toIso8601String(),
            'items' => $transfer->items->map(fn (PosTransferItem $item) => [
                'product_name' => $item->product_name,
                'sku' => $item->sku,
                'quantity' => (float) $item->quantity,
                'unit' => $item->unit,
            ])->all(),
        ];
    }

    private function supplierPayload(PosSupplier $supplier): array
    {
        return [
            'id' => $supplier->uuid,
            'name' => $supplier->name,
            'contact_person' => $supplier->contact_person,
            'phone' => $supplier->phone,
            'email' => $supplier->email,
            'address' => $supplier->address,
            'tax_pin' => $supplier->tax_pin,
            'active' => (bool) $supplier->active,
            'portal_access' => $supplier->portal_user_id !== null,
            'created_at' => $supplier->created_at?->toIso8601String(),
        ];
    }

    private function terminalPayload(PosTerminal $terminal): array
    {
        $activeShift = $terminal->currentShift();
        $activities = TenantActivity::query()
            ->where('tenant_id', $terminal->tenant_id)
            ->where('status', 'active')
            ->orderByDesc('is_primary')
            ->orderBy('name')
            ->get();
        $assignedIds = $this->activityContext->assignedActivityIds($terminal->tenant, $terminal);

        return [
            'id' => $terminal->uuid,
            'name' => $terminal->name,
            'branch_id' => $terminal->branch?->uuid,
            'device_id' => $terminal->device_id,
            'activity_context_required' => $activities->count() > 0 && $assignedIds->count() !== 1,
            'activities' => $activities->map(fn (TenantActivity $activity): array => [
                'id' => $activity->uuid,
                'name' => $activity->name,
                'is_primary' => (bool) $activity->is_primary,
                'assigned' => $assignedIds->contains($activity->id),
            ])->values()->all(),
            'profile_key' => $terminal->profile_key ?? 'general',
            'profile_settings' => $terminal->profile_settings ?? null,
            'cart_mode' => $terminal->cart_mode ?? 'retail',
            'status' => $terminal->status,
            'operating_hours' => $this->operatingHours->status($terminal->tenant),
            'mpesa_stk' => $this->mpesaStkStatus($terminal->tenant),
            'current_shift' => $activeShift ? [
                'id' => $activeShift->uuid,
                'status' => $activeShift->status,
                'opened_at' => $activeShift->opened_at?->toIso8601String(),
            ] : null,
            'created_at' => $terminal->created_at?->toIso8601String(),
        ];
    }

    /**
     * @return array{configured: bool, environment: string, transaction_type: string}
     */
    private function mpesaStkStatus(?Tenant $tenant): array
    {
        $settings = $tenant?->paymentSettings;
        $credentials = $settings?->credentials ?? [];
        $configured = $settings !== null
            && filled($settings->shortcode)
            && filled($credentials['consumer_key'] ?? null)
            && filled($credentials['consumer_secret'] ?? null)
            && filled($credentials['passkey'] ?? null);

        return [
            'configured' => $configured,
            'environment' => $settings?->environment ?? 'sandbox',
            'transaction_type' => $settings?->transaction_type ?? 'CustomerPayBillOnline',
            'shortcode' => $settings?->shortcode,
            'account_reference' => $settings?->account_reference,
        ];
    }

    private function shiftPayload(PosShift $shift): array
    {
        return [
            'id' => $shift->uuid,
            'terminal_id' => $shift->terminal?->uuid,
            'terminal_name' => $shift->terminal?->name,
            'opened_by' => $shift->openedBy?->name,
            'opened_by_id' => $shift->openedBy?->uuid,
            'closed_by' => $shift->closedBy?->name,
            'opening_float' => (float) $shift->opening_float,
            'expected_cash' => $shift->status === 'open'
                ? (float) $shift->opening_float + $shift->totalCashSales() - $shift->totalCashRefunds()
                : (float) $shift->expected_cash,
            'actual_cash' => $shift->actual_cash !== null ? (float) $shift->actual_cash : null,
            'cash_variance' => $shift->cash_variance !== null ? (float) $shift->cash_variance : null,
            'status' => $shift->status,
            'opened_at' => $shift->opened_at?->toIso8601String(),
            'closed_at' => $shift->closed_at?->toIso8601String(),
            'reconciled_at' => $shift->reconciled_at?->toIso8601String(),
            'total_sales' => $shift->totalSales(),
            'total_cash_sales' => $shift->totalCashSales(),
            'created_at' => $shift->created_at?->toIso8601String(),
        ];
    }

    /**
     * Cost price, cost of goods and profit/loss are management data — cashiers
     * (pos.sales.create only) must never receive them in sale payloads.
     */
    private function canViewSaleProfit(User $user, Tenant $tenant): bool
    {
        return $user->hasPermission('pos.manage', $tenant->id)
            || $user->hasPermission('report.view', $tenant->id);
    }

    private function salePayload(PosSale $sale, bool $includeCostProfit = true): array
    {
        $balanceInfo = $this->saleBalanceInfo($sale);
        $dueInfo = $this->saleDueInfo($sale, $balanceInfo['balance']);

        $costTotal = 0.0;
        $costedItems = 0;
        if ($includeCostProfit) {
            foreach ($sale->items as $item) {
                $unitCost = $item->cost_price !== null
                    ? (float) $item->cost_price
                    : ($item->variant?->product?->cost_price !== null ? (float) $item->variant->product->cost_price : null);
                if ($unitCost !== null) {
                    $costTotal += $unitCost * (float) $item->quantity;
                    $costedItems++;
                }
            }
        }
        $costTotal = round($costTotal, 2);
        $profitAmount = $includeCostProfit ? round((float) $sale->total_amount - $costTotal, 2) : 0.0;

        return [
            'id' => $sale->uuid,
            'reference' => $sale->reference,
            'receipt_number' => $sale->receipt_number,
            'source' => $sale->source ?? 'pos',
            'channel' => $sale->channel,
            'external_reference' => $sale->external_reference,
            'terminal_id' => $sale->terminal?->uuid,
            'terminal_name' => $sale->terminal?->name,
            'branch_name' => $sale->branch?->name,
            'activity_id' => $sale->activity?->uuid,
            'activity_name' => $sale->activity?->name,
            'activity_resolution' => $sale->activity_resolution,
            'shift_id' => $sale->shift?->uuid,
            'user' => $sale->user?->name,
            'customer' => $sale->customer?->name,
            'customer_id' => $sale->customer?->uuid,
            'status' => $sale->status,
            'subtotal' => (float) $sale->subtotal,
            'tax_amount' => (float) $sale->tax_amount,
            'discount_amount' => (float) $sale->discount_amount,
            'loyalty_discount_amount' => (float) ($sale->loyalty_discount_amount ?? 0),
            'loyalty_points_redeemed' => (int) ($sale->loyalty_points_redeemed ?? 0),
            'loyalty_points_earned' => (int) ($sale->loyalty_points_earned ?? 0),
            'total_amount' => (float) $sale->total_amount,
            'cost_total' => $costTotal,
            'profit_amount' => $profitAmount,
            'has_cost' => $includeCostProfit && $costedItems > 0,
            'cost_complete' => $includeCostProfit && $costedItems > 0 && $costedItems === $sale->items->count(),
            'amount_paid' => $balanceInfo['paid'],
            'balance_due' => $balanceInfo['balance'],
            'payment_status' => $balanceInfo['payment_status'],
            'due_date' => $dueInfo['due_date'],
            'is_overdue' => $dueInfo['is_overdue'],
            'overdue_days' => $dueInfo['overdue_days'],
            'currency' => $sale->currency,
            'payment_method' => $sale->payment_method,
            'cash_tendered' => $sale->cash_tendered !== null ? (float) $sale->cash_tendered : null,
            'cash_change' => $sale->cash_change !== null ? (float) $sale->cash_change : null,
            'notes' => $sale->notes,
            'profile_context' => $sale->profile_context ?? null,
            'discount_request_id' => $sale->discountRequest?->uuid,
            'discount_reason' => $sale->discount_reason,
            'used_second_price' => $sale->items->contains(
                fn (PosSaleItem $item): bool => ($item->price_type ?? 'standard') === 'second',
            ),
            'used_custom_price' => $sale->items->contains(
                fn (PosSaleItem $item): bool => (bool) ($item->price_overridden ?? false),
            ),
            'created_at' => $sale->created_at?->toIso8601String(),
            'items' => $sale->items->map(fn (PosSaleItem $item) => [
                'id' => $item->uuid,
                'product_name' => $item->product_name,
                'sku' => $item->sku,
                'barcode' => $item->barcode,
                'image_url' => $item->variant?->product?->publicImageUrl(),
                'quantity' => (float) $item->quantity,
                'unit' => $item->unit,
                'unit_price' => (float) $item->unit_price,
                'cost_price' => $includeCostProfit
                    ? ($item->cost_price !== null
                        ? (float) $item->cost_price
                        : ($item->variant?->product?->cost_price !== null ? (float) $item->variant->product->cost_price : null))
                    : null,
                'price_overridden' => (bool) ($item->price_overridden ?? false),
                'price_type' => $item->price_type ?? 'standard',
                'line_total' => (float) $item->line_total,
                'tax_amount' => (float) $item->tax_amount,
                'discount_amount' => (float) $item->discount_amount,
                'options' => $item->options ?? [],
            ])->all(),
            'payments' => $sale->payments->map(fn (PosSalePayment $payment) => [
                'id' => $payment->uuid,
                'method' => $payment->method,
                'mpesa_channel' => $payment->mpesa_channel,
                'collection_type' => $payment->collection_type,
                'amount' => (float) $payment->amount,
                'reference' => $payment->reference,
                'status' => $payment->status ?? 'recorded',
                'provider_reference' => $payment->provider_reference ?? null,
                'phone' => $payment->phone ?? null,
            ])->all(),
            'receipt' => $sale->receipt ? [
                'receipt_number' => $sale->receipt->receipt_number,
                'type' => $sale->receipt->type,
                'amount' => (float) $sale->receipt->amount,
                'printed' => (bool) $sale->receipt->printed,
            ] : null,
        ];
    }

    /**
     * Effective payment due date for a sale carrying a balance: the explicit
     * credit due date when set, otherwise 30 days after the sale. A sale is
     * overdue once that date has passed while a balance remains.
     *
     * @return array{due_date: ?string, is_overdue: bool, overdue_days: int}
     */
    private function saleDueInfo(PosSale $sale, float $balance): array
    {
        $dueDate = $sale->credit_due_date !== null
            ? Carbon::parse($sale->credit_due_date)->startOfDay()
            : $sale->created_at?->copy()->addDays(30)->startOfDay();

        if ($dueDate === null) {
            return ['due_date' => null, 'is_overdue' => false, 'overdue_days' => 0];
        }

        $isOverdue = $balance > 0.004
            && in_array($sale->status, ['completed', 'partially_returned'], true)
            && $dueDate->isPast();

        return [
            'due_date' => $dueDate->toDateString(),
            'is_overdue' => $isOverdue,
            'overdue_days' => $isOverdue ? (int) $dueDate->diffInDays(now()->startOfDay()) : 0,
        ];
    }

    private function purchasePayload(PosPurchase $purchase): array
    {
        return [
            'id' => $purchase->uuid,
            'reference' => $purchase->reference,
            'supplier' => $purchase->supplier?->name,
            'supplier_id' => $purchase->supplier?->uuid,
            'supplier_phone' => $purchase->supplier?->phone,
            'user' => $purchase->user?->name,
            'branch' => $purchase->branch?->name,
            'branch_id' => $purchase->branch?->uuid,
            'activity' => $purchase->activity?->name,
            'activity_id' => $purchase->activity?->uuid,
            'status' => $purchase->status,
            'source' => $purchase->source ?? 'pos',
            'subtotal' => (float) $purchase->subtotal,
            'tax_amount' => (float) $purchase->tax_amount,
            'total_amount' => (float) $purchase->total_amount,
            'currency' => $purchase->currency,
            'notes' => $purchase->notes,
            'created_at' => $purchase->created_at?->toIso8601String(),
            'items' => $purchase->items->map(fn (PosPurchaseItem $item) => [
                'variant_id' => $item->variant?->uuid,
                'batch_id' => $item->batch_id !== null ? (string) $item->batch_id : null,
                'product_name' => $item->product_name,
                'sku' => $item->sku,
                'quantity' => (float) $item->quantity,
                'unit' => $item->unit,
                'unit_cost' => (float) $item->unit_cost,
                'line_total' => (float) $item->line_total,
            ])->all(),
        ];
    }
}
