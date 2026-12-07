# BrathaMatu — Full-System Integration, Security, Data Integrity & Regression Audit

Read-only audit of the existing Laravel 13 + React/TanStack SaaS. No code,
schema, contract or data was modified. Findings are classified
CRITICAL / HIGH / MEDIUM / LOW / INFORMATIONAL with file-level evidence.

Audit date: 2026-12-06 · Auditor scope: full repository
(`backend/`, `frontend/`, `docs/`, `electron/`).

---

## 1. Executive summary

BrathaMatu is a mature, well-architected multi-tenant SaaS. The foundations are
strong: consistent `ChecksTenantAccess` authorization, an explicit
`includes`-aware entitlement engine, transactional POS sale creation with
idempotency keys, a rigorous stocktake state machine, sandbox-gated payment
simulation, workforce ownership checks on every count endpoint, and a clean
unified frontend workspace.

The audit confirmed **1 CRITICAL** issue (live secrets committed to git),
**7 HIGH** issues (branch-scope enforcement gap, cross-tenant IDOR surface in
POS lookups, TenantContext/route-tenant disconnect, unapproved line-discount
bypass, stock overselling/lost-update, broken live M-Pesa settlement for
stocktake payments, spoofable POS M-Pesa callbacks), and a set of MEDIUM/LOW
items around pagination completeness, shift-close racing, float money math and
test-infrastructure drift.

Nothing here requires rebuilding. All findings have bounded corrections.

## 2. Actual architecture map

```
Browser / Electron shell (TanStack Start SPA, React Query)
        │  Bearer token + X-Tenant-Id header
        ▼
Laravel 13 API  (/api/v1)
  auth:sanctum → password.changed → throttle → EnsureActiveDesktopDevice
  Route groups:
    public/*            registration, domains, forms, desktop releases, PWA
    auth/*              login/logout/register/google/forgot+reset password
    payments/*          provider callbacks (sandbox HMAC / Daraja stkCallback)
    tenants/{uuid}/…    ENTITLEMENT + PERMISSION gated tenant APIs
        entitlement:<capability>   EnsureCapabilityEntitlement
        permission:<slug|slug>     EnsurePermission  → User::hasPermission
        controller assertCan/assertAnyCan            → isMemberOf + hasPermission
    workforce/*         EnsureWorkforceRole + assignment ownership checks
    platform/*          EnsurePlatformRole + platform permissions
        │
        ▼
Services layer (Pos, Stocktake, Count, Review, Payments, Finance,
Catalogue, Inventory, Tenancy, Capabilities, Workforce, Integrations…)
        │
        ▼
MySQL · Redis (predis) · public disk (product/branding images)
Queue: ProcessCatalogueImport, SyncMarketing{Google,Meta}
```

Frontend: file-based TanStack Router (`src/app/routes.ts` virtual config →
`routeTree.gen.ts`), `AppShell` single-sidebar workspace, React Query hooks in
`src/lib/**`, zod-validated API client (`src/lib/api/client.ts`).

## 3. Module-by-module audit

### 3.1 Authentication & sessions — PASS (with notes)

- Sanctum bearer tokens; `password.changed` middleware forces reset flow;
  throttled login/registration/OTP endpoints (`throttle:login`, `:10,1`, `:5,1`).
- Google OAuth exchange endpoint exists (`auth/google/exchange`).
- Desktop tokens (`brathamatu-desktop:{installationId}`) are revoked
  server-side by `EnsureActiveDesktopDevice` — verified.
- NOTE: `backend/.env` is committed to git with populated secrets — see SEC-001.

### 3.2 Multi-tenancy — PARTIAL (see SEC-002/003/004)

- `TenantContext` resolves tenant from `X-Tenant-Id` header, tenant host/slug,
  or single-membership fallback — **never from the `{tenant:uuid}` route
  parameter**.
- `BelongsToTenant` global scope applies `tenant_id = context` **only when
  context resolves**; it silently disables otherwise.
- Controllers compensate with explicit `->where('tenant_id', $tenant->id)` and
  `assertBelongsToTenant()` — verified across Pos, Stocktake, Review, Count,
  Inventory, Report controllers. Cross-tenant reads via normal endpoints are
  blocked.
- Residual risk: lookups relying on the global scope or lacking explicit
  tenant filters (`PosService::resolveBatchId`, `resolveCustomerId`) are
  exploitable when context is null — see SEC-003.

### 3.3 Roles & permissions — PASS

- Platform roles are global (`user_roles.tenant_id IS NULL`, `scope=platform`);
  tenant roles are tenant-pivoted; workforce roles are a separate scope gated
  by `EnsureWorkforceRole`.
- `User::hasPermission` grants everything to platform admins; permission
  overrides support grant/deny per tenant.
- Member lifecycle verified: cannot archive/remove self; financial-history
  guard blocks hard removal; archive wipes roles+scopes+overrides inside a
  transaction and snapshots them for audit; **restore deliberately does not
  re-grant permissions** — correct.
- Platform administration is fully separate (`/platform/*` + `RequirePlatform`).

### 3.4 Entitlements — PASS

- `pos.sales → includes stocktaking.core` relation resolved recursively in
  `EntitlementService`; `grantCoreBundle` conditional on operating mode;
  `syncPosSalesEntitlement` on tenant updates; platform entitlement admin
  endpoints exist. Stocktaking-only tenants cannot reach POS APIs (verified
  live: 403).

### 3.5 Unified workspace — PASS

- Single `AppShell`, grouped permission-gated nav for both tenant variants;
  all `/pos/*` and `/business/*` routes render inside it; `/pos` redirects to
  `/app`; terminal remains immersive; stocktaking-only tenants get the flat
  Business group plus shared stocktaking/inventory pages. Verified live with
  Playwright on both demo tenants.

### 3.6 POS — PARTIAL (see FIN-001, INV-001, POS-001, PAY-002)

Verified good: DB transactions around sale creation; idempotency-key +
request-hash replay protection on sales and shift-open; open-shift enforcement
with row lock; variant/tenant/status/price resolution server-side; client
cannot set prices/SKUs (prohibited fields); mixed-payment split must equal
total exactly (cent math); cash tender ≥ total; returns capped at unreturned
qty with pro-rata refund and stock restoration; discount approval engine is
rigorous (lock, basis-match, expiry, single-use consume, audit).

Defects: unapproved line discounts accepted (FIN-001); no stock-availability
check and unlocked balance updates (INV-001); cross-tenant batch/customer
lookups (SEC-003); close-shift race (POS-001); spoofable M-Pesa callback
(PAY-002).

### 3.7 Stocktaking — PASS (with SEC-002/004 caveats, STK-001)

Verified good: full status state machine with actor-restricted transitions;
count sessions pin `catalogue_version_id` + frozen scope snapshot; entries
frozen on submit inside a transaction with `CountSubmissionLock`; idempotent
re-submit; worker ownership asserted on every count/operations endpoint;
offline sync batches are ownership- and session-scoped with payload-hash
conflict detection; tenant review permissions are distinct from platform
operator actions; payout stays platform-side.

Caveats: tenant-facing job/count/review data ignores branch scopes (SEC-002);
job list `status` filter accepts any string (harmless — returns empty);
deadlines are displayed but not enforced at submission (LOW).

### 3.8 Inventory & catalogue — PASS (shared foundation confirmed)

One catalogue (`Catalogue`/`CatalogueVersion`/`ProductVariant`), one balance
ledger (`InventoryBalance` + `InventoryMovement(+Line)` with source,
reference, actor, activity). POS sales, returns, transfers, purchases and
count adjustments all write movements through the same ledger — no duplicate
stock store found. Product images stored per-tenant under
`tenants/{uuid}/products/{uuid}` on the public disk.

### 3.9 Financial integrity — PARTIAL

- Money columns are `decimal(14,2)` — good; PHP side uses floats with
  per-step `round(...,2)` — acceptable but not integer-cent (FIN-002, LOW).
- Payments: sandbox providers behind HMAC-verified callbacks;
  `payments.sandbox` + non-production gate on simulation; settle path is
  transactional with `lockForUpdate`.
- DEFECT: live Daraja callbacks never reach stocktake `payments` rows
  (PAY-001).
- Journals/reconciliations exist (`financial_journals`,
  `financial_reconciliations`) with actor attribution.

### 3.10 Performance & quality — PASS with notes

- List endpoints are bounded (`limit(100)` sales, `limit(50)` shifts,
  `paginate(20)` jobs) and eager-load relations — no N+1 found in audited
  paths; `hasFinancialHistory` runs ~22 indexed existence checks only on
  member deletion.
- `memberPayload` does per-scope `Model::find` (minor N+1, LOW).
- Frontend: React Query caching, zod parsing, lazy route chunks; production
  build succeeds.

### 3.11 PWA / Electron — IMPLEMENTED, verified at unit level

- `electron/security.cjs` + `security.test.cjs`: HTTPS-only navigation,
  origin-locked windows, external-link policy, credential/notification
  validation, safe download names, update gating on offline-work state,
  persistent installation identity — **5/5 tests pass**.
- `EnsureActiveDesktopDevice` revokes tokens for revoked/reauth-required
  devices.
- Offline count sync is server-validated (ownership, session status,
  payload-hash idempotency).
- Live Electron packaging (`desktop:dist`) NOT VERIFIED — requires packaging
  run; marked as such.

## 4. Findings

### SEC-001 — CRITICAL — Secrets committed to version control

- **Module:** Security / repository hygiene
- **Evidence:** `git ls-files` lists `backend/.env`; file contains populated
  `APP_KEY`, database credentials, `GOOGLE_CLIENT_SECRET`,
  `META_APP_SECRET`, payment-related values. (`.env.example` files are
  correctly tracked; `.gitignore` covers `.env` going forward but the file
  remains tracked.)
- **Impact:** Anyone with repository access obtains application key
  (forgeable sessions/cookies), DB credentials, and third-party OAuth
  secrets.
- **Reproduction:** `git ls-files backend/.env` → tracked.
- **Correction:** Rotate every secret in the file (APP_KEY rotation
  invalidates sessions — plan accordingly), `git rm --cached backend/.env`,
  purge from history (filter-repo/BFG) or treat history as compromised,
  verify `.gitignore`.
- **Regression test:** CI check that `git ls-files` contains no `.env`.

### SEC-002 — HIGH — Branch scopes not enforced on operational data

- **Module:** Multi-tenancy / authorisation
- **Evidence:** `User::branchScopeIds()` is consumed only in
  `BranchController.php:34` (and scope-management controllers). No reference
  in `PosService`, `PosController`, `InventoryController`,
  `StocktakeJobController`, `TenantCountController`, `TenantReviewController`,
  `ReportController`, `JobOperationsController`.
- **Impact:** A member restricted to branch A can list all tenant POS sales
  (`GET /pos/sales`), all inventory balances, all stocktake jobs/counts/
  reviews, and all reports across every branch; can also sell on any
  terminal regardless of branch.
- **Reproduction:** Create member with `branch_scopes=[A]` and
  `pos.sales.create`; call `GET /tenants/{t}/pos/sales` → returns branch B
  sales.
- **Correction:** Apply `branchScopeIds` filtering (or 403 on out-of-scope
  branch params) in PosService sale/shift/return queries, InventoryController
  balances/movements, stocktake job/count/review payloads, and reports.
- **Dependencies:** Decide intended semantics (read vs write scoping).
- **Regression tests:** Feature tests asserting scoped member sees only own
  branch rows on each endpoint family.

### SEC-003 — HIGH — Cross-tenant IDOR in POS sale lookups

- **Module:** POS / tenant isolation
- **Evidence:** `PosService::resolveBatchId()` (~line 1600) and
  `resolveCustomerId()` (~line 1609) perform
  `InventoryBatch::where('uuid', …)` / `PosCustomer::where('uuid', …)` with no
  explicit `tenant_id` filter, relying solely on the `BelongsToTenant` global
  scope.
- **Impact:** When `TenantContext` resolves to null (user with ≥2
  memberships omitting `X-Tenant-Id`), the global scope disables and a sale
  can attach another tenant's `batch_id`/`customer_id`. The customer
  relation then leaks the other tenant's customer name/contact into this
  tenant's sale payload; batch linkage corrupts stock attribution.
- **Reproduction:** Member of tenants A+B; `POST /tenants/{B}/pos/sales`
  without `X-Tenant-Id`, `customer_id` = a UUID belonging to tenant A →
  sale records A's customer.
- **Correction:** Add `->where('tenant_id', $tenant->id)` (thread `$tenant`
  into both resolvers); belt-and-braces regardless of scope state.
- **Regression tests:** Feature test posting a foreign-tenant customer/batch
  UUID expecting 422.

### SEC-004 — HIGH — TenantContext is not bound to the route tenant

- **Module:** Tenancy core
- **Evidence:** `TenantContext::resolve()` reads `X-Tenant-Id`,
  `tenant_host_id`/`tenant_slug` attributes, or single-membership fallback —
  never `$request->route('tenant')`. `TenantContext::set()` has no callers
  in middleware. `BelongsToTenant` scope is a no-op when context is null.
- **Impact:** Isolation currently depends on every controller remembering
  explicit `tenant_id` filters. Any present or future query that relies on
  the global scope alone fails open for multi-tenant users who omit the
  header. Also, a mismatched `X-Tenant-Id` (member of both A and B, header=A,
  route=B) makes scoped models return empty rather than the route tenant's
  data — confusing but fail-closed.
- **Correction:** Bind route tenant into context (middleware on the
  `tenants/{tenant}` group: verify membership, then `set($tenant)`), making
  the global scope authoritative; keep explicit filters as defence-in-depth.
- **Regression tests:** Multi-tenant user hitting `/tenants/{B}` with header
  A must get B's data or 403 — never A's; scope-disabled path must not leak.

### FIN-001 — HIGH — Unapproved per-line discounts bypass the approval engine

- **Module:** POS / financial controls
- **Evidence:** `PosController::storeSale` validation accepts
  `items.*.discount_amount` (`numeric|min:0`, no policy cap);
  `PosService::createSaleWithinTransaction` (~line 627) adds it straight into
  `discountAmount`/`totalAmount`. Meanwhile `discount_request_id` flows
  through `DiscountService::applyToSale` which enforces approval, basis
  match, expiry and single-use.
- **Impact:** Any user with `pos.sales.create` can discount any line up to
  100% (`discount > lineTotal` is rejected, equality allowed) without
  approval — cashiers can give themselves arbitrary discounts, defeating the
  discount-policy control and corrupting expected-cash reconciliation.
- **Reproduction:** `POST /pos/sales` with `items[0].discount_amount =
  line_total` → total 0, no approval record.
- **Correction:** Either remove client-supplied line discounts (server should
  only honour approved `discount_request_id` allocations) or gate them behind
  a permission + policy check consistent with `PosDiscountController`.
- **Regression tests:** Sale with raw `discount_amount` rejected or routed
  through approval; approved-discount flow unchanged.

### INV-001 — HIGH — Stock overselling and balance lost-update in POS

- **Module:** Inventory integrity
- **Evidence:** `PosService::recordMovement` (~line 1496–1532) does
  `InventoryBalance::firstOrCreate` then `$balance->quantity = quantity +
  delta; save()` — no availability check, no `lockForUpdate`, no DB-level
  non-negative constraint.
- **Impact:** (a) Overselling: a sale always succeeds even when stock is 0 —
  balances go negative silently. (b) Concurrency: two simultaneous sales on
  the same variant+location read the same balance and lost-update each
  other, corrupting quantities.
- **Reproduction:** Seed balance=1; fire two concurrent sales of qty 1 →
  both succeed, balance ends at −1 or 0 depending on interleaving.
- **Correction:** `lockForUpdate()` the balance row inside the sale
  transaction and reject (or route to backorder/exception per business
  rule) when `quantity + delta < 0`; consider a CHECK constraint.
- **Dependencies:** Product decision — hard-block vs allow-negative.
- **Regression tests:** Concurrent-sale test asserting balance correctness;
  oversell attempt test.

### PAY-001 — HIGH — Live M-Pesa callbacks never settle stocktake payments

- **Module:** Payments / stocktake billing
- **Evidence:** `PaymentCallbackController::mpesa` sends every
  `Body.stkCallback` payload to `PosMpesaService::handleDarajaCallback`,
  which only queries `pos_sale_payments` by `provider_reference`.
  `PaymentService::handleCallback` (which settles `payments` rows) is only
  reachable for `mpesa_sandbox`/`card_sandbox` via the HMAC path.
  `PaymentProviderManager` registers `mpesa_daraja` when
  `payments.sandbox=false`.
- **Impact:** In production, tenant deposits/balance payments initiated via
  real Daraja STK push stay `processing` forever; jobs cannot reach
  `approved_for_execution` without manual platform verification.
- **Correction:** Route Daraja callbacks to both handlers (try POS tender
  match, else `PaymentService::handleCallback('mpesa_daraja', …)`), or
  dispatch by provider_reference lookup across both tables.
- **Regression tests:** Feature test posting a Daraja-shaped callback for a
  stocktake payment asserts settlement (sandbox flag off in test env needs
  care — use provider-name dispatch unit test).

### PAY-002 — MEDIUM — POS M-Pesa tender confirmation is spoofable

- **Module:** Payments / POS
- **Evidence:** `PosMpesaService::handleDarajaCallback` accepts unsigned
  Daraja callbacks (Daraja does not sign; standard practice) matched only by
  `CheckoutRequestID` + amount tolerance; the `checkout_request_id` is
  returned in the STK-push API response to the requesting cashier
  (`pushForSale` result payload).
- **Impact:** A cashier who initiated an STK push can POST a forged success
  callback and mark their own tender `confirmed` without paying. The sale is
  already `completed`, so financial records aren't duplicated — but tender
  status feeds cash/reconciliation reporting and erodes trust.
- **Correction:** Do not return `checkout_request_id` to the client; treat
  tender `confirmed` as informational until reconciled against Daraja
  transaction confirmation; optionally require ResultCode+reciept
  cross-check.
- **Regression tests:** Callback with client-visible reference still works
  (it must — Daraja needs it server-side only); forged-callback test
  documenting current behaviour.

### POS-001 — MEDIUM — Shift close races with sale creation

- **Module:** POS / shifts
- **Evidence:** `PosService::closeShift` (~line 448) performs no
  `lockForUpdate` and no transaction; `createSaleWithinTransaction` locks the
  `status='open'` shift row. A sale can commit between close's status read
  and its `update`, landing on a shift whose `expected_cash` was computed
  before the sale's payments were visible.
- **Impact:** Rare but real: sale attributed to a closed shift and missing
  from that shift's expected-cash figure (it will appear in the next shift's
  reconciliation window or never).
- **Correction:** Wrap `closeShift` in `DB::transaction` +
  `lockForUpdate()` on the shift; re-check `status==='open'` inside the lock.
- **Regression tests:** Concurrent close+sale test.

### STK-001 — MEDIUM — Stocktaking ops pages show partial data as if complete

- **Module:** Workspace / stocktaking monitoring
- **Evidence:** `useTenantStocktakeJobsByStatuses`
  (`src/lib/stocktake/hooks.ts:64`) fetches **page 1 only** (20 jobs) per
  status and merges client-side; `StocktakeAssignmentsPage`,
  `StocktakeCountsPage`, `StocktakeReviewsPage` display
  `Assigned jobs (N)` / table rows from that merge and slice detail fetches
  to 20 — with no indication data is truncated. The API supports `status`
  filter + `paginate(20)` + a `status_counts` aggregate that is unused.
- **Impact:** Tenants with >20 jobs in a single status see silently
  incomplete monitoring; counts like "jobs being counted" under-report.
- **Correction:** Either paginate "load more" per status, or add a
  cross-status aggregate endpoint; surface `status_counts`/truncation
  indicators in the UI.
- **Regression tests:** Frontend test with >20 same-status jobs asserting
  pagination/truncation affordance.

### FIN-002 — LOW — Float money arithmetic

- **Module:** Financial integrity
- **Evidence:** `PosService` computes totals in PHP floats
  (`$subtotal = 0.0`, `round(...,2)` per step); DB columns are
  `decimal(14,2)`.
- **Impact:** Cent-level drift possible across many lines/options; mixed
  payments already compare in integer cents (good). Low likelihood, bounded
  impact.
- **Correction:** Long-term: integer cents or `bcmul`/`bcadd` in money paths.

### API-001 — MEDIUM — Hard result caps hide older records

- **Module:** API completeness
- **Evidence:** `PosService::listSales` `limit(100)`, `listShifts`
  `limit(50)`, `listTransfers`/`listSuppliers`-style `limit(100)`; no
  pagination meta returned. The new Sales History page paginates
  client-side over at most 100 rows.
- **Impact:** Sales older than the newest 100 are unreachable in the UI;
  same for shifts/transfers.
- **Correction:** Add cursor/page pagination to these endpoints (additive
  contract change — needs coordination).

### TEST-001 — MEDIUM — OpenAPI contract drift (pre-existing)

- **Module:** Testing / API contract
- **Evidence:** `phpunit` run: `OpenApiContractTest` fails —
  `POST /tenants/{}/members/{}/archive` and `/restore` are registered but
  absent from `openapi.yaml`.
- **Impact:** Contract documentation incomplete; CI red.
- **Correction:** Document the two endpoints in `openapi.yaml`.

### TEST-002 — MEDIUM — Test suite requires raised memory limit

- **Module:** Testing infrastructure
- **Evidence:** `php artisan test` dies at 128M inside
  `FinfoMimeTypeDetector` during `TenantSettingsTest` image upload;
  `php -d memory_limit=1G vendor/bin/phpunit` completes (463 tests).
- **Correction:** Raise `memory_limit` for test runs (phpunit.xml env or CI
  config); investigate the image fixture if it is pathological.

### LOW-001 — POS routes lack an operating-mode gate (UX only)

Stocktaking-only tenants hitting `/pos/*` get API 403s rendered as page
errors rather than the former workspace gate. Backend enforcement is
intact; consider a route-level `operating_mode` check for cleaner UX.

### LOW-002 — `memberPayload` N+1

`TenantMemberController::memberPayload` calls `Branch::find`/`TenantActivity::
find`/`Department::find` per scope row. Bounded by scope counts; eager-load
or map once if member lists grow.

### LOW-003 — Public product/branding image URLs

`/api/v1/public/tenants/{uuid}/branding/logo` and product image URLs are
unauthenticated (paths unguessable via uuid). Acceptable for product imagery;
confirm branding/logo exposure is intended.

### INFO-001 — Deadlines not enforced

`deadline_at` is displayed and `is_overdue` computed but count submission is
not blocked after deadline — likely intentional flexibility; confirm.

### INFO-002 — `GET /stocktake-jobs` `status` filter unvalidated

Any string is accepted (returns empty set). Harmless; could `Rule::in
(StocktakeWorkflow::STATUSES)` for earlier feedback.

## 5. Verified-good controls (explicitly checked, no finding)

- Idempotency-Key + request-hash replay on sale creation and shift open.
- Open-shift requirement enforced with row lock; shift belongs to
  tenant+terminal.
- Client cannot set prices/SKUs/units (`prohibited` validation).
- Mixed payments must sum exactly to total (integer-cent comparison);
  cash tender ≥ total.
- Returns: tenant-scoped sale lookup, unreturned-qty cap, pro-rata refund,
  stock restored via movement ledger, sale status transitions, refund
  receipt.
- Discount approval: lock, basis-amount match, expiry, terminal/activity
  binding, single-use consume + audit.
- Stocktake: state machine actor restrictions; count-session catalogue
  version pinning; frozen scope snapshot; entry freeze on submit;
  idempotent submit; worker ownership on every workforce endpoint;
  offline-sync payload-hash conflict detection.
- Tenant review vs platform operator separation; payout remains
  platform-side; tenant reviewer cannot reach platform endpoints.
- Member archive/remove/restore semantics (self-guards, financial-history
  guard, permission wipe, no silent re-grant).
- Platform vs tenant vs workforce role scopes fully separated.
- Sandbox payment simulation gated by `payments.sandbox` + non-production +
  `*_sandbox` provider + HMAC callback verification.
- Desktop device revocation enforced per-request.
- Notifications are user-scoped with ownership check on mark-read.
- Queued jobs carry explicit IDs and re-load models (no tenant context
  needed); offline package/sync endpoints ownership-checked.
- Route guards: `requireAuth`, `RequireTenant`, `RequirePlatform`,
  `RequireWorkforce`, `RequirePermission` — server remains authoritative.

## 6. Test results (actual commands run)

| Command | Result |
|---|---|
| `php -d memory_limit=1G vendor/bin/phpunit --no-coverage` (backend) | **463 tests, 462 pass, 1 fail** — `OpenApiContractTest` (TEST-001, pre-existing drift) |
| `php artisan test --compact` (default 128M) | **FATAL** memory exhaustion in `TenantSettingsTest` image upload (TEST-002) |
| `vitest run src/test` (frontend) | **15 files / 44 tests, all pass** |
| `tsc --noEmit` (frontend) | 1 error — `src/lib/hardware/scanner.ts:127` `BarcodeDetector` (pre-existing) |
| `npm run build` (frontend) | **Success** |
| `npm run desktop:test` (Electron) | **5/5 pass** |
| `eslint`/`prettier` on touched files (this audit: none touched) | n/a — read-only |
| Live Playwright (prior session, same code) | unified nav + new pages verified; pharmacy blocked from POS |
| `git ls-files backend/.env` | **tracked — SEC-001** |

NOT VERIFIED: real Daraja/STK live calls, real card gateway, Electron
packaging (`desktop:dist`), production deployment, `storage:link` on
production, live M-Pesa end-to-end settlement.

## 7. Recommended remediation order

1. **SEC-001** — rotate secrets, untrack `backend/.env`, scrub history.
2. **SEC-003 + SEC-004** — bind route tenant into `TenantContext`; add
   explicit tenant filters to `resolveBatchId`/`resolveCustomerId` (and audit
   other scope-dependent lookups).
3. **FIN-001** — remove or gate client-supplied line discounts.
4. **INV-001** — lock balance rows + availability check in `recordMovement`
   (POS path), decide oversell policy.
5. **PAY-001** — route Daraja callbacks to stocktake payments too.
6. **SEC-002** — enforce branch scopes on operational reads/writes.
7. **POS-001** — transactional locked shift close.
8. **PAY-002** — stop exposing `checkout_request_id`; harden tender status.
9. **STK-001 / API-001** — pagination & truncation honesty on ops pages and
   POS lists.
10. **TEST-001/002** — fix OpenAPI drift; stabilise test memory.
11. LOW/INFO items as capacity allows.

No fixes were applied in this audit.
