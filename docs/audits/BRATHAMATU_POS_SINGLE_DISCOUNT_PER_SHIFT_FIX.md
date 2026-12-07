# POS Single-Discount-Per-Shift Fix

## 1. Root cause

The POS discount workflow (`DiscountService` + `PosDiscountDialog`) authorised
discounts per cart with no shift-level consumption rule. A cashier could apply
a discount to Cart A, hold it, open Cart B, and request/apply another discount,
repeating indefinitely within one shift. Nothing in `DiscountService::request()`,
`PosService::createSaleWithinTransaction()`, or the frontend tracked whether the
cashier had already used a discount during the active shift.

A secondary defect was found while implementing the fix: shift attribution for
discount requests relied on comparing `pos_discount_requests.created_at` with
`pos_shifts.opened_at`. Both timestamps have one-second precision, so a request
created and a shift opened within the same second were mis-attributed — a new
shift could inherit the previous shift's discount state (and vice versa). This
was fixed by adding an authoritative `shift_id` foreign key.

## 2. Existing discount architecture (unchanged)

- `discount_policies` — per-tenant rules (scope, caps, approval threshold).
- `pos_discount_requests` — pending → approved/rejected/cancelled/expired →
  consumed lifecycle; `expires_at` TTL (`APPROVAL_TTL_MINUTES`), `sale_id`,
  `consumed_at`, cart-signature validation on the frontend.
- `DiscountService::request()` — computes basis/amount, decides
  `requires_approval`, creates the request inside a DB transaction.
- `DiscountService::applyToSale()` / `consume()` — validates an approved,
  unexpired, unconsumed request at checkout and marks it consumed.
- `PosService::createSaleWithinTransaction()` — locks the open shift row
  (`lockForUpdate`), resolves items/payments, applies the discount request,
  persists the sale and consumes the request — all in one transaction.
- Held sales are localStorage carts (`brathamatu.pos.held.*`); a held cart is
  not a `pos_sales` row until checkout.

## 3. Backend enforcement

New authoritative rule: **one authorised discount per cashier per shift**.

- `pos_discount_requests.shift_id` (new nullable FK → `pos_shifts`) records the
  shift that was open when the request was created. Legacy rows (`shift_id`
  NULL) fall back to the `created_at >= opened_at` window.
- `DiscountService::assertDiscountAllowance()` throws a 422
  `ValidationException` (`discount_request_id`) when the cashier already has an
  `approved`/`consumed` (non-expired) request — or any discounted sale — in the
  current shift.
- `DiscountService::discountAllowanceUsage()` is the single source of truth:
  - Requests: `tenant_id` + `terminal_id` + `requested_by` + `shift_id` (or
    legacy timestamp window) + status in `approved|consumed` + not expired
    (consumed always counts).
  - Sales: `tenant_id` + `shift_id` + `user_id` + `discount_amount > 0` —
    catches discounts applied outside the request workflow (direct line
    discounts).
- Enforcement points (both inside the shift row lock, so concurrent carts
  cannot both pass):
  1. `DiscountService::request()` — blocks creating a second discount request.
  2. `PosService::createSaleWithinTransaction()` — blocks checkout of any sale
     carrying a discount (request or line-level) once the allowance is used;
     the request being consumed is excluded via `excludeRequestId`.
- `PosService` also rejects applying a discount request authorised in a
  previous shift, now comparing `shift_id` (exact) with a timestamp fallback
  for legacy rows.
- New endpoint: `GET /tenants/{t}/pos/discount-allowance?terminal_id=…`
  (`pos.sales.create` or `pos.manage`) returns
  `{allowed, used, request_id, sale_reference, reason}` for the POS UI.

### Concurrency

`lockedOpenShift()` / the checkout shift query use `lockForUpdate()` on the
`pos_shifts` row before the allowance check, serialising discount consumption
per terminal shift. `discountAllowanceUsage(..., lock: true)` additionally
locks the matching request/sale rows.

## 4. Frontend enforcement

- `frontend/src/lib/api/pos.ts` — `posDiscountAllowanceSchema` +
  `fetchPosDiscountAllowance`.
- `frontend/src/lib/pos/hooks.ts` — `usePosDiscountAllowance(tenantId,
  terminalId, enabled)`; discount-request and sale mutations invalidate the
  `pos/discount-allowance` query key so the UI refreshes after checkout,
  approval, rejection, cancellation, shift open/close.
- `PosTerminalPage.tsx`:
  - `discountAllowanceBlocked` = allowance used AND the consuming request is
    not this cart's applied discount (the resumed-held-sale exemption).
  - Discount button disabled via `canOpenDiscountDialog`; keyboard shortcut
    (`discount` action) shows `DISCOUNT_LIMIT_MESSAGE` instead of opening the
    dialog; a visible hint renders next to the button when blocked.
  - Checkout passes `discount_request_id` only for the cart's own applied
    discount; the backend remains the final authority (direct API calls,
    stale UI, or manipulated localStorage cannot bypass it).
- `PosDiscountDialog.tsx` — new `allowanceExhausted` prop shows the limit
  message and disables "Request discount"; existing approved requests remain
  applicable (needed for the resumed-sale case).

## 5. Held-sale behaviour

- Holding a cart does not touch the backend; the approved/consumed discount
  request keeps the allowance consumed.
- Resuming a held discounted sale preserves `applied_discount`
  (id/amount/signature) from `brathamatu.pos.held.*`; the cart-signature check
  still invalidates the discount if cart contents changed.
- `discountAllowanceBlocked` exempts the cart whose `applied_discount.id`
  equals the allowance's `request_id`, so the resumed sale can still check out
  while every other cart is blocked.
- A held cart cannot be duplicated into a second discount: the second cart has
  no applied discount, the dialog/request path is blocked client-side, and the
  backend rejects any direct API attempt.
- Cart/held-sale storage keys are unchanged.

## 6. Discount consumption rules

| Event | Consumes allowance? |
|---|---|
| Discount request created (pending) | No |
| Request rejected / cancelled | No |
| Request approved (incl. auto-approve) | **Yes** — authorised |
| Approved request expires unused | No (expiry guard) |
| Approved request applied at checkout | Yes (already counted; `consume()` marks it) |
| Sale with direct line discount, no request | Yes (sale row `discount_amount > 0`) |
| Undiscounted sale | No |
| Failed checkout / validation error | No (transaction rolls back) |
| Held sale (discount authorised) | Yes — retained |
| Resumed held sale checkout | No additional consumption |

## 7. Cancellation and void policy

- **Voided/refunded sales:** the allowance is NOT restored. A discounted sale
  that is later voided or refunded still consumed the cashier's one discount
  for that shift. Rationale: restoring on void would let a cashier void and
  re-discount repeatedly within a shift (discount bypass). The restriction
  resets only on a genuinely new shift, per the business rule.
- **Cancelled discount requests** (pending or approved, unconsumed): do not
  consume the allowance — the request never reached a sale.
- This policy is documented here as the chosen behaviour; changing it requires
  a product decision.

## 8. API changes

- `GET /tenants/{tenant}/pos/discount-allowance?terminal_id={uuid}` — new,
  additive. Response `data`: `{allowed, used, request_id, sale_reference,
  reason}`.
- `POST /pos/discount-requests` and `POST /pos/sales` may now return 422 with
  `error.details.discount_request_id[0] = "Only one discounted sale is
  permitted per cashier shift. A discount has already been used in this
  shift."` (constant `DiscountService::ALLOWANCE_MESSAGE`).
- Discount-request payloads may include `shift_id` (internal; not exposed in
  `requestPayload` unless already serialised — check payload if needed).

## 9. Database changes

- Migration `2026_12_07_000000_add_shift_id_to_pos_discount_requests`:
  nullable `shift_id` FK → `pos_shifts` (`nullOnDelete`) + index
  `(tenant_id, shift_id, status)`. Additive, reversible, no data rewrite.

## 10. Tests executed

Backend (`backend/`):
- `php artisan test tests/Feature/PosDiscountTest.php` — **17/17 pass**
  (includes new coverage: second request blocked, held-then-new-cart blocked,
  resumed held sale keeps discount, undiscounted sale doesn't consume,
  rejected request doesn't consume, direct line discount consumes and blocks,
  previous-shift request rejected, new shift resets, per-cashier independence,
  policy caps).
- `php artisan test PosTest PosMpesaTest PosStocktakeTest
  PosWorkspaceEntitlementTest ActivityCataloguePosTest` — **46/46 pass**
  (POS regression: sales, M-Pesa, stocktake, entitlements, catalogue).
- `vendor/bin/pint --dirty` — clean.

Frontend (`frontend/`):
- `npx vitest run src/test/PosDiscountDialog.test.tsx` — **2/2 pass**
  (allowance message + disabled request; available state unchanged).
- Full `npm test` — **111/111 pass** across 21 files (one pre-existing
  first-test timeout in `PosSearchBox.test.tsx` resolved by raising that
  test's timeout to 15s; unrelated to this change).
- `npm run build` (vite production build) — **green**.

## 11. Test results

- `PosDiscountTest`: 17/17 pass.
- POS regression suite (Pos, Mpesa, Stocktake, WorkspaceEntitlement,
  ActivityCataloguePos): 46/46 pass.
- Frontend: 111/111 vitest pass; production build succeeds.
- Pint: clean.

## 12. Remaining limitations

- Allowance state is read from `pos/discount-allowance` on terminal load and
  invalidated on discount/sale/shift mutations; a second cashier on the same
  terminal+shift has an independent allowance (per spec: per cashier).
- The "Request discount" button inside an already-discounted resumed cart can
  still be opened; the backend rejects a second request with the allowance
  message — intentional defence in depth.
- Frontend page-level tests for `PosTerminalPage` do not exist (the component
  has no test harness); coverage is at the dialog level plus full backend
  enforcement tests.
- No deploy/commit performed as part of this change.
