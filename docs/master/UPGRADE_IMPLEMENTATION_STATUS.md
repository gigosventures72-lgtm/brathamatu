# BrathaMatu upgrade implementation status

**Programme:** authorised 2026-12-04 implementation of Phase 1–13 of the BrathaMatu upgrade.
This document is the living status ledger. It records only work that was implemented and executed
locally; unverified runtime behaviour is not marked complete.

**Safety boundary:** implementation and local testing only. No production deployment, destructive
migration, production database reset, historical-record deletion, real M-Pesa transaction, installer
publication or mandatory update was performed.

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture and data model: hybrid activity catalogue, first-class POS activity context, additive schema and safe backfill | Complete locally |
| 2 | Registration, domains, Google auth, automatic tenant provisioning | Complete locally |
| 3 | Invitations, user management, branches, departments, stock locations, settings | Complete locally |
| 4 | Multi-activity architecture and POS activity selection/enforcement (frontend) | Complete locally |
| 5 | Cashier discount requests, manager approvals, M-Pesa integration | Discount engine complete locally; M-Pesa integration pending |
| 6 | Barcode scanners, printers, hardware integrations | Not started |
| 7 | PWA installation and management | Not started |
| 8 | Electron desktop and native capabilities | Not started |
| 9 | Offline stocktaking and synchronisation | Not started |
| 10 | Public application download centre | Not started |
| 11 | Super Admin application, installation and device management | Not started |
| 12 | Integration, security, regression and acceptance testing | Not started |
| 13 | Controlled production release preparation | Not started |

## Phase 1 — activity-scoped catalogue and POS context

### Schema (additive, reversible)

Migration `backend/database/migrations/2026_12_04_000100_add_activity_scope_to_catalogue_and_pos.php`:

- `product_activities` — hybrid catalogue pivot with `is_available`, `price_override`,
  `pos_settings`, `sort_order`, unique `(product_id, tenant_activity_id)`.
- `product_variant_activity_prices` — per-variant, per-activity price, unique
  `(product_variant_id, tenant_activity_id)`.
- Nullable `activity_id` FK on `pos_sales`, `pos_sale_items`, `pos_sale_payments`, `pos_returns`,
  `pos_return_items`, `pos_purchases`, `pos_purchase_items`, `pos_transfers`,
  `inventory_movements`, `inventory_movement_lines`.
- `pos_sales.activity_resolution` / `activity_resolved_at` plus composite index
  `(tenant_id, activity_id, created_at)`.
- No existing column, unique constraint or historical row is removed.

### Backfill policy

- Products are linked to an activity only for tenants with exactly one active activity.
- Historical sales inherit activity only from a unique active terminal assignment, otherwise from a
  single active tenant activity. Ambiguous rows remain `NULL` and are flagged `unresolved`.
- Activity is propagated to sale items, payments, returns and stock movements only when resolved.
- The migration is chunked and idempotent; `down()` drops the added tables/columns only.

### Backend behaviour

- `ActivityContextResolver` enforces precedence: explicit request → unique terminal assignment →
  single active tenant activity → otherwise validation error.
- `ActivityCatalogueService` owns availability, activity price resolution and product/activity sync.
- POS product search and sale creation are activity-scoped; products outside the selected activity
  are rejected server-side.
- Sales, items, payments, returns and stock movements persist `activity_id`; receipts carry the
  activity name.
- Products expose `activities` and variant activity prices; `activity_ids` / `activities` are
  accepted on create/update without changing the legacy payload contract.

### Verification executed

```text
vendor/bin/phpunit tests/Feature/ActivityCataloguePosTest.php
OK (6 tests, 42 assertions)

vendor/bin/phpunit tests/Feature/PosTest.php tests/Feature/InventoryTest.php \
  tests/Feature/PosStocktakeTest.php tests/Feature/StocktakeJobTest.php
OK (41 tests, 655 assertions)

vendor/bin/phpunit
OK (392 tests, 7238 assertions)
```

Baseline preserved: 386 tests / 7,180 assertions before this phase, plus 6 new tests / 58 new
assertions. Browser E2E and live-database checks remain outstanding.

## Phase 2 — registration, verified domains and Google sign-in

### Existing registration reused

The Phase 0 audit confirmed that `TenantRegistrationService` already provisions the user, tenant,
initial activities, head-office branch, main stock location, owner role/membership, tenant domain,
reservation allocation and audit events atomically. Phase 2 therefore did not replace registration;
it added Google sign-in and custom-domain ownership on top of the existing flow.

### Schema (additive, reversible)

Migration `backend/database/migrations/2026_12_04_000200_add_google_authentication_and_domain_verification.php`:

- `users.google_id` (unique, nullable) and `users.avatar_url` (nullable).
- `tenant_domains.verification_token`, `verification_status` (default `unverified`), `verified_at`,
  `last_domain_checked_at`, plus a `(tenant_id, verification_status)` index.
- `down()` removes only these additions.

### Google authentication

- `GoogleAuthentication` implements OAuth 2.0 Authorization Code with PKCE (S256 state/verifier
  cached 10 minutes, single use). No Socialite dependency was added.
- Existing accounts are matched by `google_id`, then by lowercase verified email. An unknown Google
  email is rejected and redirected to business registration instead of auto-creating a tenant, so
  Google sign-in cannot bypass registration or domain provisioning.
- The callback redirects to the frontend with a one-time exchange code (90 seconds, hashed cache
  key) rather than exposing the Sanctum token in the URL. `POST /auth/google/exchange` consumes it
  once and issues the web token.
- Frontend: “Continue with Google” button, callback/exchange handling on `LoginPage`, and the
  `account_not_found` explanation. Desktop token storage and device registration remain unchanged.

### Custom-domain ownership

- `DomainDnsResolver` contract with `SystemDomainDnsResolver` (injectable for tests) and
  `TenantDomainVerification` service.
- Claim normalises the hostname, rejects the platform base domain/subdomains and domains already
  claimed by another tenant, and generates a `brathamatu-verify=<40 chars>` token.
- Verification compares DNS TXT records case-insensitively; unmatched records return 422
  `DOMAIN_VERIFICATION_FAILED` with the expected record. Disconnect clears the custom domain and
  token. Endpoints require `tenant.view` / `tenant.update`; every change is audited.
- OpenAPI (`docs/api/openapi.yaml`) documents the Google and domain operations; the contract test
  passes.

### Verification executed

```text
vendor/bin/phpunit tests/Feature/GoogleAuthTest.php tests/Feature/TenantDomainVerificationTest.php
OK (12 tests, 46 assertions)

vendor/bin/phpunit tests/Feature/OpenApiContractTest.php
OK (1 test, 3 assertions)

vendor/bin/phpunit
OK (404 tests, 7284 assertions)

frontend: npm test
Test Files 18 passed (18)
Tests      70 passed (70)

frontend: npm run build   → succeeded
frontend: npm run desktop:test → 5 passed, 0 failed
```

Browser E2E and live Google credentials/DNS remain unverified locally.

## Phase 3 — tenant operations, scoped access and safe deactivation

### Schema (additive, reversible)

Migration `backend/database/migrations/2026_12_04_000300_add_scoped_invitations_and_members.php`:

- `invitation_branch_scopes`, `invitation_activity_scopes`, `invitation_department_scopes` — pending
  invitation access scopes, unique per invitation/target.
- `user_activity_scopes`, `user_department_scopes` — accepted-member activity and department access;
  branch access continues to use the existing `user_branch_scopes`.
- All tables carry `tenant_id` FKs and cascade only with their parent invitation/user/target.
- `down()` drops the five tables in reverse order and leaves existing organisation data untouched.

### Invitations and member access

- Invitations accept `branch_ids`, `activity_ids` and `department_ids` alongside the legacy
  `branch_id`. When exactly one branch is supplied, `branch_id` is still derived so existing clients
  and historical payloads remain valid; multiple branches store `branch_id = null` plus pivot rows.
- Preview exposes branch, activity and department names. Accept/activate copy the invitation scopes
  into the member scope tables atomically, preserving legacy branch assignment.
- Member updates can replace branch, activity and department scopes transactionally. Target UUIDs
  are resolved against the current tenant and mismatches return 422, so cross-tenant scope
  assignment is rejected.
- Member and invitation payloads expose `activity_scopes`, `department_scopes`, `branch_ids`,
  `branches`, `activities` and `departments` without removing legacy fields.

### Deactivation guards

`TenantStructureDeactivationGuard` blocks deactivation (via `DELETE` and status updates) while
operational dependencies remain:

- Branch: active POS terminals, open shifts, or non-zero inventory balances.
- Department: members assigned through `user_department_scopes`.
- Stock location: non-zero inventory balances.
- Warehouse: active stock locations or stock held in its locations.

Existing default-branch and default-location guards are preserved; deactivation remains a status
change and never deletes history.

### Settings and frontend

- `registration_number` and `tax_pin` are now accepted by `UpdateTenantRequest`, returned by
  `TenantResource`, and editable in organisation settings.
- Team page supports multi-select branch, activity and department scopes for invitations and
  accepted members; pending invitations display all scoped assignments.
- Locations page can reactivate inactive branches, departments, warehouses and stock locations.
- Frontend schemas and hooks accept the extended scope payloads while tolerating older responses
  through defaults.

### Verification executed

```text
vendor/bin/phpunit tests/Feature/OrganisationTest.php
OK (15 tests, 151 assertions)

vendor/bin/phpunit tests/Feature/OrganisationStructureTest.php
OK (5 tests, 64 assertions)

vendor/bin/phpunit
OK (409 tests, 7348 assertions)

frontend: npm test
Test Files 18 passed (18)
Tests      70 passed (70)

frontend: npm run build → succeeded
frontend: npm run desktop:test → 5 passed, 0 failed
```

Remaining limitation: activity and department scopes are stored and surfaced but do not yet restrict
route access; enforcement belongs to the Phase 4 activity-authorization work. Browser E2E and live
database checks remain outstanding.

## Phase 4 — member activity scopes and POS activity selection

### Backend scope enforcement

- `MemberAccessScope` applies `user_activity_scopes` and `user_department_scopes`. No rows means
  unscoped access; rows restrict the member to exactly the listed targets. Platform admins are
  never restricted, and branch scopes remain enforced separately.
- `ActivityContextResolver` accepts the acting user. Active activities and terminal assignments are
  filtered to the member's scope, so a scoped cashier cannot search, sell, purchase, transfer or
  open a sale under an activity outside their assignment. Explicit out-of-scope selections return
  403; inactive or unassigned selections keep the existing 422 contract.
- `ActivityCatalogueService::resolveActivity` accepts the acting user for POS purchases and
  transfers, while catalogue administration keeps its existing permission checks.
- `GET /pos/activities?terminal_id=` returns activities visible to the member, terminal assignment
  flags, the default activity and whether selection is required. It requires `pos.sales.create`.
- The activity directory and department directory are filtered by member scopes; activity and
  department updates outside scope return 403.

### POS frontend

- `PosTerminalPage` loads the activity list for the selected terminal, shows an Activity selector
  (disabled when only one is available), and displays the activity a sale is operating under.
- The resolved activity is sent as `activity_id` on product search, barcode lookup and sale
  creation. Ambiguous terminals prompt for a selection before selling; checkout is disabled until
  one is chosen.
- Switching activity with a non-empty cart opens a confirmation dialog and, on confirmation,
  clears the unsent order before switching. The terminal’s saved cart key remains terminal-scoped.

### Verification executed

```text
vendor/bin/phpunit tests/Feature/ActivityCataloguePosTest.php \
  tests/Feature/OrganisationStructureTest.php tests/Feature/OpenApiContractTest.php
OK (15 tests, 140 assertions)

vendor/bin/phpunit
OK (412 tests, 7379 assertions)

frontend: npm test
Test Files 18 passed (18)
Tests      70 passed (70)

frontend: npm run build → succeeded
frontend: npm run desktop:test → 5 passed, 0 failed
```

Browser E2E and live-database checks remain outstanding. Backend execution requires the local PHP
CLI extensions `mbstring`, `openssl`, `fileinfo`, `pdo_sqlite`, `sqlite3`, `zip` and `gd`, with
`short_open_tag=Off`.

## Phase 5 — cashier discount requests and manager approvals

M-Pesa integration remains pending; this section covers the discount policy/approval engine only.

### Schema (additive, reversible)

Migration `backend/database/migrations/2026_12_04_000400_add_discount_policies_and_requests.php`:

- `discount_policies` — tenant-scoped policies with `discount_scope` (`sale`/`line`), optional
  `branch_id`/`activity_id`/`role_slug`/`product_category_id` targeting, `max_percent`/`max_amount`
  caps, `requires_approval`, `approval_threshold`, `priority`, and active/inactive status.
- `pos_discount_requests` — pending/approved/rejected/cancelled/expired/consumed requests carrying
  the cart snapshot, computed `basis_amount`/`discount_amount`, approver, decision reason and a
  30-minute approval TTL (`DiscountService::APPROVAL_TTL_MINUTES`).
- `pos_sales.discount_request_id` + `discount_reason` link a consumed approval to the sale.

### Backend behaviour

- `DiscountService` resolves the applicable policy by priority ordering, computes the discount
  basis server-side from catalogue prices (never client totals), caps the approved amount, and
  auto-approves when policy and permissions allow. Every transition is audit-logged
  (`pos.discount.requested`/`auto_approved`/`approved`/`rejected`/`cancelled`/`consumed`,
  `pos.discount_policy.saved`).
- `PosDiscountController` exposes policy CRUD (`pos.manage`), request create/list
  (`pos.sales.create`/`pos.manage`), approve/reject (`pos.discount.approve`) and cancel (own
  request). Approvers see all tenant requests; cashiers see their own.
- `PosService::createSale` accepts `discount_request_id`, re-validates the approved request against
  the submitted cart inside the sale transaction, applies the server-computed sale/line discounts,
  and consumes the request atomically. Client-supplied per-line `discount_amount` remains accepted
  unchanged for backward compatibility.
- `RbacSeeder` adds `pos.discount.approve` to pos-manager (alongside `pos.manage`); cashiers keep
  `pos.sales.create` and use the request flow.

### Frontend

- `PosTerminalPage`: discount request dialog (`PosDiscountDialog`) submits the cart snapshot,
  shows pending/approved state, blocks checkout when the cart changed after approval
  (`discountStale`), and displays the approved discount in the totals.
- `PosBackOfficePage`: new Discounts tab (`PosDiscountsPanel`) for policy management and the
  approval queue with approve/reject actions.
- `src/lib/api/pos.ts` + `src/lib/pos/hooks.ts`: zod schemas and React Query hooks for all six
  endpoints; `CreateSaleInput` carries `discount_request_id`/`discount_reason`.

### Verification executed

```text
vendor/bin/phpunit tests/Feature/PosDiscountTest.php
OK (8 tests)

vendor/bin/phpunit
OK (420 tests, 7469 assertions)

frontend: npm test
Test Files 18 passed (18)
Tests      70 passed (70)

frontend: npm run build → succeeded
frontend: node_modules/typescript/bin/tsc --noEmit → clean
vendor/bin/pint --dirty → applied
```

OpenAPI (`docs/api/openapi.yaml`) documents all six discount endpoints plus the
`discount_request_id`/`discount_reason` sale fields; the contract test passes. Browser E2E and
live-database checks remain outstanding.

## Test-environment repair (prerequisite)

The 15 Vitest failures were caused by environment drift, not application behaviour. Vitest maps
`window` to `globalThis` and does not copy `localStorage`/`sessionStorage`, while Node 26 defines a
disabled `localStorage` accessor on `globalThis` when `--localstorage-file` is absent. Both test
globals were therefore undefined.

`frontend/src/test/setup.ts` now bridges the real jsdom storage (`globalThis.jsdom.window`) onto the
test global. Executed result:

```text
npm test
Test Files 18 passed (18)
Tests      68 passed (68)
```

No test was skipped, deleted or weakened.
