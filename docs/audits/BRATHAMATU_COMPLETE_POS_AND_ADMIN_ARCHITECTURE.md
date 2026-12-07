# BrathaMatu — Complete POS & Admin Architecture Audit

**Audience:** Gideon (UI redesign lead) and the engineering team.
**Purpose:** Authoritative technical map of the existing POS presentation layer, its backend, admin controls, APIs, permissions and business rules — the reference document for a UI-only POS transformation that must preserve all functionality.
**Scope:** Read-only audit. No code, schema, API contract, permission or payment behaviour was changed.
**Date:** Audit performed against the working tree of `brathamatustock depolyment/` (Laravel 13 backend + React/TanStack Start frontend).

---

## 1. Executive summary

BrathaMatu POS is a **single-page immersive terminal** (`/pos`) backed by a Laravel API under `/api/v1/tenants/{tenant}/pos/*`. The architecture is already cleanly layered:

- **Frontend:** one large terminal page (`PosTerminalPage.tsx`, ~3,200 lines) plus five supporting pages (terminals, shifts, stocktake, back office). All data flows through a typed API client (`src/lib/api/pos.ts`, zod-validated) and react-query hooks (`src/lib/pos/hooks.ts`).
- **Backend:** thin controllers (`PosController`, `PosDiscountController`, `PosStocktakeController`) delegating to domain services (`PosService` ~1,850 lines, `DiscountService`, `PosMpesaService`, `PosStocktakeService`, `PosProfileRegistry`) under `entitlement:pos.sales` middleware with per-action permission checks inside controllers via `ChecksTenantAccess::assertAnyCan`.
- **Business core:** all pricing, tax, discount, payment-split, shift-cash and inventory-movement math is computed **server-side** in `PosService`. The frontend sends raw intent (items, quantities, payment method, optional approved discount request) and renders the authoritative response.
- **Admin control:** POS is gated by tenant `operating_mode === 'brathamatu_pos'`, the `pos.sales` capability entitlement, RBAC permissions (`pos.sales.create`, `pos.shift.open/close`, `pos.manage`, `pos.refund.create`, `pos.discount.approve`, `inventory.movement.create`, `stocktake.request.create`), tenant-configurable discount policies, terminal industry profiles, and activity↔terminal assignments.

**Key redesign constraint:** the POS terminal uses its own visual language (`pos-terminal`, `pos-kiosk-page`, slate/amber palette) that is *already partially decoupled* from the workspace `ws-*`/`brand-*` token system — this is the seam where a redesign can land with minimal blast radius.

---

## 2. Repository structure relevant to POS

```
brathamatustock depolyment/
├── backend/                                    # Laravel 13 API
│   ├── app/
│   │   ├── Http/Controllers/Api/V1/Tenant/
│   │   │   ├── PosController.php               # terminals, shifts, sales, catalogue, back-office CRUD
│   │   │   ├── PosDiscountController.php       # discount policies + approval requests
│   │   │   ├── PosStocktakeController.php      # POS↔stocktake bridge
│   │   │   ├── MixedActivityController.php     # activity↔terminal assignment
│   │   │   └── Concerns/ChecksTenantAccess.php # assertCan / assertAnyCan helpers
│   │   ├── Services/
│   │   │   ├── Pos/
│   │   │   │   ├── PosService.php              # ~1,850 LOC — sales, shifts, purchases, returns, transfers, movements
│   │   │   │   ├── DiscountService.php         # policies, requests, approvals, audit logging
│   │   │   │   ├── PosMpesaService.php         # Daraja STK push + callback matching
│   │   │   │   ├── PosProfileRegistry.php      # 9 industry profiles
│   │   │   │   └── PosStocktakeService.php     # commission/authorise stocktake jobs
│   │   │   └── Operations/ActivityContextResolver.php  # activity resolution rules
│   │   ├── Models/                             # PosTerminal, PosShift, PosSale(+Item/Payment),
│   │   │                                       # PosReceipt, PosReturn(+Item), PosTransfer(+Item),
│   │   │                                       # PosPurchase(+Item), PosCustomer, PosSupplier,
│   │   │                                       # DiscountPolicy, PosDiscountRequest,
│   │   │                                       # TenantActivityTerminalAssignment, …
│   │   └── Http/Middleware/EnsureCapabilityEntitlement.php  # entitlement:pos.sales
│   ├── routes/api.php                          # POS routes ~lines 395–475
│   └── database/migrations/                    # 8 pos_* migrations (see §10)
│
├── frontend/                                   # React + TanStack Start
│   ├── src/
│   │   ├── routes/
│   │   │   ├── pos.tsx                         # /pos → PosTerminalPage inside <AppShell immersive>
│   │   │   └── pos/{terminals,shifts,stocktake,back-office}.tsx
│   │   ├── features/pos/
│   │   │   ├── PosTerminalPage.tsx             # ~3,197 LOC — the till
│   │   │   ├── PosTerminalsPage.tsx            # terminal CRUD + activity assignment
│   │   │   ├── PosShiftsPage.tsx               # shift list, close, reconcile
│   │   │   ├── PosStocktakePage.tsx            # commission/authorise stocktake jobs
│   │   │   ├── PosBackOfficePage.tsx           # tabs: customers/suppliers/purchases/returns/transfers/discounts
│   │   │   ├── PosDiscountDialog.tsx           # in-terminal discount request/approval UI
│   │   │   ├── PosDiscountsPanel.tsx           # back-office discount policies + requests
│   │   │   ├── PosSearchBox.tsx                # product search w/ barcode + filters
│   │   │   ├── PosNumPad.tsx                   # on-screen numeric keypad
│   │   │   ├── PosOverviewPage.tsx             # ⚠ dead code — exported, never routed
│   │   │   └── posKeyboard.ts                  # F1–F12 shortcut model (pure, unit-tested)
│   │   ├── lib/
│   │   │   ├── api/pos.ts                      # ~898 LOC — zod schemas + fetchers (API contract)
│   │   │   ├── api/posStocktake.ts             # stocktake API client
│   │   │   ├── pos/hooks.ts                    # ~441 LOC — react-query hooks
│   │   │   ├── posStocktake/hooks.ts
│   │   │   ├── pos/categoryPresentation.ts     # category→icon + order-type maps
│   │   │   ├── pos/industryOptions.ts          # checkout option guides per profile
│   │   │   └── reporting/hooks.ts              # useNotifications (bell in terminal header)
│   │   ├── components/
│   │   │   ├── AppShell.tsx                    # adds POS nav items when operating_mode=brathamatu_pos
│   │   │   ├── ProductImage.tsx                # shared product thumbnail
│   │   │   └── ui/ (dialog, field, select, table, badge, alert, card, page-header …)
│   │   └── styles.css                          # .pos-kiosk-page overrides ws-* tokens
│   ├── electron/                               # desktop shell: device identity, IPC print, telemetry
│   └── package.json
└── docs/api/openapi.yaml                       # POS endpoints documented
```

---

## 3. Complete POS frontend component tree

### 3.1 Route → page map

| URL | Route file | Guard | Shell | Page component |
|---|---|---|---|---|
| `/pos` | `src/routes/pos.tsx` | `requireAuth` + `RequireTenant` | `<AppShell immersive>` | `PosTerminalPage` |
| `/pos/terminals` | `src/routes/pos/terminals.tsx` | same | `<AppShell>` | `PosTerminalsPage` |
| `/pos/shifts` | `src/routes/pos/shifts.tsx` | same | `<AppShell>` | `PosShiftsPage` |
| `/pos/stocktake` | `src/routes/pos/stocktake.tsx` | same | `<AppShell>` | `PosStocktakePage` |
| `/pos/back-office` | `src/routes/pos/back-office.tsx` | same | `<AppShell>` | `PosBackOfficePage` |

All routes are `ssr: false` (session token read from browser storage). Navigation entries are injected by `AppShell` only when `current_tenant.operating_mode === 'brathamatu_pos'` and gated by permission (`pos.sales.create`, `pos.manage`, `pos.shift.*`).

### 3.2 `PosTerminalPage` — internal structure (~3,197 LOC, single component)

The page is one large function component owning **all** terminal state. Sub-render is inline JSX, not extracted components, except for the dedicated files below.

**State owned by `PosTerminalPage`:**

- Session/context: `tenantId`, `tenants`, `activeTerminal`, `activityId`/`pendingActivityId`, `terminalId`
- Catalogue: `search`, `searchTerm`, `categoryTerm`, `letter`, `page`, `productsQuery` (via `usePosProducts`), `categoriesQuery` (`usePosCategories`), `activitiesQuery`, `taxonomyQuery` (`/public/industry-taxonomy`)
- Cart: `cart` lines `{variant_id, product_name, sku, barcode, quantity, unit, unit_price, options, tax_amount, discount_amount}`, persisted to `localStorage["brathamatu.pos.cart.{tenant}.{terminal}"]`
- Held orders: `heldOrders`, persisted to `localStorage["brathamatu.pos.held.{tenant}.{terminal}"]`
- Checkout: `paymentMethod` (`cash|mpesa|card|mixed`), `cashTendered`, `mpesaPhone`, `mixedPayments[]` (max 3 lines), `orderNote`, `profileContext` (`order_type`, `table_reference`, …), `customerId`
- Discounts: `discountRequest`-driven `appliedDiscount`, `showDiscountDialog`, staleness detection via `discountCartSignature`
- Shift: `openShift` derived from `usePosShifts`; `showShiftDialog`, `openingFloat`
- Dialogs: `showOrderTypeDialog`, `showShiftDialog`, `showNotificationsDialog`, `showDiscountDialog`, `showHeldDialog`, `showCustomerDialog`, `showBarcodeDialog`, `showShortcutHelp`, `showOrderNote`, `pendingRemoveIndex`
- Feedback: `error`, `notice`, `lastSale` (completed-sale banner), `online` (`navigator.onLine`)

**Derived values:** `subtotal`, `taxTotal` (sum of line `tax_amount` — currently always 0 from client), `discountTotal`, `approvedDiscountTotal`, `total`, `cashReceived`, `change`, `mixedTotalCents`, `mixedPaymentValid`, `paymentValid`, `openShift`, `requiresActivitySelection`, `checkoutGuide` (`getCheckoutOptionGuide(activeCategory)`), `orderTypeOptions` (`getPosOrderTypes(profile_key)`), `currency` (`lastSale?.currency ?? 'KES'`).

### 3.3 Child / helper components used by the terminal

| Component | File | Responsibility |
|---|---|---|
| `PosSearchBox` | `features/pos/PosSearchBox.tsx` (264 LOC) | Debounced product search input with barcode affordance; emits `onSearch` |
| `PosNumPad` | `features/pos/PosNumPad.tsx` (57 LOC) | Numeric keypad used for cash tendered entry (`openCashPad`) |
| `PosDiscountDialog` | `features/pos/PosDiscountDialog.tsx` (406 LOC) | Request discount (sale/line scope, %/fixed, reason), list pending requests, inline approve/reject/cancel for `pos.discount.approve` holders; applies `AppliedDiscount` to cart |
| `ProductImage` | `components/ProductImage.tsx` | Product thumbnail in the result grid (shared component) |
| `Dialog*` family | `components/ui/dialog.tsx` | All modals (shift, held, customer, barcode, order type, remove item, shortcuts, notifications, discount host) |
| `Select`, `Field`, `Button`, `Alert`, `Badge` | `components/ui/*` | Shared form primitives — **do not restyle these globally**; POS already wraps them in slate/amber utility classes |
| `posKeyboard.ts` | `features/pos/posKeyboard.ts` (286 LOC, pure) | Maps F1–F12 + arrows/`+-`/`Delete`/`Enter`/`Esc` to `PosShortcutAction`; unit-tested (`posKeyboard.test.ts`) |

### 3.4 Supporting POS pages

- **`PosTerminalsPage`** (340 LOC): table of terminals (name, status, branch, device, profile, assigned activities via `TerminalActivitiesCell`), create/edit terminal form (`name`, `branch_id`, `device_id`, `profile_key`, `industry_category_slug`, `cart_mode`, `status`, `notes`), inline activity assign/unassign (`useAssignActivityTerminal`/`useUnassignActivityTerminal` → `PUT/DELETE /activities/{a}/terminals/{t}`).
- **`PosShiftsPage`** (225 LOC): shift table with status filter; detail panel shows open/close form (`actual_cash`) and `usePosShiftReconciliation` breakdown (opening float, cash/card/M-Pesa sales, refunds, expected vs actual, variance, transaction count); actions close → reconcile.
- **`PosStocktakePage`** (333 LOC): eligibility stat cards (product count vs minimum, active shift flag, open commissions, prepaid agreement), commission form (title, mode `proposed|reminder`, frequency enum, team size, duration hours, POS reference, authorisation notes), jobs list with authorise/decline (decline requires ≥3-char reason).
- **`PosBackOfficePage`** (659 LOC): tab strip (`customers | suppliers | purchases | returns | transfers | discounts`). Each panel = list + create form:
  - `CustomersPanel` — name/phone/email; table name/phone/email/loyalty/status.
  - `SuppliersPanel` — supplier CRUD-lite + `VariantSelect` helper.
  - `PurchasesPanel` — supplier + branch + variant + qty + unit cost → receive stock.
  - `ReturnsPanel` — sale picker (sales in `completed|partially_returned`), per-line qty, refund method (`cash|mpesa|card|none`), reason.
  - `TransfersPanel` — from/to branch, lines; receive action for `in_transit`.
  - `PosDiscountsPanel` — policy CRUD (scope, max %, max amount, approval threshold, requires_approval) + request approve/reject.
- **`PosOverviewPage`** (58 LOC): **dead code** — exported but not routed anywhere. Contains stale copy ("barcode sales, cart and checkout").

### 3.5 State ownership summary

- **Server state:** exclusively react-query (`src/lib/pos/hooks.ts`, `src/lib/posStocktake/hooks.ts`, `src/lib/reporting/hooks.ts` for notifications). Query keys are namespaced `['tenants', tenantId, 'pos', …]` and invalidated after mutations.
- **Client-only state:** cart + held orders in `localStorage` (per tenant+terminal), dialog booleans, form fields, keyboard mode flags. **The cart is not synced to the server until checkout** — there is no draft-sale API.
- **No global POS store** (no Redux/Zustand for POS); context comes from `useCurrentUser()` (`user.current_tenant`, `user.permissions`).

---

## 4. Complete POS screen inventory & user journeys

### 4.1 Terminal boot sequence (`/pos`)

1. `requireAuth` → `RequireTenant` → `PosTerminalPage` mounts.
2. Queries fire: `useTenants`/`useCurrentUser`, `usePosTerminals`, `usePosShifts`, `useTenantActivities`, `useNotifications(posEnabled)`, `industry-taxonomy`, tenant branding (`fetchTenantBranding`), cart/held hydration from `localStorage`.
3. If `operating_mode !== 'brathamatu_pos'` → info alert blocking the till. If no terminals and `pos.manage` → inline "create terminal" form (name + industry category from taxonomy). If terminals exist → terminal `<Select>`; activity `<Select>` appears when >1 resolvable activity.
4. Header shows: POS back-office link, shifts link, stocktake link (permission-gated), shift status pill (`Shift open`/`Shift closed` + float), **Open shift** button (or "Manager required").

### 4.2 Shift open

- Button opens `showShiftDialog` → single field `opening_float` + optional notes.
- `useOpenPosShift` → `POST /pos/terminals/{t}/shifts/open` with `Idempotency-Key` (`shift-{uuid}` or fallback). Server enforces one open shift per terminal (`lockForUpdate`).

### 4.3 Product browsing & search

- Left pane: `PosSearchBox` (search input; `F1` focuses), category chip rail (from `/pos/categories`, icon via `getCategoryIcon`, counts), letter filter, brand filter popover, pagination (`per_page` default 12).
- Results grid `grid-cols-[repeat(auto-fill,minmax(150px,1fr))]` of product cards: `ProductImage`, name, category/brand, price, **details/options button** opening variant + checkout-option selection (`pos_options` from catalogue; restaurant items require e.g. size/spice options — enforced server-side via `resolveProductOptions`).
- `GET /pos/products?terminal_id&activity_id&search&brand&category&letter&page&per_page` — server resolves activity context and filters by terminal branch stock visibility + activity catalogue availability.
- Barcode: `F9`/button → `showBarcodeDialog` → manual entry or `lookupBarcode` hits the same products endpoint (`search` = barcode) — scanner input is just fast typing into search/barcode field.

### 4.4 Cart management

- Add: click product card or scan → variant auto-selected (first active variant with `selling_price`), `quantity: 1`, `tax_amount: 0`, `discount_amount: 0`, line `unit_price` = variant `selling_price` + selected option prices.
- Cart lines support: quantity `+/-` (clamped >0), per-line options recap, remove (with `pendingRemoveIndex` confirm dialog), order note toggle (label switches to "Cooking request" for restaurant profile).
- Cart persists to `localStorage` keyed `brathamatu.pos.cart.{tenantId}.{terminalId}` — survives refresh, is **per-terminal**.
- Held orders: `holdOrder` stores `{label, lines, customer, profile_context, order_note}` under `brathamatu.pos.held.{tenant}.{terminal}`; `showHeldDialog` lists/resumes/clears. `resumeHeldOrder` restores cart + context. New-order guard prompts when cart non-empty.

### 4.5 Customer selection

- `F2` or cart button → `showCustomerDialog`: searchable customer list (`usePosCustomers` with `search` param), keyboard-highlight navigation (`customerHighlight`), create-customer inline. Optional — sale works without customer.

### 4.6 Discounts (two layers)

1. **Manual cart discount**: `discountTotal`/`discount_amount` per line are client-computed display values; on checkout they are sent as `items.*.discount_amount` (server only validates `discount ≤ line_total`).
2. **Approved discount requests** (`PosDiscountDialog`): cashier requests sale- or line-scoped %/fixed discount with mandatory reason → `POST /pos/discount-requests`. `DiscountService` computes basis from live cart payload, applies tenant `DiscountPolicy` caps (max %, max amount, approval threshold, `requires_approval`), auto-approves if cashier holds `pos.discount.approve` and policy allows, else `pending` with `expires_at = now()+30min`. Approvers see pending requests in the same dialog and in `PosDiscountsPanel`. On checkout, `discount_request_id` is sent; server re-validates, re-caps, marks request `consumed` (audit-logged) and merges approved amounts into the sale. Cart mutation after approval → `discountStale` warning forces remove/re-request.

### 4.7 Checkout & payment

- Right-hand cart panel (~400px on `lg`, stacked on mobile): lines, subtotal/tax/discount/total block, order-note toggle, **payment method select** (`cash|mpesa|card|mixed`), method-specific inputs:
  - **cash**: `cash_tendered` field + "Keypad" (`PosNumPad`); change preview; `cashReceived >= total` required.
  - **mpesa**: `mpesa_phone` field → after commit, server fires Daraja STK push post-commit (`PosMpesaService::pushForSale`); tender row goes `pending` → `confirmed|failed` via unsigned callback (`PaymentCallbackController` → `handleDarajaCallback`, matched by `CheckoutRequestID` on `pos_sale_payments.provider_reference`, amount verified ±0.005). Sale banner shows `mpesa.status`.
  - **card**: reference optional.
  - **mixed**: up to 3 payment lines `{method, amount, reference}` + optional `cash_tendered` for the cash portion; must sum exactly to total (integer cents) and use ≥2 distinct methods — enforced client-side *and* server-side.
- **Pay button** (`aria-label="Complete sale"`) → `handleCheckout` → `createPosSale` → `POST /pos/sales` with `Idempotency-Key` header (UUID per attempt). Server `createSale` runs in `DB::transaction`: resolves activity context, validates terminal profile context (`profile_context` required keys per industry profile), requires open shift (`lockForUpdate`), rebuilds every line server-side (variant must be active, activity-catalogue-available, price from `configuredSellingPrice` — **client `unit_price`/`product_name`/`sku`/`unit` are `prohibited` fields**), applies approved discount, resolves payments, creates `PosSale` + items + `PosSalePayment` rows, posts **negative inventory movements** per line via `recordMovement`, consumes discount request, creates `PosReceipt` (`RCPT-XXXXXXXX`, `type=sale`, full content snapshot, `printed=true`), returns authoritative `salePayload`.
- Success → `lastSale` banner ("Sale {ref} completed — receipt {no}. Total … · change … · M-Pesa pending/failed"), cart cleared, receipt auto-`printReceipt`.

### 4.8 Receipt printing

- `printReceipt(sale)` builds a standalone HTML document string inline (logo from branding, `receipt_title`, header/footer text, business address/phone, line items, totals, payments) → `window.open('', '_blank')` → `document.write` → `window.print()`. Popup-blocked → error notice.
- **Electron desktop:** `window.electron?.print()` (`desktop:print` IPC → `webContents.print`) is the preferred path when available; falls back to popup.
- Returns also generate `type=refund` receipts server-side.

### 4.9 Post-sale

- Shift pill stays open; next sale repeats. `F5`/`F7` etc. per `posKeyboard` map: F1 search, F2 customer, F3 hold?, F4 resume held?, F5 discount, F6 cart mode, F7 checkout, F8 pay, F9 barcode, F10 shortcuts help, F12 last-sale reprint — **exact mapping in `posKeyboard.ts` lines ~218+ and `SHORTCUTS` table**.
- No dedicated "sales history" page exists; `GET /pos/sales` is consumed only by `ReturnsPanel` (eligible-sale picker) and shift reconciliation aggregates.

### 4.10 Returns / refunds (back office)

`ReturnsPanel`: pick sale (`completed|partially_returned`) → per-line return qty (server enforces ≤ unreturned qty, prorates tax) → `refund_method` (`cash|mpesa|card|none`) + reason → `POST /pos/returns` (requires `pos.refund.create|pos.manage`). Server creates `PosReturn`+items, posts **positive** inventory movements, flips sale to `partially_returned`/`returned`, writes refund receipt.

### 4.11 Shift close & reconcile

- Terminal: no close UI (close happens on `/pos/shifts`). `PosShiftsPage`: select shift → enter `actual_cash` → `POST /pos/shifts/{id}/close` (`pos.shift.close`) → server computes `expected_cash = opening_float + cash sales − cash refunds`, `cash_variance`. Then `POST …/reconcile` (`pos.shift.close|pos.manage`) flips `closed → reconciled`. `GET …/reconciliation` returns the breakdown panel.

### 4.12 Offline behaviour

- `navigator.onLine` tracked; header badge shows "Offline — checkout requires a connection". **There is no offline queue/sync** — `offline.pos` capability exists in the seeder as a *requires* dependency of `pos.sales`, but no client-side outbox is implemented. Cart/held orders survive offline in localStorage; sales cannot be created offline.

### 4.13 Industry profiles (implemented)

`PosProfileRegistry` defines 9 profiles — `general, retail, restaurant, wholesale, salon, hardware, pharmacy, hotel, fuel` — each with `cart_mode` (`retail|table|order|sales_invoice|appointment`) and `required_context` keys (e.g. restaurant→`table_reference`, wholesale→`customer_reference`+`delivery_mode`, pharmacy→`dispensing_reference`). `profile_context` is validated server-side on every sale (`validateSaleContext`) and stored on the sale; frontend surfaces order-type picker (`getPosOrderTypes`) and option guides (`getCheckoutOptionGuide`). Terminal creation can auto-derive profile from `industry_category_slug` via `applyIndustryCategoryProfile` + `IndustryTaxonomyVersion/IndustryCategory`.

---

## 5. Admin / Super-Admin architecture controlling POS

### 5.1 Tenant-level POS enablement

| Control | Where | Mechanism |
|---|---|---|
| Operating mode | `TenantSettingsPage` (`features/tenant/TenantSettingsPage.tsx`), `PlatformTenantDetailPage` | `PATCH` tenant `operating_mode` → `external` \| `brathamatu_pos`; POS nav/routes only appear for `brathamatu_pos`. `operatingModeLocked` when `operating_mode !== 'manual'`. |
| Module request | `TenantSettingsPage` "Initial module request" | `module_selection` `pos|stocktaking|both` → `requested_modules` |
| Entitlement | `EntitlementService` (`app/Services/Capabilities/EntitlementService.php`), `EnsureCapabilityEntitlement` middleware | `entitlement:pos.sales` on the whole POS route group → 403 if tenant lacks capability |

### 5.2 Terminal administration

`PosTerminalsPage` + `PosController::storeTerminal/updateTerminal`:

- Fields: `name`, `branch_id` (resolved/validated tenant-scoped), `device_id` (free-text device binding), `status` (`active|inactive|maintenance`), `notes`, `profile_key`, `profile_settings` (JSON), `cart_mode`, `industry_category_slug` (auto-maps to profile + stamps suggested capabilities/config packs/risk class into `profile_settings`).
- **Activity assignment** lives on the same page (`TerminalActivitiesCell`) via `MixedActivityController` (`PUT/DELETE /tenants/{t}/activities/{a}/terminals/{terminal}`) requiring `tenant.update`; assignments land in `tenant_activity_terminal_assignments` and drive `ActivityContextResolver`.

### 5.3 Activity & catalogue scoping

- `TenantSettingsPage` manages `TenantActivity` records (name, industry category, primary flag, status).
- `ActivityContextResolver` rules (authoritative, never guessed): no activities → `null` context; explicit `activity_id` must be active + assigned; exactly-one assignment → auto; multiple assignments → client must choose; single activity → auto; member access scope enforced (`MemberAccessScope`).
- `PosService::searchProducts`/`createSale` enforce per-activity catalogue availability (`product_activities.is_available`) and branch stock visibility.

### 5.4 Staff & permissions

RBAC (`database/seeders/RbacSeeder.php`):

| Permission | pos-manager | pos-cashier | Used for |
|---|---|---|---|
| `pos.sales.create` | ✓ | ✓ | terminals list, products, sales create/show, customers, returns read, stocktake generate-quote |
| `pos.shift.open` | ✓ | ✓ | open shift |
| `pos.shift.close` | ✓ | ✓ | close/reconcile shift |
| `pos.manage` | ✓ | — | terminal CRUD, suppliers, purchases, transfers, discount policies, stocktake admin |
| `pos.refund.create` | ✓ | ✓ | returns create/list |
| `pos.discount.approve` | ✓ | — | approve/reject discount requests |
| `inventory.movement.create` | — | — | transfers receive (with pos.manage) |
| `stocktake.request.create` | ✓ | — | commission stocktake |

Enforced **inside controllers** via `ChecksTenantAccess::assertCan/assertAnyCan` (not route middleware) for the main POS group; the stocktake subgroup additionally uses `permission:` middleware. `TeamPage` exposes these permission keys to tenant admins.

### 5.5 Configuration centre (platform/super-admin)

`ConfigurationCenterPage` + `CapabilityConfigurationSeeder` define scoped config rules relevant to POS:

- `pos.catalogue.sort_mode` (`name_asc|price_asc|popular`, scopes tenant/activity/branch/terminal, auto_apply) — **defined but NOT consumed** by `PosService::searchProducts` or the frontend (products always ordered by backend default; frontend renders server order). *Dead configuration — flag for redesign docs.*
- `tax.rate` (0–100, high risk, no auto-apply) — POS does **not** read it; line `tax_amount` is client-supplied and currently always `0` (frontend hardcodes `tax_amount: 0` per line; server trusts the field). *Tax is effectively unimplemented in POS.*
- `payments.settlement.method`, `inventory.valuation_method` — platform finance rules, not POS-UI consumed.
- `ConfigurationPack` `retail-baseline` v1 ships `pos.catalogue.sort_mode=name_asc` and is assigned to the `pos.sales` capability.

### 5.6 Integrations

- **M-Pesa (Daraja):** `PosMpesaService` → `MpesaDarajaProvider::initiate` on a stub `Payment` (`purpose=pos_sale`); callback handled unsigned via `handleDarajaCallback` (tenant resolution via payment lookup, amount check, tender status update). Tenant M-Pesa credentials live in `TenantMpesaSettingsPanel` → tenant settings.
- **Receipt branding:** `TenantBrandingSettingsPanel` → `documents.branding` setting (`receipt_title`, `header_text`, `footer_text`, `primary_color`, `logo_url`, address/phone) → consumed by `printReceipt` and `PosReceipt` payload (`receipt_title` used in HTML; note `primary_color` is escaped into CSS).
- **External POS/ERP:** `ExternalPosProvider` + `IntegrationController` (`/tenants/{t}/integrations/*`) for syncing products FROM external POS — separate from native POS; `operating_mode=external` tenants use this path.
- **Desktop (Electron):** `frontend/electron/` — `device-identity.cjs` (installation ID), `main.cjs` IPC: `desktop:print`, `desktop:device:info`, telemetry POST `/api/v1/desktop-devices/telemetry`, auth token storage, auto-update. Backend: `DesktopDeviceTelemetryController`, `PlatformDesktopDeviceController` (list/revoke). `EnsureActiveDesktopDevice` middleware exists for device-gated routes.
- **Barcode scanners / receipt printers / cash drawers:** no dedicated integration layer — scanners are keyboard input; printing is browser/Electron `window.print()`; no cash-drawer kick command found.

---

## 6. Backend controller & service map

### 6.1 Controllers

| Controller | Responsibilities |
|---|---|
| `PosController` | `terminals` (GET/POST), `updateTerminal` (PATCH), `categories`, `activities`, `products` (search), `shifts` (GET), `openShift`, `closeShift`, `reconcileShift`, `shiftReconciliation`, `sales` (GET list/show), `storeSale`, `suppliers`, `storeSupplier`, `purchases`, `storePurchase`, `customers`, `storeCustomer`, `updateCustomer`, `returns`, `storeReturn`, `transfers`, `storeTransfer`, `receiveTransfer` |
| `PosDiscountController` | `policies` (GET), `storePolicy`, `updatePolicy`, `requests` (GET), `store` (request), `approve`, `reject`, `cancel` |
| `PosStocktakeController` | `checkCatalogueReadiness`, `eligibility`, `jobs`, `commissionStocktake`, `authorizeStocktakeJob`, `declineStocktakeJob`, `generateQuote` |
| `MixedActivityController` | `summary`, `assignTerminal`, `unassignTerminal`, `cataloguePolicy`, `resolveConflict` |

Validation is inline `$request->validate([...])` in each controller method (no Form Request classes for POS). Key rules for `storeSale` are listed in §4.7 — note `items.*.product_name|sku|unit|unit_price` are **`prohibited`** (server-authoritative pricing).

### 6.2 Services

| Service | Key methods |
|---|---|
| `PosService` | `listTerminals/createTerminal/updateTerminal` (profile+industry resolution), `listCategories`, `searchProducts` (activity+branch+stock aware, paginated), `activities`, `listShifts/openShift/closeShift/reconcileShift/shiftReconciliation/listShifts`, `createSale` (transactional, idempotent), `listSales/getSale`, `createPurchase`, `cashReconciliation`, `listReturns/createReturn`, `listTransfers/createTransfer/receiveTransfer`, `listSuppliers/storeSupplier`, `listCustomers/storeCustomer/updateCustomer`, `salePayload/shiftPayload/…` |
| `DiscountService` | `request` (policy caps, auto-approve vs pending, 30-min TTL), `approve/reject/cancel`, `applyToSale` (revalidate + cap + consume), `consume`, policy CRUD + `AuditLogger` events (`pos.discount.*`) |
| `PosMpesaService` | `isConfigured`, `pushForSale` (post-commit STK), `handleDarajaCallback` (CheckoutRequestID match, amount verify, tender status) |
| `PosStocktakeService` | `checkCatalogueReadiness` (min products config `stocktake.min_products_for_commissioning` default 5, prepaid agreement bypass), `commissionStocktake` (one open commission rule), `authorize/decline`, `listJobs`, `generateQuoteFromPos`, `fetchPosStocktakeEligibility` (incl. `has_active_shift`) |
| `ActivityContextResolver` | `resolve`, `activeActivities`, `assignedActivityIds` — the single source of truth for which activity a terminal sells under |
| `PosProfileRegistry` | `validateTerminalProfile`, `validateSaleContext`, `forIndustryCategory` |
| `MemberAccessScope` | per-user activity restrictions |

### 6.3 Cross-cutting

- **Inventory:** `PosService::recordMovement` (private) resolves/creates a `StockLocation` (branch-scoped, auto-creates "{Branch} stock" location if missing), upserts `InventoryBalance` by `(tenant, location, variant, batch_key)`, writes `InventoryMovement` (`source='brathamatu_pos'`, `type=sale|return|transfer|purchase`, `status=posted`) + `InventoryMovementLine`. **No stock-sufficiency check** — balances can go negative.
- **Audit:** `DiscountService` logs via `AuditLogger`; core sale/shift/return operations do **not** emit dedicated audit events (only inventory movements + receipts provide the trail).
- **Notifications:** POS surfaces the generic `/me/notifications` feed (bell with unread count, mark-read) — `pos_alerts` preference category exists.

---

## 7. API endpoint inventory (POS)

Base: `/api/v1` · Auth: Sanctum session/token + `ResolveTenantPath` tenant resolution · Group middleware: `entitlement:pos.sales` (stocktake group additionally `permission:*`). All responses via `ApiResponse::success` envelope `{data: …}`.

### Terminals & catalogue

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/tenants/{t}/pos/terminals` | any of manage/sales.create/shift.open/shift.close | list w/ activities + assignments |
| POST | `/tenants/{t}/pos/terminals` | `pos.manage` | create; profile resolution |
| PATCH | `/tenants/{t}/pos/terminals/{id}` | `pos.manage` | update |
| GET | `/tenants/{t}/pos/categories` | `pos.sales.create` | active categories + product counts |
| GET | `/tenants/{t}/pos/activities` | `pos.sales.create` | activities + `assigned_to_terminal` flags |
| GET | `/tenants/{t}/pos/products` | `pos.sales.create` | query: `terminal_id*`, `activity_id`, `search`, `brand`, `category`, `letter`, `page`, `per_page` |

### Shifts

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/tenants/{t}/pos/shifts` | shift.open/close/manage | `?status=` filter, limit 50 |
| POST | `/tenants/{t}/pos/terminals/{id}/shifts/open` | `pos.shift.open` | `opening_float`, `notes`, `Idempotency-Key` header |
| POST | `/tenants/{t}/pos/shifts/{id}/close` | `pos.shift.close` | `actual_cash`, `notes` |
| POST | `/tenants/{t}/pos/shifts/{id}/reconcile` | `pos.shift.close` or `pos.manage` | closed→reconciled |
| GET | `/tenants/{t}/pos/shifts/{id}/reconciliation` | `pos.shift.close` or `pos.manage` | cash/card/mpesa breakdown |

### Sales

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/tenants/{t}/pos/sales` | `pos.sales.create` | `?status&terminal_id&activity_id&from&to`, limit 100 |
| POST | `/tenants/{t}/pos/sales` | `pos.sales.create` | `Idempotency-Key` header; full payload §4.7 |
| GET | `/tenants/{t}/pos/sales/{id}` | `pos.sales.create` | single sale + items/payments/receipt |

### Back office

| Method | Path | Permission |
|---|---|---|
| GET/POST | `/pos/suppliers` | `pos.manage` |
| GET/POST | `/pos/purchases` | `pos.manage` |
| GET/POST/PATCH | `/pos/customers[/{id}]` | `pos.sales.create` (list/create), `pos.manage` (update) |
| GET/POST | `/pos/returns` | `pos.refund.create` or `pos.manage` |
| GET/POST | `/pos/transfers` | `pos.manage` / `pos.manage`+`inventory.movement.create` |
| POST | `/pos/transfers/{id}/receive` | `pos.manage` or `inventory.movement.create` |

### Discounts

| Method | Path | Permission |
|---|---|---|
| GET/POST | `/pos/discount-policies` | `pos.manage` |
| PATCH | `/pos/discount-policies/{id}` | `pos.manage` |
| GET/POST | `/pos/discount-requests` | any of sales.create/manage/discount.approve (list); sales.create/manage (create) |
| POST | `/pos/discount-requests/{id}/approve` | `pos.discount.approve` (or manage) |
| POST | `/pos/discount-requests/{id}/reject` | same |
| POST | `/pos/discount-requests/{id}/cancel` | requester/manage |

### Stocktake bridge (`/pos/stocktake/*`)

| Method | Path | Permission |
|---|---|---|
| GET | `/check-catalogue-readiness` | `pos.manage` or `stocktake.request.create` |
| GET | `/fetch-eligibility` | same |
| GET | `/jobs` | same |
| POST | `/commission` | `stocktake.request.create` or `pos.manage` |
| POST | `/{job}/authorize` | `pos.manage` or `stocktake.request.create` |
| POST | `/{job}/decline` | same (+ `reason` ≥3 chars) |
| POST | `/generate-quote/{sale}` | `pos.sales.create` or `pos.manage` — **hook exists (`useGenerateQuoteFromPos`) but no UI consumes it** |

### Activity↔terminal (non-POS-prefixed)

`PUT|DELETE /tenants/{t}/activities/{a}/terminals/{terminal}` — `tenant.update`.

### Payment callback (non-POS-prefixed)

`POST /api/v1/payments/daraja/callback` (unsigned) → routes to `PosMpesaService::handleDarajaCallback` when `CheckoutRequestID` matches a `pos_sale_payments` row.

---

## 8. POS data & business-rule map

### 8.1 Entity relationships

```mermaid
erDiagram
    Tenant ||--o{ PosTerminal : has
    Tenant ||--o{ PosShift : has
    Tenant ||--o{ PosSale : has
    Tenant ||--o{ PosCustomer : has
    Tenant ||--o{ PosSupplier : has
    Tenant ||--o{ PosPurchase : has
    Tenant ||--o{ PosTransfer : has
    Tenant ||--o{ PosReturn : has
    Tenant ||--o{ DiscountPolicy : has
    Tenant ||--o{ PosDiscountRequest : has
    Tenant ||--o{ TenantActivity : has
    Branch ||--o{ PosTerminal : located_at
    Branch ||--o{ PosTransfer : from_to
    PosTerminal ||--o{ PosShift : operates
    PosTerminal ||--o{ PosSale : records
    PosShift ||--o{ PosSale : contains
    PosShift ||--o{ PosReturn : contains
    PosShift ||--o{ PosReceipt : issues
    User ||--o{ PosShift : opens_closes
    User ||--o{ PosSale : sells
    User ||--o{ PosDiscountRequest : requests
    PosCustomer ||--o{ PosSale : buys
    PosSale ||--|| PosReceipt : has
    PosSale ||--o{ PosSaleItem : contains
    PosSale ||--o{ PosSalePayment : paid_by
    PosSale ||--o{ PosReturn : refunded_by
    PosSaleItem ||--o{ PosReturnItem : returned_as
    PosReturn ||--o{ PosReturnItem : contains
    PosReturn ||--|| PosReceipt : refund_receipt
    PosSupplier ||--o{ PosPurchase : supplies
    PosPurchase ||--o{ PosPurchaseItem : contains
    PosTransfer ||--o{ PosTransferItem : contains
    PosDiscountRequest ||--o{ PosSale : applied_to
    DiscountPolicy ||--o{ PosDiscountRequest : governs
    TenantActivity ||--o{ PosSale : scopes
    TenantActivity ||--o{ TenantActivityTerminalAssignment : assigns
    PosTerminal ||--o{ TenantActivityTerminalAssignment : assigned
    PosSaleItem }o--|| ProductVariant : sells
    PosPurchaseItem }o--|| ProductVariant : receives
    PosTransferItem }o--|| ProductVariant : moves
    PosReturnItem }o--|| ProductVariant : restocks
    PosSaleItem }o--o| InventoryMovement : posts
```

### 8.2 Authoritative calculations (must never move client-side)

| Rule | Location |
|---|---|
| Unit price resolution (`configuredSellingPrice` + option prices) | `PosService::createSale` |
| Line totals, subtotal, tax, discount, grand total | `PosService::createSale` |
| Discount policy caps, approval requirement, 30-min expiry, consume-once | `DiscountService` |
| Payment split validation (exact cents, ≥2 methods, cash coverage) | `PosService::resolveSalePayments` |
| Cash tender/change math | `resolveSalePayments` |
| Shift expected cash & variance | `PosService::closeShift` / `cashReconciliation` |
| Return qty ≤ unreturned, prorated tax, sale status flip | `PosService::createReturn` |
| Inventory movement posting + balance updates | `PosService::recordMovement` |
| Activity resolution & catalogue availability | `ActivityContextResolver`, `PosService::searchProducts/createSale` |
| Terminal profile required context | `PosProfileRegistry::validateSaleContext` |
| M-Pesa tender confirmation | `PosMpesaService::handleDarajaCallback` |
| Idempotent sale/shift creation | `PosService` (`Idempotency-Key` + `request_hash` sha256) |

**Frontend-computed (display only):** cart subtotal/tax/discount/total previews, change preview, mixed-payment sum check, discount staleness signature. These are *hints*; server recomputes everything.

---

## 9. Terminal & hardware architecture

| Concern | Implementation |
|---|---|
| Barcode scanner | Keyboard-wedge input → `PosSearchBox`/barcode dialog; no SDK |
| Receipt printer | Browser `window.print()` on generated HTML, or Electron `desktop:print` IPC (`webContents.print`); printer selection = OS dialog |
| Cash drawer | **Not implemented** — no kick command |
| Customer display | Not implemented |
| Device identity | `device_id` free-text on terminal + Electron `installation_id` (`device-identity.cjs`) + `/desktop-devices/telemetry` + platform revoke list |
| Offline | **Not implemented** — online-only checkout; localStorage only preserves cart/held drafts |
| Keyboard | `posKeyboard.ts` F-key map + `PosNumPad` for touch cash entry |

---

## 10. Database map (POS tables)

| Table | Migration | Purpose |
|---|---|---|
| `pos_terminals` | `2026_11_14_000000_create_pos_tables` | tills; +profile cols (`2026_11_22_000002`) |
| `pos_shifts` | same | open/close/reconcile, floats, idempotency key+hash |
| `pos_customers` | same | loyalty_id, active flag |
| `pos_sales` | same | header: status, totals, payment_method, tendered/change, receipt_number, profile_context, activity_id, discount_request_id |
| `pos_sale_items` | same | lines; +options (`2026_11_24_000000`) |
| `pos_receipts` | same | `type` sale/refund, JSON `content` snapshot, `printed` flag |
| `pos_suppliers`, `pos_purchases`, `pos_purchase_items` | same | procurement |
| `pos_returns`, `pos_return_items` | `2026_11_15_190000_create_pos_extended_tables` | refunds |
| `pos_transfers`, `pos_transfer_items` | same | branch transfers, `in_transit`→`received` |
| `pos_sale_payments` | `2026_11_19_000000` | tender lines; +provider/provider_reference/status/phone (`2026_12_05_000000`) for STK |
| `discount_policies`, `pos_discount_requests` | pos migrations | discount governance |
| `tenant_activity_terminal_assignments` | `2026_12_04_000100_add_activity_scope_to_catalogue_and_pos` | activity scoping |
| `tenant_activities`, `industry_categories`, `industry_taxonomy_versions` | taxonomy migrations | industry profiles |
| `inventory_movements`, `inventory_movement_lines`, `inventory_balances`, `stock_locations` | inventory migrations | stock effects |
| `stocktake_jobs` (+`pos_commissioned`, `pos_vendor_reference`) | `2026_11_14_000001_add_pos_stocktake_integration` | POS-commissioned stocktakes |

Sale statuses observed: `completed` → `partially_returned` → `returned` (no void/cancel path implemented). Purchase status `received` default (`ordered|received|cancelled` allowed). Transfer `in_transit|received`.

---

## 11. Permission & role matrix (POS)

See §5.4. Summary: cashier = sell + shift + refund + view; manager adds terminal/config/discount-approval/stocktake; `pos.discount.approve` can be granted standalone. All checks server-side via `hasPermission`/`assertAnyCan`; UI hides/shows controls by `user.permissions` but **the API is the enforcement point**.

---

## 12. Payment & inventory flow

```mermaid
sequenceDiagram
    participant UI as PosTerminalPage
    participant API as PosController
    participant Svc as PosService
    participant DB as DB transaction
    participant Mpesa as PosMpesaService
    participant Daraja as Daraja API

    UI->>API: POST /pos/sales (Idempotency-Key)
    API->>Svc: createSale(tenant, data, user, key)
    Svc->>DB: BEGIN; resolve activity/profile/shift(lock)
    Svc->>DB: rebuild lines server-side, totals, discount apply
    Svc->>DB: resolveSalePayments (cash/mpesa/card/mixed)
    Svc->>DB: insert pos_sales/items/payments
    Svc->>DB: recordMovement per line (negative qty)
    Svc->>DB: consume discount request, create pos_receipts
    DB-->>Svc: COMMIT
    Svc->>Mpesa: pushForSale (post-commit, mpesa tenders)
    Mpesa->>Daraja: STK push
    UI-->>UI: lastSale banner + printReceipt
    Daraja-->>API: stkCallback (async)
    API->>Mpesa: handleDarajaCallback
    Mpesa->>DB: tender status pending→confirmed|failed
```

---

## 13. Presentation vs functional layer — redesign boundaries

### 13.A Presentation layer (safe to redesign)

- `PosTerminalPage.tsx` layout, spacing, colour classes (`slate-*`/`amber-*` utilities), grid arrangement, cart panel presentation, product card markup, dialogs' internal layout, empty/loading/error states, typography.
- `PosTerminalsPage`, `PosShiftsPage`, `PosStocktakePage`, `PosBackOfficePage`, `PosDiscountDialog`, `PosDiscountsPanel` — same treatment; these use the shared `ws-*` design system already.
- `styles.css` `.pos-kiosk-page` token overrides (the POS already re-skins `ws-*` variables locally — extend this pattern).
- `posKeyboard.ts` shortcut *labels/help UI* (keep the action model, may restyle the help dialog).
- Receipt HTML template inside `printReceipt` (presentation of the printed receipt; keep data fields).
- Responsive breakpoints (`lg:grid-cols-[minmax(0,1fr)_400px]`, `sm:` variants).

### 13.B Functional layer (must not change)

- `src/lib/api/pos.ts` + `src/lib/api/posStocktake.ts` — **the API contract** (endpoints, zod schemas, field names).
- `src/lib/pos/hooks.ts`, `src/lib/posStocktake/hooks.ts` — query keys, mutations, invalidation (may be re-wired internally but must call the same endpoints with the same payloads).
- Cart→checkout payload shape (`CreateSaleInput`), `Idempotency-Key` generation, localStorage keys (`brathamatu.pos.cart.*`, `brathamatu.pos.held.*`) — changing keys orphans in-progress carts.
- `posKeyboard.ts` action semantics (tests exist).
- Payment method values, mixed-payment rules, M-Pesa phone field behaviour.
- Discount request/approval flow and cart-signature staleness logic.
- Permission checks (`canSell`, `canManagePos`, `canApprove`…) gating *visibility* — server still enforces.
- `profile_context`/`order_type` handling per industry profile.
- Print pipeline contract (sale object → printable receipt; Electron `desktop:print` detection).

### 13.C Shared components requiring caution

| Component | Risk |
|---|---|
| `components/ui/*` (Dialog, Select, Field, Button, Table, Card, Badge, Alert, PageHeader, StatCard) | Used by **all** workspace pages — restyle via POS-scoped wrappers/classes, never edit globally |
| `ProductImage` | Shared catalogue component — keep API stable |
| `AppShell` / `AppShellNavigationMenu` | POS nav injection logic; immersive mode prop affects whole shell |
| `useCurrentUser`, `useTenants`, `useTenantActivities`, `useAssignActivityTerminal` (`lib/auth/hooks`) | Shared auth/tenant hooks — do not change signatures |
| `useNotifications` (`lib/reporting/hooks`) | Shared reporting hook |
| `fetchTenantBranding`, `industryTaxonomySchema` | Shared settings/taxonomy |
| `requireAuth`, `RequireTenant`, route guard pattern | Auth architecture |

---

## 14. Existing visual design audit

- **Terminal (`/pos`):** custom slate/amber utility-class design inside `.pos-kiosk-page` token overrides (`styles.css` ~line 406). Three-region layout: header bar → toolbar (terminal/activity/order-type/shift pill/links) → `lg:` two-column grid (catalogue left ~flex-1, cart right fixed 400px). Mobile stacks cart below catalogue. Dense, utilitarian; consistent `rounded-lg/xl`, `border-slate-200`, `text-[10px]–text-sm` scale.
- **Back-office pages:** standard `ws-*` workspace design (`Card`, `Table`, `Field`, `Select`, `Badge`, `PageHeader`) — visually consistent with the rest of the app, *not* with the terminal's bespoke look. This split personality is the biggest UX inconsistency.
- **Dead/orphan UI:** `PosOverviewPage` (unrouted), `usePosSale`, `useCatalogueReadiness`, `useGenerateQuoteFromPos` (unused hooks), `pos.catalogue.sort_mode` + `tax.rate` config (unconsumed), `offline.pos` capability (no offline impl).
- **Responsive:** terminal is genuinely responsive (`grid-cols-1` → `lg:` split, `sm:` paddings); back-office uses `lg:grid-cols-12` splits. No dedicated tablet layout — relies on the same breakpoints.
- **Accessibility:** decent baseline — `aria-label`s on icon buttons, `role=tablist/tab`, `aria-pressed` on order-type buttons, `role=alert` on errors, keyboard shortcut system, focus-visible outlines. Cart quantity steppers and product cards are `<button>`s.
- **No screenshots captured:** no dev server was running during the audit (nothing listening on :5173/:8000/:3000). Visual findings are from code inspection; Phase-6 screenshot capture remains outstanding if a running environment is provided.

---

## 15. Risks & dependencies

1. **`PosTerminalPage.tsx` is a 3,197-line god-component** — highest-risk file; any redesign should extract subcomponents *without* changing state ownership or payload logic.
2. **Tax is effectively unimplemented** — `tax_amount` sent as `0`; `tax.rate` config unconsumed. Decide whether the redesign must surface tax UI (functional gap, not just visual).
3. **`pos.catalogue.sort_mode` config is dead** — if the redesign adds sorting UI it needs backend wiring first.
4. **No offline POS** despite `offline.pos` capability flag — do not design offline UI promises.
5. **No stock-sufficiency check** — overselling is possible; UI should not imply stock validation unless backend adds it.
6. **Mixed payments & M-Pesa pending states** are subtle — preserve the exact payload shapes and status rendering.
7. **Activity resolution can hard-block checkout** (multi-assignment without selection, unassigned terminal) — the activity picker UI must stay discoverable.
8. **Idempotency keys** must remain unique per logical attempt — naive retry-safe redesigns could double-charge.
9. **localStorage keys** are a silent contract with in-progress carts.
10. **Electron print path** must keep working (`window.electron?.print` detection).
11. **Dead code** (`PosOverviewPage`, unused hooks) — safe to ignore or remove in a separate cleanup; do not route it accidentally.

---

## 16. Recommended redesign implementation sequence

1. **Foundation:** introduce POS-scoped design tokens (extend `.pos-kiosk-page` pattern or a `pos-*` token set); audit `components/ui` usage and create POS-local wrappers where needed.
2. **Extract, don't rewrite:** split `PosTerminalPage` into `TerminalHeader`, `CataloguePane` (search/categories/grid), `CartPanel`, `CheckoutPanel`, `PosDialogs` — pure refactor, zero behaviour change, keep all hooks/state in a parent or context.
3. **Visual pass on terminal:** restyle product cards, cart lines, totals block, payment selector, dialogs — using the existing slate/amber→new-palette mapping.
4. **Back-office & admin pages:** apply the workspace `ws-*` system consistently (they already share it — mainly spacing/typography polish).
5. **Receipt template:** restyle `printReceipt` HTML + Electron path verification.
6. **Responsive & a11y pass:** tablet breakpoints, focus order, contrast, keyboard-map help refresh.
7. **Regression checklist:** run `posKeyboard.test.ts`, `PosSearchBox.test.tsx`, POS feature tests; manual script — open shift → sale cash → sale mpesa (pending) → mixed → discount request+approve → hold/resume → return → close+reconcile → print.

---

## Appendix A — Key file paths (quick reference)

- Terminal: `frontend/src/features/pos/PosTerminalPage.tsx`
- API contract: `frontend/src/lib/api/pos.ts`, `frontend/src/lib/api/posStocktake.ts`
- Hooks: `frontend/src/lib/pos/hooks.ts`, `frontend/src/lib/posStocktake/hooks.ts`
- Routes: `frontend/src/routes/pos.tsx`, `frontend/src/routes/pos/*.tsx`, `frontend/src/app/routes.ts` (lines ~84–88)
- Shell/nav: `frontend/src/components/AppShell.tsx` (~lines 286–302)
- Tokens: `frontend/src/styles.css` (`.pos-kiosk-page`, ~line 406)
- Backend routes: `backend/routes/api.php` (~lines 395–475)
- Backend services: `backend/app/Services/Pos/*`, `backend/app/Services/Operations/ActivityContextResolver.php`
- Backend controllers: `backend/app/Http/Controllers/Api/V1/Tenant/Pos*.php`, `MixedActivityController.php`
- Permissions seed: `backend/database/seeders/RbacSeeder.php` (~lines 29, 123–124)
- Config rules: `backend/database/seeders/CapabilityConfigurationSeeder.php` (~lines 76–95)
- Electron: `frontend/electron/{main,preload,device-identity,security}.cjs`

## Appendix B — Audit limitations

- No running dev environment → no screenshots; visual audit is code-derived.
- OpenAPI (`docs/api/openapi.yaml`) documents POS endpoints; controller validation rules in §7 are authoritative where they differ.
- `usePosSale`, `useCatalogueReadiness`, `useGenerateQuoteFromPos`, `PosOverviewPage` verified as unused at audit time.
