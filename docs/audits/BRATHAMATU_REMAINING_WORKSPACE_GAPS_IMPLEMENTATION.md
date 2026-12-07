# BrathaMatu — Remaining Unified Workspace Gaps: Implementation

Follow-up implementation record for the gaps listed in
`BRATHAMATU_UNIFIED_WORKSPACE_IMPLEMENTATION.md` §9. This round added the five
genuinely missing operational destinations using **existing backend APIs only**.

Date: 2026-12-06 · Scope: frontend pages, routes, navigation, two small hook
extensions. **No backend controllers, routes, models, migrations or business
rules were changed. No new API endpoints were created.**

---

## 1. What was implemented

| Gap from §9 | Resolution |
|---|---|
| No dedicated sales-history page | `/pos/sales` → `PosSalesHistoryPage` |
| No inventory-alerts destination | `/business/inventory/alerts` → `InventoryAlertsPage` |
| Assignments only reachable via job detail | `/business/stocktaking/assignments` → `StocktakeAssignmentsPage` |
| Physical counts only reachable via job detail | `/business/stocktaking/counts` → `StocktakeCountsPage` |
| Reviews only reachable via job detail | `/business/stocktaking/reviews` → `StocktakeReviewsPage` |

## 2. Files created

Frontend pages:

- `src/features/pos/PosSalesHistoryPage.tsx`
- `src/features/inventory/InventoryAlertsPage.tsx`
- `src/features/stocktake/StocktakeAssignmentsPage.tsx`
- `src/features/stocktake/StocktakeCountsPage.tsx`
- `src/features/stocktake/StocktakeReviewsPage.tsx`

Route files (all `ssr: false`, `beforeLoad: requireAuth`, `AppShell` +
`RequireTenant` — identical guard pattern to every sibling route):

- `src/routes/pos/sales.tsx`
- `src/routes/business/inventory/alerts.tsx`
- `src/routes/business/stocktaking/assignments.tsx`
- `src/routes/business/stocktaking/counts.tsx`
- `src/routes/business/stocktaking/reviews.tsx`

## 3. Files modified

- `src/components/AppShell.tsx` — added nav items to both tenant variants:
  - POS tenants: "Sales history" under Point of sale (`can("pos.sales.create")`);
    "Assignments", "Physical counts" under Stocktaking
    (`TENANT_STOCKTAKE_VIEW_PERMISSIONS`); "Reviews & approvals" gated by
    `stocktake.results.review|results.accept|dispute.create|count.recount.request`;
    "Inventory alerts" under Intelligence (`can("inventory.view")`).
  - Stocktaking-only tenants: same four stocktaking/inventory additions inside
    the flat "Business" group (no POS items added — entitlement split preserved).
- `src/app/routes.ts` — registered the five new routes.
- `src/lib/stocktake/hooks.ts` — added `useTenantStocktakeJobsByStatuses`:
  parallel `useQueries` over `fetchTenantJobs({status})`, merged and sorted by
  `updated_at`. Used by all three stocktaking operations pages.
- `src/lib/inventory/hooks.ts` — `useInventoryBalances` gained an `enabled`
  parameter (default `true`) so the alerts page enables only the category
  queries that are actually needed.
- `src/lib/api/pos.ts` — `posSaleSchema` gained optional `activity_name`
  (nullable string; the backend may not return it yet — field is optional).
- `src/test/app-routing.test.tsx` — route list extended with the five new
  paths.
- `src/routeTree.gen.ts` — regenerated via the TanStack Router generator.
- `docs/audits/BRATHAMATU_UNIFIED_WORKSPACE_IMPLEMENTATION.md` — nav tree,
  route mapping and gap list updated.

## 4. Existing APIs reused (no new endpoints)

**Sales history**

- `GET /tenants/{t}/pos/sales` — server-side filters actually sent:
  `status`, `terminal_id`, `from`, `to` (the endpoint also accepts
  `activity_id`, unused by the UI).
- `GET /tenants/{t}/pos/sales/{sale}` — detail dialog (items, payments,
  totals, receipt, discount reason/notes).
- `GET /tenants/{t}/pos/returns` — linked returns shown in the detail dialog.
- `GET /tenants/{t}/pos/terminals` — terminal filter options.

Client-side-only filters (search text, payment method, cashier) are applied
over the fetched page because the existing endpoint does not accept those
parameters — see §8 limitations.

**Inventory alerts**

- `GET /tenants/{t}/inventory/balances` — server-side filters used:
  `search`, `branch`, `warehouse`, `stock_location`, `stock_status=out_of_stock`,
  `stock_alert=low`, `expiry=expired|expiring_soon`, `expires_from`,
  `expires_to`, `page`. All are validated in `InventoryController::balances`.
- Branch/warehouse/location filter options come from the existing
  `useBranches` / `useWarehouses` / `useStockLocations` hooks.

Alert categories are derived only from real balance fields:
`available_quantity <= 0` → out of stock; `quantity <= reorder_level` → low
stock / reorder; `expires_on` within 30 days → expiring soon; `expires_on` in
the past → expired. No expiry category is shown for products without expiry
data.

**Stocktaking operations**

- `GET /tenants/{t}/stocktake-jobs?status=…` (existing `fetchTenantJobs` /
  `TenantJobFilters`) — each page queries the statuses relevant to its
  workflow stage (all values verified against `StocktakeWorkflow::STATUSES`).
- `fetchTenantJobOperations` — crew, progress, procedure, attendance
  (assignments page).
- `fetchTenantJobCounts` — count sessions, entries, exceptions, submission
  status (counts page).
- `getTenantReview` — published review summary, disputes, reconciliation,
  review-window expiry (reviews page).

## 5. Routes added

| URL | Component | Nav group |
|---|---|---|
| `/pos/sales` | `PosSalesHistoryPage` | Point of sale |
| `/business/inventory/alerts` | `InventoryAlertsPage` | Intelligence (POS tenants) / Business (stocktaking-only) |
| `/business/stocktaking/assignments` | `StocktakeAssignmentsPage` | Stocktaking |
| `/business/stocktaking/counts` | `StocktakeCountsPage` | Stocktaking |
| `/business/stocktaking/reviews` | `StocktakeReviewsPage` | Stocktaking |

All render inside the single `AppShell`; the POS terminal remains immersive;
platform administration is untouched.

## 6. Permissions and entitlements

- Nav items reuse the existing permission gates — hiding is not the security
  boundary.
- `/pos/sales` sits behind the same `entitlement:pos.sales` middleware group
  as every other POS endpoint; `PosController::sales` additionally requires
  `pos.sales.create`. Verified live: the stocktaking-only demo tenant receives
  a server-side rejection on `/pos/sales`.
- Stocktaking pages reuse the tenant job endpoints, which enforce
  tenant scoping and per-endpoint permissions; the pages additionally gate
  detail queries on the same permission sets the job-detail pages use
  (`stocktake.count.view`, `stocktake.results.review`, operations view
  permissions, etc.) and render an explicit info alert when the role lacks
  them.
- Reviews page links out to the existing `/business/stocktaking/$jobId/review`
  page for accept/correction/recount/dispute actions — no platform-operator
  or payout actions were added or exposed to tenant reviewers. Stock-taker
  restricted workflows are unchanged (counts page is read-only monitoring and
  states that blind-count expected quantities stay hidden).
- No tenant-isolation, branch-scoping or permission code was modified.

## 7. Database changes

None. No migrations, seeders or schema changes.

## 8. Tests executed and results

- `vitest run src/test` — **15 files / 44 tests, all pass**
  (includes updated `app-routing.test.tsx`, 7/7).
- `tsc --noEmit` — clean except one pre-existing unrelated error
  (`src/lib/hardware/scanner.ts` `BarcodeDetector` type).
- `npm run build` — production build succeeds.
- ESLint + Prettier on all touched files — clean (untouched legacy route files
  retain pre-existing prettier violations).
- Live Playwright verification (Chromium, `owner@demosupermarket.test`):
  - `/pos/sales` renders filters (status, terminal, payment, cashier, dates),
    empty state and full sidebar; demo tenant currently has 0 sales so the
    list shows the empty state — the endpoint contract is exercised by the
    existing POS test suite.
  - `/business/inventory/alerts`, `/business/stocktaking/assignments`,
    `/counts`, `/reviews` all render with real headers, filters and empty
    states; no error alerts.
  - Sidebar contains all new items with correct hrefs.
  - Stocktaking-only tenant blocked from `/pos/sales` (server-side).

## 9. Known limitations / remaining gaps

- **Sales-history filters**: search, payment-method and cashier filtering are
  client-side over the returned list because `GET /pos/sales` does not accept
  those parameters. Server-side support would be a small additive backend
  change (out of scope — no API changes were permitted this round).
- **Sales pagination**: the endpoint returns an array (no pagination
  envelope); the page paginates client-side at 15 rows.
- **Stocktaking operations pages** fetch the first page per relevant status
  and merge client-side (max 20 detail jobs loaded). A dedicated
  cross-status aggregate endpoint does not exist; none was invented.
- **Assignments page** shows jobs in execution-stage statuses; assignment
  *creation/reassignment* remains on the job detail page where the existing
  workflows live — the new page is a monitoring/entry point, not a duplicate
  of the assignment workflow.
- **Counts page** is read-only monitoring; quantity entry stays in the
  stock-taker's restricted workspace.
- **Reviews page** is a triage/monitoring view; all review actions stay on
  the existing per-job review page to preserve the separation of
  responsibilities.
- The demo dataset has no POS sales, so the sales table's populated state was
  verified by code path and existing API tests rather than live rows.
