# BrathaMatu — Unified Business Operations Workspace

Implementation record for merging the POS workspace and the stocktaking/business
workspace into **one** application shell for `brathamatu_pos` tenants.

Date: 2026-12-06 · Scope: frontend workspace architecture + navigation. No backend
business logic, API contracts, schemas or financial workflows were changed.

---

## 1. Previous vs new architecture

### Before

```
AppShell (sidebar A)                PosWorkspaceShell (sidebar B)
├── /app  Business dashboard        ├── /pos            overview (KPIs)
├── /business/*  stocktaking etc.   ├── /pos/terminal   till (immersive AppShell)
└── /settings                       ├── /pos/stocktaking → TenantStocktakePage
                                    ├── /pos/stocktake   → PosStocktakePage
                                    ├── /pos/catalogue   → CataloguePage (duplicate mount)
                                    ├── /pos/inventory   → InventoryPage (duplicate mount)
                                    ├── /pos/warehouses  → LocationsPage (duplicate mount)
                                    ├── /pos/reports     → ReportsPage (duplicate mount)
                                    ├── /pos/purchases   → PosBackOfficePage (scoped)
                                    ├── /pos/customers   → PosBackOfficePage (scoped)
                                    ├── /pos/back-office → PosBackOfficePage (scoped)
                                    ├── /pos/shifts      → PosShiftsPage
                                    ├── /pos/terminals   → PosTerminalsPage
                                    └── /pos/configuration → PosConfigurationPage
```

Two sidebars, two page compositions for the same underlying pages, and POS-only
tenants still saw the stocktaking-centric "Business" group.

### After

```
AppShell — single sidebar for brathamatu_pos tenants
├── OVERVIEW
│   └── Business dashboard            → /app
├── POINT OF SALE
│   ├── POS Terminal                  → /pos/terminal   (immersive till, unchanged)
│   ├── Sales history                 → /pos/sales      (NEW — PosSalesHistoryPage)
│   ├── Back office                   → /pos/back-office (returns/transfers/discounts tabs)
│   ├── Shifts                        → /pos/shifts
│   └── Terminals                     → /pos/terminals
├── STOCKTAKING
│   ├── Stocktaking jobs              → /business/stocktaking
│   ├── Assignments                   → /business/stocktaking/assignments (NEW)
│   ├── Physical counts               → /business/stocktaking/counts     (NEW)
│   ├── Reviews & approvals           → /business/stocktaking/reviews    (NEW)
│   ├── Commission stock-take         → /pos/stocktake
│   └── Schedules                     → /business/schedules
├── PRODUCTS & INVENTORY
│   ├── Catalogue                     → /business/catalogue
│   ├── Inventory                     → /business/inventory
│   ├── Stock transfers               → /pos/transfers   (NEW route, scoped back-office)
│   ├── Purchases                     → /pos/purchases   (scoped back-office)
│   └── Suppliers                     → /pos/suppliers   (NEW route, scoped back-office)
├── BUSINESS MANAGEMENT
│   ├── Branches, warehouses & locations → /business/locations
│   ├── Team members                  → /business/team
│   └── Customers                     → /pos/customers   (scoped back-office)
├── INTELLIGENCE
│   ├── Reports & analytics           → /business/reports
│   └── Inventory alerts              → /business/inventory/alerts (NEW)
├── CONNECTIONS
│   └── Integrations                  → /business/integrations
├── ADMINISTRATION
│   ├── Business settings             → /settings
│   └── POS configuration             → /pos/configuration
└── ACCOUNT (unchanged)
```

`/pos` now redirects (`beforeLoad` → `redirect({ to: "/app" })`) so the legacy
workspace entry lands on the unified dashboard.

Stocktaking-only tenants (`operating_mode !== 'brathamatu_pos'`) keep the
original flat "Business" section — unchanged except that Inventory alerts,
Assignments, Physical counts and Reviews & approvals were added there too,
since those capabilities belong to the shared stocktaking/inventory domain.

## 2. Route mapping

| URL | Component | Shell |
|---|---|---|
| `/pos` | redirect → `/app` | — |
| `/pos/terminal` | `PosTerminalPage` | `AppShell immersive` (unchanged till) |
| `/pos/sales` | `PosSalesHistoryPage` | `AppShell` — **new** |
| `/pos/stocktake` | `PosStocktakePage` | `AppShell` |
| `/pos/transfers` | `PosBackOfficePage` (`visibleTabs=['transfers']`) | `AppShell` — **new** |
| `/pos/purchases` | `PosBackOfficePage` (`['purchases','suppliers']`) | `AppShell` |
| `/pos/suppliers` | `PosBackOfficePage` (`['suppliers']`) | `AppShell` — **new** |
| `/pos/customers` | `PosBackOfficePage` (`['customers']`) | `AppShell` |
| `/pos/back-office` | `PosBackOfficePage` (all tabs) | `AppShell` |
| `/pos/shifts` | `PosShiftsPage` | `AppShell` |
| `/pos/terminals` | `PosTerminalsPage` | `AppShell` |
| `/pos/configuration` | `PosConfigurationPage` | `AppShell` |
| `/business/stocktaking/assignments` | `StocktakeAssignmentsPage` | `AppShell` — **new** |
| `/business/stocktaking/counts` | `StocktakeCountsPage` | `AppShell` — **new** |
| `/business/stocktaking/reviews` | `StocktakeReviewsPage` | `AppShell` — **new** |
| `/business/inventory/alerts` | `InventoryAlertsPage` | `AppShell` — **new** |
| `/business/stocktaking`, `/business/schedules`, `/business/catalogue`, `/business/inventory`, `/business/locations`, `/business/reports`, `/business/integrations`, `/business/team`, `/settings` | existing pages | `AppShell` (unchanged) |

Removed duplicate mounts: `/pos/stocktaking`, `/pos/catalogue`, `/pos/inventory`,
`/pos/warehouses`, `/pos/reports` — those capabilities are reached through their
canonical `/business/*` routes. `PosWorkspaceShell`, `PosWorkspaceOverviewPage`
and the dead `PosOverviewPage` were deleted; `PosConfigurationPage` moved to
`src/features/pos/PosConfigurationPage.tsx`.

## 3. Pages reused (no duplication)

Every destination renders an existing page component, plus five new pages added
in the follow-up iteration (see
`BRATHAMATU_REMAINING_WORKSPACE_GAPS_IMPLEMENTATION.md`):
`PosSalesHistoryPage`, `InventoryAlertsPage`, `StocktakeAssignmentsPage`,
`StocktakeCountsPage` and `StocktakeReviewsPage`. `PosBackOfficePage` gained
`initialTab` / `visibleTabs` / `title` / `description` props (added in the
previous iteration) so purchases, suppliers, transfers and customers are scoped
views of one page rather than four clones. Catalogue, inventory, stocktaking,
team, locations, reports, integrations and settings are the same components the
stocktaking workspace already used.

## 4. Layout components changed

- `src/components/AppShell.tsx` — `useNavigation()` now emits the grouped
  sections above when `currentTenant.operating_mode === 'brathamatu_pos'`;
  stocktaking-only tenants get the original "Business" group plus the shared
  stocktaking/inventory additions. All items keep their existing permission
  gates (`can`/`canAny`). `Sidebar`, `NavSection`, `NavLink` exports retained.
- `src/lib/stocktake/hooks.ts` — added `useTenantStocktakeJobsByStatuses`, a
  parallel per-status `useQueries` merge used by the three stocktaking
  operations pages.
- `src/lib/inventory/hooks.ts` — `useInventoryBalances` gained an `enabled`
  parameter so the alerts page can run its per-category queries lazily.
- `src/lib/api/pos.ts` — `posSaleSchema` gained optional `activity_name`.
- `src/features/dashboard/DashboardPage.tsx` — POS tenants now see three extra
  stat cards fed by real endpoints: **Sales today** (`usePosSales` filtered to
  today, summed `total_amount`), **Open shifts** (`usePosShifts`, `status==='open'`),
  and an **Open till** quick link to `/pos/terminal`.
- `src/features/tenant/TeamPage.tsx` — fixed a pre-existing crash
  (`Cannot access 'view' before initialization`): the `view` state was declared
  after `useMemberDirectory` consumed it. Declaration moved above the hook.

## 5. Entitlement handling

Unchanged from the previous iteration — enforcement stays in the backend:

- `pos.sales` implies `stocktaking.core` via the seeded `includes` capability
  relation (`EntitlementService::isGrantedForTenant` resolves it recursively).
- `grantCoreBundle` grants `pos.sales` only for POS-mode tenants / `pos` module
  requests; `stocktaking.core` remains the baseline for everyone.
- `syncPosSalesEntitlement` runs on tenant operating-mode/module updates.
- Frontend nav visibility is a convenience only; every `/pos/*` and
  `/business/*` API call is still gated server-side by `entitlement:*` and
  per-action permission checks.

## 6. POS terminal preservation

`PosTerminalPage.tsx` is untouched: cart/held sales, search, barcode, payments
and M-Pesa, discounts and approvals, shifts, keyboard shortcuts, receipts,
Electron printing, idempotency and permissions all preserved. The till still
renders inside `<AppShell immersive>`; its **Exit** button links to `/app`,
which is now the unified workspace dashboard — entry and exit verified live.

## 7. Stocktaking integration

Stocktaking keeps its canonical `/business/*` routes (jobs, job detail, review,
new request, schedules). `/pos/stocktake` remains the POS-side commissioning
page. No second catalogue, inventory store or stock-adjustment path was
introduced — all writes still flow through `PosStocktakeService` and the count
engine.

## 8. Tests and results

Backend (previous iteration, still valid — no backend changes this round):
`PosWorkspaceEntitlementTest` 6/6, plus Pos/Stocktake/Registration regression
suites green.

Frontend:

- `src/test/app-routing.test.tsx` — updated POS route list plus a
  `/pos` → `/app` redirect assertion; extended again for the five new routes.
  **7/7 pass.**
- Full suite: **15 files / 44 tests pass** (`vitest run src/test`).
- `tsc --noEmit` — clean except one pre-existing issue unrelated to this work
  (`scanner.ts` `BarcodeDetector` type).
- `npm run build` — production build succeeds.
- ESLint/Prettier — clean on all touched files.
- Live Playwright verification (Chromium, `owner@demosupermarket.test` /
  `owner@demopharmacy.test`):
  - POS tenant `/app` renders all 8 nav groups and 24 items; dashboard shows
    Sales today / Open shifts / Open till widgets backed by live API data.
  - `/pos` redirects to `/app`.
  - All `/pos/*` destinations (now including `/pos/sales`) and all
    `/business/*` destinations (now including the three stocktaking operations
    pages and inventory alerts) load inside the same sidebar with no crashes;
    active-state highlighting works.
  - Terminal Exit returns to `/app`.
  - Stocktaking-only tenant (Demo Pharmacy): no Point-of-sale group,
    `/pos/sales` is blocked server-side (POS API 403), stocktaking nav intact.
  - Mobile viewport (390px): collapsible nav renders with burger toggle.

## 9. Remaining gaps

The gaps listed here were closed in the follow-up iteration — see
`BRATHAMATU_REMAINING_WORKSPACE_GAPS_IMPLEMENTATION.md` for details:

- ~~Sales & transactions has no dedicated list page~~ → `/pos/sales`
  (`PosSalesHistoryPage`).
- ~~Inventory alerts~~ → `/business/inventory/alerts`
  (`InventoryAlertsPage`), backed by the existing `inventory/balances`
  filters (`stock_status`, `stock_alert`, `expiry`, `expires_from/to`).
- ~~Assignments / counts / reviews as standalone routes~~ →
  `/business/stocktaking/{assignments,counts,reviews}`.

Still open:

- The till remains immersive by design (full-screen kiosk layout); the unified
  shell frames everything around it.
- Sales-history search/payment-method/cashier filters are applied client-side
  because the existing `GET /pos/sales` endpoint only accepts
  `status`/`terminal_id`/`activity_id`/`from`/`to`. Server-side support for the
  remaining filters would be a small, additive backend change.
- The stocktaking operations pages show the first page of each relevant job
  status (merged client-side); there is no cross-status server-side feed.
- `PosBackOfficePage` and `DashboardPage` contain prettier-only formatting
  churn from earlier.
