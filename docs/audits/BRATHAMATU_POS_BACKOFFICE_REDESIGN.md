# POS Back Office Redesign & Operational Page Separation

## 1. Original Back Office structure

`PosBackOfficePage.tsx` was a single component rendering six tabs —
Customers, Suppliers, Purchases, Returns, Transfers, Discounts — each a
side-by-side "create form + full directory table" panel. The same component
was reused by four thin route wrappers (`/pos/customers`, `/pos/suppliers`,
`/pos/purchases`, `/pos/transfers`) that filtered `visibleTabs` to one module,
so the "dedicated" pages were just the same tab UI with a different title.
Returns had no dedicated destination at all.

## 2. Module separation map

| Module | Canonical route | Sidebar destination | Decision |
|---|---|---|---|
| Customers | `/pos/customers` | Business management → Customers | Dedicated premium page |
| Suppliers | `/pos/suppliers` | Products & inventory → Suppliers | Dedicated premium page |
| Purchases | `/pos/purchases` | Products & inventory → Purchases | Dedicated premium page |
| Transfers | `/pos/transfers` | Products & inventory → Stock transfers | Dedicated premium page |
| Returns | — (none) | — | Remains a Back Office operational workflow (return/refund is a till operation; no sidebar destination exists) |
| Discounts | `/pos/back-office` (Discounts & approvals panel) | Back office | Remains in Back Office — policy admin + approval queue; the cashier request workflow stays in the POS terminal and is governed by `DiscountService` (one-discount-per-shift rule untouched) |

No routes, API endpoints, hooks or business logic were removed. The four
module routes keep their URLs; only their rendered component changed.

## 3. Dedicated landing pages (new files)

All four follow one pattern: `PageHeader` → `StatCard` row (real aggregates
computed from the existing list endpoints) → directory `Card` with working
search/filter → action `Card` with the shared create form.

- `src/features/pos/PosCustomersPage.tsx` — total/active/last-30-days stats,
  server-side search (`usePosCustomers(tenantId, search)` with 300 ms
  debounce), directory sorted newest-first, Add customer form, permission
  gate `pos.sales.create | pos.manage`.
- `src/features/pos/PosSuppliersPage.tsx` — total/active/with-contact stats,
  client-side search across name/contact/phone/email, directory with tax PIN
  and added date, Add supplier form (now also captures `contact_person`,
  already supported by `createSupplierInputSchema`), gate `pos.manage`.
- `src/features/pos/PosPurchasesPage.tsx` — total/received/purchase-value
  stats (sums `total_amount`, excludes cancelled), status filter + search,
  supplier/user/total/date columns, Record purchase form, gate `pos.manage`.
- `src/features/pos/PosTransfersPage.tsx` — total/in-transit/received stats,
  search, route/status/items columns, Receive action for `in_transit`
  transfers, New transfer form, gate `pos.manage | inventory.movement.create`.

Each page shows a permission `EmptyState` and skips its queries when the user
lacks the backend-required permission (backend `assertAnyCan` remains
authoritative regardless).

## 4. Back Office command centre

`PosBackOfficePage.tsx` rewritten:

- Header: "POS Back Office" + "Manage essential sales operations and
  supporting activities without leaving your POS workspace."
- **Quick actions** — Radix `Accordion` (`type="single" collapsible`, fully
  keyboard accessible, `tw-animate-css` height animation), all panels
  collapsed on load. Each row: `IconTile` + title + description + chevron.
  - New customer (`pos.sales.create | pos.manage`)
  - New supplier (`pos.manage`)
  - Record purchase (`pos.manage`)
  - Process return (`pos.refund.create | pos.manage`) — form plus a "Recent
    returns" table, since returns have no dedicated page
  - New transfer (`pos.manage | inventory.movement.create`)
  - Discounts & approvals (`pos.sales.create | pos.manage |
    pos.discount.approve`) — embeds the existing `PosDiscountsPanel`
- **Operational modules** — link cards to the four dedicated pages.
- Success: page-level success `Alert` + panel auto-collapses + React Query
  invalidation refreshes directories. Errors stay inline in the panel.
  Cancel button collapses without submitting.

## 5. Shared quick-action components

New `src/features/pos/posQuickActions.tsx` exports `NewCustomerForm`,
`NewSupplierForm`, `RecordPurchaseForm`, `ProcessReturnForm`,
`NewTransferForm` — the exact validation/mutation logic lifted from the old
panels, plus `onSuccess`/`onCancel` callbacks, `name` attributes on every
field (fixes label↔control association for a11y and testing), placeholders,
and two-column responsive layouts. Both Back Office and the dedicated pages
consume the same components — no duplicated forms.

## 6. Permissions

- Sidebar visibility unchanged.
- Page-level gates now match the **backend** requirements discovered in
  `PosController` (`suppliers`/`purchases`/`storePurchase` require
  `pos.manage`; `returns` require `pos.refund.create | pos.manage`;
  `transfers` require `pos.manage | inventory.movement.create`; customers
  require `pos.sales.create | pos.manage`). Users without permission see an
  explanatory empty state instead of a wall of 403s.
- Note (pre-existing): the sidebar shows Suppliers/Purchases links to
  `pos.sales.create` users, but the backend requires `pos.manage` — those
  users now see the "No access" state rather than broken tables.

## 7. APIs reused (no new endpoints)

`GET/POST /pos/customers` (incl. `?search=`), `/pos/suppliers`,
`/pos/purchases`, `/pos/returns`, `/pos/transfers`,
`/pos/transfers/{id}/receive`, `/pos/sales`, `/pos/discount-*` — all via the
existing `src/lib/api/pos.ts` functions and `src/lib/pos/hooks.ts` hooks.
Zero backend changes.

## 8. Tests executed

- New `src/test/PosBackOfficePage.test.tsx` — **3/3 pass**: header +
  collapsed panels + module links; expand → submit → collapse + success
  notice; cancel collapses without submitting.
- `src/test/app-routing.test.tsx` + `PosDiscountDialog.test.tsx` — 9/9 pass.
- Full `npm test` — all files pass; a concurrent `vite build` caused vitest
  worker-startup timeouts in unrelated suites (WorkerOperations,
  WorkforceAssignments, Locations, AcceptInvitation, FinanceWorkspace), all
  of which pass when rerun without the build — environment flake, not a
  regression.
- `tsc --noEmit` — clean for all touched files (one pre-existing unrelated
  error: `BarcodeDetector` in `src/lib/hardware/scanner.ts`).
- `npm run build` — green.

## 9. Remaining limitations

- Customer purchase history / outstanding supplier balances are not
  available from existing POS endpoints, so those metrics were omitted
  rather than invented (per spec). A per-customer sales endpoint would be
  needed to add them.
- Lists are fetched whole and filtered/paginated client-side, matching the
  existing API contract (no pagination params on these endpoints).
- Radix `Accordion.Content` unmounts while collapsed, so panel queries
  (e.g. `PosDiscountsPanel`, product/branch lists) only fire after a panel
  is opened — no wasted requests on page load. A side effect is that
  collapsing a panel discards in-progress form input, which matches the
  "collapse = abandon" convention; successful submissions reset anyway.
- Returns remain Back Office-only by design; if a Returns destination is
  wanted later it can reuse `ProcessReturnForm` + the returns table.
