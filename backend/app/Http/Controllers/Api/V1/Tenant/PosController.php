<?php

namespace App\Http\Controllers\Api\V1\Tenant;

use App\Http\Controllers\Api\V1\Tenant\Concerns\ChecksTenantAccess;
use App\Http\Controllers\Controller;
use App\Models\PosCashDifference;
use App\Models\PosCustomer;
use App\Models\PosPurchase;
use App\Models\PosSale;
use App\Models\PosShift;
use App\Models\PosSupplier;
use App\Models\PosTerminal;
use App\Models\PosTransfer;
use App\Models\Tenant;
use App\Services\Pos\LoyaltyService;
use App\Services\Pos\PosService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class PosController extends Controller
{
    use ChecksTenantAccess;

    public function terminals(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'pos.sales.create', 'pos.shift.open', 'pos.shift.close']);

        return ApiResponse::success($pos->listTerminals($tenant, $request->user()));
    }

    public function storeTerminal(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:200'],
            'branch_id' => ['nullable', 'string', 'max:64'],
            'device_id' => ['nullable', 'string', 'max:100'],
            'profile_key' => ['sometimes', 'string', 'max:60', 'in:general,retail,restaurant,wholesale,salon,hardware,pharmacy,hotel,fuel'],
            'profile_settings' => ['sometimes', 'nullable', 'array'],
            'industry_category_slug' => ['sometimes', 'string', 'max:120'],
            'cart_mode' => ['sometimes', 'string', 'max:30', 'in:retail,table,order,sales_invoice,appointment'],
            'status' => ['sometimes', 'string', 'in:active,inactive,maintenance'],
        ]);

        return ApiResponse::success($pos->createTerminal($tenant, $data, $request->user()), 201);
    }

    public function updateTerminal(Request $request, Tenant $tenant, PosTerminal $terminal, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($terminal->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:200'],
            'branch_id' => ['nullable', 'string', 'max:64'],
            'device_id' => ['nullable', 'string', 'max:100'],
            'profile_key' => ['sometimes', 'string', 'max:60', 'in:general,retail,restaurant,wholesale,salon,hardware,pharmacy,hotel,fuel'],
            'profile_settings' => ['sometimes', 'nullable', 'array'],
            'industry_category_slug' => ['sometimes', 'string', 'max:120'],
            'cart_mode' => ['sometimes', 'string', 'max:30', 'in:retail,table,order,sales_invoice,appointment'],
            'status' => ['sometimes', 'string', 'in:active,inactive,maintenance'],
        ]);

        return ApiResponse::success($pos->updateTerminal($terminal, $data));
    }

    public function shifts(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.shift.open', 'pos.shift.close', 'pos.manage']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listShifts($tenant, $request->only(['status']), $perPage);
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
        ]);
    }

    public function categories(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);

        return ApiResponse::success($pos->listCategories($tenant));
    }

    public function activities(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);
        $data = $request->validate([
            'terminal_id' => ['required', 'string', 'max:64'],
        ]);

        return ApiResponse::success(
            $pos->listActivities($tenant, $data['terminal_id'], $request->user()),
        );
    }

    public function products(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);
        $filters = $request->validate([
            'terminal_id' => ['nullable', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'search' => ['nullable', 'string', 'max:120'],
            'brand' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'letter' => ['nullable', 'string', 'size:1'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);
        $result = $pos->searchProducts($tenant, $filters, $request->user());

        return ApiResponse::success($result);
    }

    public function openShift(Request $request, Tenant $tenant, PosTerminal $terminal, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.shift.open']);
        abort_unless($terminal->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'opening_float' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        return ApiResponse::success(
            $pos->openShift($terminal, $data, $request->user(), $request->header('Idempotency-Key')),
            201,
        );
    }

    public function closeShift(Request $request, Tenant $tenant, PosShift $shift, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.shift.close']);
        abort_unless($shift->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'actual_cash' => ['required', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'variance_reason' => ['nullable', 'string', 'max:500'],
            'variance_explanation' => ['nullable', 'string', 'max:2000'],
        ]);

        return ApiResponse::success($pos->closeShift($shift, $data, $request->user()));
    }

    public function reconcileShift(Request $request, Tenant $tenant, PosShift $shift, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.shift.close']);
        abort_unless($shift->tenant_id === $tenant->id, 404);

        return ApiResponse::success($pos->reconcileShift($shift, $request->user()));
    }

    public function shiftReconciliation(Request $request, Tenant $tenant, string $shiftId, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.shift.close', 'pos.manage']);

        return ApiResponse::success($pos->cashReconciliation($tenant, $shiftId));
    }

    public function sales(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $user = $request->user();
        $includeCostProfit = $user->hasPermission('pos.manage', $tenant->id)
            || $user->hasPermission('report.view', $tenant->id);
        $filters = $request->only(['status', 'terminal_id', 'activity_id', 'from', 'to', 'source', 'channel', 'customer_id', 'payment_status', 'payment_method', 'cashier', 'cashier_id', 'search', 'discount']);
        if (! $includeCostProfit) {
            // Cashier-level users only ever see their own sales history.
            $filters['cashier'] = null;
            $filters['cashier_id'] = $user->uuid;
        }
        $result = $pos->listSales(
            $tenant,
            $filters,
            $perPage,
            $includeCostProfit,
        );
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $result['stats'],
        ]);
    }

    public function saleCashiers(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);

        return ApiResponse::success($pos->listSaleCashiers($tenant));
    }

    public function storeSale(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);
        $data = $request->validate([
            'terminal_id' => ['required', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'customer_id' => ['nullable', 'string', 'max:64'],
            'payment_method' => ['sometimes', 'string', 'in:cash,mpesa,card,mixed'],
            'cash_tendered' => ['nullable', 'numeric', 'min:0'],
            'mpesa_phone' => ['nullable', 'string', 'max:30'],
            'mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
            'mpesa_reference' => ['nullable', 'string', 'max:100'],
            'payments' => ['required_if:payment_method,mixed', 'array', 'min:2'],
            'payments.*.method' => ['required_with:payments', 'string', 'in:cash,mpesa,card'],
            'payments.*.amount' => ['required_with:payments', 'numeric', 'gt:0'],
            'payments.*.reference' => ['nullable', 'string', 'max:100'],
            'payments.*.mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
            'currency' => ['sometimes', 'string', 'size:3'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'profile_context' => ['sometimes', 'nullable', 'array'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.batch_id' => ['nullable', 'string', 'max:64'],
            'items.*.barcode' => ['nullable', 'string', 'max:100'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.options' => ['sometimes', 'array', 'max:30'],
            'items.*.options.*' => ['required', 'string', 'max:80', 'distinct'],
            'items.*.product_name' => ['prohibited'],
            'items.*.sku' => ['prohibited'],
            'items.*.unit' => ['prohibited'],
            'items.*.unit_price' => ['nullable', 'numeric', 'gt:0', 'max:10000000'],
            'items.*.tax_amount' => ['nullable', 'numeric', 'min:0'],
            'items.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'items.*.price_type' => ['nullable', Rule::in(['standard', 'second'])],
            'sale_discount_amount' => ['nullable', 'numeric', 'min:0'],
            'discount_request_id' => ['nullable', 'string', 'max:64'],
            'loyalty_redeem_points' => ['nullable', 'integer', 'min:0'],
        ]);

        return ApiResponse::success(
            $pos->createSale($tenant, $data, $request->user(), $request->header('Idempotency-Key')),
            201,
        );
    }

    public function storeExternalSale(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);
        $data = $request->validate([
            'sold_at' => ['nullable', 'date'],
            'channel' => ['nullable', 'string', 'max:60'],
            'credit_due_date' => ['nullable', 'date', 'after:today'],
            'branch_id' => ['nullable', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'customer_id' => ['nullable', 'string', 'max:64'],
            'external_reference' => ['nullable', 'string', 'max:120'],
            'payment_method' => ['required', 'string', 'in:cash,mpesa,card,mixed,credit'],
            'cash_tendered' => ['nullable', 'numeric', 'min:0'],
            'mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
            'mpesa_reference' => ['nullable', 'string', 'max:100'],
            'payments' => ['required_if:payment_method,mixed', 'array', 'min:2'],
            'payments.*.method' => ['required_with:payments', 'string', 'in:cash,mpesa,card,credit'],
            'payments.*.amount' => ['required_with:payments', 'numeric', 'gt:0'],
            'payments.*.reference' => ['nullable', 'string', 'max:100'],
            'payments.*.mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
            'tax_amount' => ['nullable', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.unit_price' => ['nullable', 'numeric', 'gt:0'],
            'items.*.discount_amount' => ['nullable', 'numeric', 'min:0'],
            'items.*.price_type' => ['nullable', Rule::in(['standard', 'second'])],
        ]);

        return ApiResponse::success(
            $pos->recordExternalSale($tenant, $data, $request->user()),
            201,
        );
    }

    public function recordSalePayment(Request $request, Tenant $tenant, PosSale $sale, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);
        $data = $request->validate([
            'method' => ['required', 'string', 'in:cash,mpesa,card'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'reference' => ['nullable', 'string', 'max:100'],
            'phone' => ['nullable', 'string', 'max:30'],
            'mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
        ]);

        return ApiResponse::success($pos->recordSalePayment($tenant, $sale, $data, $request->user()));
    }

    public function showSale(Request $request, Tenant $tenant, PosSale $sale, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create']);

        $user = $request->user();
        $includeCostProfit = $user->hasPermission('pos.manage', $tenant->id)
            || $user->hasPermission('report.view', $tenant->id);

        return ApiResponse::success($pos->getSale($tenant, $sale, $includeCostProfit));
    }

    public function voidSale(Request $request, Tenant $tenant, PosSale $sale, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:500'],
        ]);

        return ApiResponse::success($pos->voidSale($tenant, $sale, $request->user(), $data['reason'] ?? null));
    }

    public function suppliers(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $paginator = $pos->listSuppliers(
            $tenant,
            $request->only(['search', 'filter', 'status']),
            $perPage,
        );

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $pos->supplierStats($tenant),
        ]);
    }

    public function posSummary(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage', 'pos.reports.view']);

        return ApiResponse::success($pos->posSummary($tenant, $request->user()->activeBranchId($tenant->id)));
    }

    public function dailySummary(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'pos.reports.view']);
        $date = $request->query('date');

        return ApiResponse::success($pos->dailySummary($tenant, $date));
    }

    public function cashDifferences(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'pos.reports.view', 'pos.shift.close']);
        $filters = $request->only(['user_id', 'type', 'status', 'date_from', 'date_to']);

        // Cashiers only ever see their own differences; managers and
        // reporters see the whole tenant.
        $canViewAll = $request->user()->hasPermission('pos.manage', $tenant->id)
            || $request->user()->hasPermission('pos.reports.view', $tenant->id);
        if (! $canViewAll) {
            $filters['user_id'] = $request->user()->id;
        }

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listCashDifferences($tenant, $filters, $perPage);
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $result['stats'],
        ]);
    }

    public function redeemCashDifference(Request $request, Tenant $tenant, PosCashDifference $cashDifference, PosService $pos): JsonResponse
    {
        // Only management settles differences — a cashier must never close
        // out their own shortage/overage.
        $this->assertCan($request, $tenant, 'pos.manage');
        $data = $request->validate([
            'resolution_method' => ['required', 'string', Rule::in(['repaid', 'lost_and_found', 'manager_write_off', 'other'])],
            'resolution_note' => ['required', 'string', 'max:1000'],
        ]);

        return ApiResponse::success($pos->redeemCashDifference($tenant, $cashDifference, $request->user(), $data));
    }

    public function approveCashDifference(Request $request, Tenant $tenant, PosCashDifference $cashDifference, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);

        return ApiResponse::success($pos->approveCashDifference($tenant, $cashDifference, $request->user()));
    }

    public function rejectCashDifference(Request $request, Tenant $tenant, PosCashDifference $cashDifference, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'reason' => ['required', 'string', 'max:500'],
        ]);

        return ApiResponse::success($pos->rejectCashDifference($tenant, $cashDifference, $request->user(), $data['reason']));
    }

    public function cashierPerformance(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'pos.reports.view']);
        $dateFrom = $request->query('date_from');
        $dateTo = $request->query('date_to');

        return ApiResponse::success($pos->cashierPerformance($tenant, $dateFrom, $dateTo));
    }

    public function supplierProfile(Request $request, Tenant $tenant, PosSupplier $supplier, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);

        return ApiResponse::success($pos->supplierProfile($tenant, $supplier));
    }

    public function updateSupplier(Request $request, Tenant $tenant, PosSupplier $supplier, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'name' => ['nullable', 'string', 'max:200'],
            'contact_person' => ['nullable', 'string', 'max:200'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'email'],
            'address' => ['nullable', 'string', 'max:500'],
            'tax_pin' => ['nullable', 'string', 'max:50'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'active' => ['nullable', 'boolean'],
        ]);

        return ApiResponse::success($pos->updateSupplier($tenant, $supplier, $data));
    }

    public function storeSupplier(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:200'],
            'contact_person' => ['nullable', 'string', 'max:200'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'email'],
            'address' => ['nullable', 'string', 'max:500'],
            'tax_pin' => ['nullable', 'string', 'max:50'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        return ApiResponse::success($pos->createSupplier($tenant, $data), 201);
    }

    public function purchases(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listPurchases($tenant, $request->only(['status', 'search']), $perPage);
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $result['stats'],
        ]);
    }

    public function storePurchase(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'supplier_id' => ['nullable', 'string', 'max:64'],
            'branch_id' => ['nullable', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'status' => ['sometimes', 'string', 'in:ordered,received,cancelled'],
            'subtotal' => ['nullable', 'numeric', 'min:0'],
            'tax_amount' => ['nullable', 'numeric', 'min:0'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.batch_id' => ['nullable', 'string', 'max:64'],
            'items.*.product_name' => ['required', 'string', 'max:200'],
            'items.*.sku' => ['nullable', 'string', 'max:100'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.unit' => ['sometimes', 'string', 'max:20'],
            'items.*.unit_cost' => ['required', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success($pos->createPurchase($tenant, $data, $request->user()), 201);
    }

    public function receivePurchase(Request $request, Tenant $tenant, PosPurchase $purchase, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($purchase->tenant_id === $tenant->id, 404);

        return ApiResponse::success($pos->receivePurchase($tenant, $purchase, $request->user()));
    }

    public function updatePurchase(Request $request, Tenant $tenant, PosPurchase $purchase, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($purchase->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'supplier_id' => ['nullable', 'string', 'max:64'],
            'branch_id' => ['nullable', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'status' => ['sometimes', 'string', 'in:ordered,cancelled'],
            'subtotal' => ['nullable', 'numeric', 'min:0'],
            'tax_amount' => ['nullable', 'numeric', 'min:0'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'currency' => ['sometimes', 'string', 'size:3'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.batch_id' => ['nullable', 'string', 'max:64'],
            'items.*.product_name' => ['required', 'string', 'max:200'],
            'items.*.sku' => ['nullable', 'string', 'max:100'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.unit' => ['sometimes', 'string', 'max:20'],
            'items.*.unit_cost' => ['required', 'numeric', 'min:0'],
        ]);

        return ApiResponse::success($pos->updatePurchase($tenant, $purchase, $data, $request->user()));
    }

    public function destroyPurchase(Request $request, Tenant $tenant, PosPurchase $purchase, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($purchase->tenant_id === $tenant->id, 404);

        $pos->destroyPurchase($tenant, $purchase);

        return ApiResponse::success(['deleted' => true]);
    }

    public function customers(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listCustomers(
            $tenant,
            $request->only(['search', 'filter', 'sort', 'over_limit', 'page']),
            $perPage,
        );
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $result['stats'],
        ]);
    }

    public function storeCustomer(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:200'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'email', 'max:200'],
            'address' => ['nullable', 'string', 'max:500'],
            'loyalty_id' => ['nullable', 'string', 'max:100'],
            'reward_member' => ['nullable', 'boolean'],
            'credit_limit' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        return ApiResponse::success($pos->createCustomer($tenant, $data), 201);
    }

    public function updateCustomer(Request $request, Tenant $tenant, PosCustomer $customer, PosService $pos): JsonResponse
    {
        // Customer records (contact details, credit limit, active status) are
        // tenant-admin data — POS managers and cashiers cannot edit them.
        $this->assertAnyCan($request, $tenant, ['tenant.users.manage']);
        abort_unless($customer->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:200'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'email', 'max:200'],
            'address' => ['nullable', 'string', 'max:500'],
            'loyalty_id' => ['nullable', 'string', 'max:100'],
            'reward_member' => ['sometimes', 'boolean'],
            'credit_limit' => ['nullable', 'numeric', 'min:0'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'active' => ['sometimes', 'boolean'],
        ]);

        return ApiResponse::success($pos->updateCustomer($customer, $data));
    }

    public function showCustomer(Request $request, Tenant $tenant, PosCustomer $customer, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);
        abort_unless($customer->tenant_id === $tenant->id, 404);

        $user = $request->user();
        $includeCostProfit = $user->hasPermission('pos.manage', $tenant->id)
            || $user->hasPermission('report.view', $tenant->id);

        return ApiResponse::success($pos->customerProfile($tenant, $customer, $includeCostProfit));
    }

    public function customerStatement(Request $request, Tenant $tenant, PosCustomer $customer, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);
        abort_unless($customer->tenant_id === $tenant->id, 404);

        $data = $request->validate([
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
        ]);

        return ApiResponse::success($pos->customerStatement($tenant, $customer, $data['from'] ?? null, $data['to'] ?? null));
    }

    public function storeCustomerPayment(Request $request, Tenant $tenant, PosCustomer $customer, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);
        abort_unless($customer->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'method' => ['required_without:payments', 'string', 'in:cash,mpesa,card'],
            'amount' => ['required_without:payments', 'numeric', 'gt:0'],
            'reference' => ['nullable', 'string', 'max:100'],
            'phone' => ['nullable', 'string', 'max:30'],
            'mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
            'payments' => ['nullable', 'array', 'min:2', 'max:3'],
            'payments.*.method' => ['required', 'string', 'in:cash,mpesa,card', 'distinct'],
            'payments.*.amount' => ['required', 'numeric', 'gt:0'],
            'payments.*.reference' => ['nullable', 'string', 'max:100'],
            'payments.*.phone' => ['nullable', 'string', 'max:30'],
            'payments.*.mpesa_channel' => ['nullable', 'string', Rule::in(['stk', 'paybill', 'till'])],
        ]);

        return ApiResponse::success($pos->recordCustomerPayment($tenant, $customer, $data, $request->user()), 201);
    }

    public function loyaltyOverview(Request $request, Tenant $tenant, LoyaltyService $loyalty): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.sales.create', 'pos.manage']);

        return ApiResponse::success($loyalty->overview($tenant));
    }

    public function updateLoyaltyConfig(Request $request, Tenant $tenant, LoyaltyService $loyalty): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'earn_amount' => ['required', 'numeric', 'gt:0'],
            'point_value' => ['required', 'numeric', 'gt:0', 'max:100000'],
            'min_redeem_points' => ['required', 'integer', 'min:1'],
        ]);

        return ApiResponse::success($loyalty->updateConfig($tenant, $data));
    }

    public function adjustLoyaltyPoints(Request $request, Tenant $tenant, PosCustomer $customer, LoyaltyService $loyalty): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage']);
        abort_unless($customer->tenant_id === $tenant->id, 404);
        $data = $request->validate([
            'points' => ['required', 'integer', 'not_in:0'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        return ApiResponse::success(
            $loyalty->adjust($tenant, $customer, (int) $data['points'], $data['note'] ?? null, $request->user()),
            201,
        );
    }

    public function returns(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.refund.create', 'pos.manage']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listReturns($tenant, $request->only(['sale_id']), $perPage);
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
        ]);
    }

    public function storeReturn(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.refund.create', 'pos.manage']);
        $data = $request->validate([
            'sale_id' => ['required', 'string', 'max:64'],
            'refund_method' => ['sometimes', 'string', 'in:cash,mpesa,card,none'],
            'reason' => ['nullable', 'string', 'max:500'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.sale_item_id' => ['required', 'string', 'max:64'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
        ]);

        return ApiResponse::success($pos->createReturn($tenant, $data, $request->user()), 201);
    }

    public function transfers(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'inventory.movement.create']);

        $perPage = min(max((int) $request->integer('per_page', 50), 1), 100);
        $result = $pos->listTransfers($tenant, $request->only(['status', 'search']), $perPage);
        $paginator = $result['paginator'];

        return ApiResponse::success($paginator->items(), 200, [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
            'stats' => $result['stats'],
        ]);
    }

    public function storeTransfer(Request $request, Tenant $tenant, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'inventory.movement.create']);
        $data = $request->validate([
            'from_branch_id' => ['required', 'string', 'max:64'],
            'to_branch_id' => ['required', 'string', 'max:64'],
            'activity_id' => ['nullable', 'string', 'max:64'],
            'from_location_id' => ['nullable', 'string', 'max:64'],
            'to_location_id' => ['nullable', 'string', 'max:64'],
            'status' => ['sometimes', 'string', 'in:in_transit,received'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'items' => ['required', 'array', 'min:1'],
            'items.*.variant_id' => ['required', 'string', 'max:64'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.unit' => ['sometimes', 'string', 'max:20'],
        ]);

        return ApiResponse::success($pos->createTransfer($tenant, $data, $request->user()), 201);
    }

    public function receiveTransfer(Request $request, Tenant $tenant, PosTransfer $transfer, PosService $pos): JsonResponse
    {
        $this->assertAnyCan($request, $tenant, ['pos.manage', 'inventory.movement.create']);
        abort_unless($transfer->tenant_id === $tenant->id, 404);

        return ApiResponse::success($pos->receiveTransfer($tenant, $transfer, $request->user()));
    }
}
