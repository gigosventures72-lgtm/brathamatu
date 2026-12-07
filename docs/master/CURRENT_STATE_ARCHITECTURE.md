# Current-state architecture inventory

**Evidence date:** 2026-12-04. Static source inspection plus local route/test/build execution.
Live production topology, production data and browser E2E were not accessed.

## Runtime and boundaries

| Layer | Current implementation | Evidence |
|---|---|---|
| Backend | Laravel 13.17, PHP requirement `^8.3`, Sanctum, service/controller/request/resource layers, audit logger | `backend/composer.json`, `backend/routes/api.php` |
| Frontend | React 19, TypeScript, Vite 8, TanStack Router/Start/Query, Zod 4, Tailwind 4 | `frontend/package.json`, `frontend/vite.config.ts`, `frontend/src/app/routes.ts` |
| API | Versioned REST under `/api/v1`; tenant resolved from host and validated per request; 557 registered method routes; 65 migrations | `php artisan route:list` |
| Data | MySQL 8 and Redis documented locally; tests run on SQLite in-memory | `README.md`, `backend/phpunit.xml` |
| Public website | Laravel-rendered public pages + React public site; `/download` public route | `backend/routes/web.php`, `frontend/src/features/downloads` |
| Desktop | Electron 45 shell over the hosted frontend, electron-updater, electron-builder | `frontend/electron/`, `frontend/electron-builder.config.cjs` |
| PWA | Manifest, icons, service worker, offline page, update lifecycle | `frontend/public/`, `frontend/src/components/PwaLifecycle.tsx` |
| Offline | AES-GCM encrypted IndexedDB queue, job packages, batch sync, conflicts | `frontend/src/lib/offline/db.ts`, `backend/app/Services/Count/OfflineSyncService.php` |
| Tests | PHPUnit (412 backend tests), Vitest (70 frontend tests), Electron node:test (5), Playwright specs present | `backend/tests`, `frontend/src/test`, `frontend/e2e` |

The documented target is a modular monolith. No evidence supports microservices or a second
business-data database for the desktop or PWA clients.

## Repository size

- 174 Eloquent models, 122 controllers, 90 service classes.
- 65 migrations covering identity, organisation, catalogue, inventory, stocktaking, finance,
  workforce, POS, integrations, marketing, tenancy, control plane, devices and releases.
- 78 frontend route entries and 242 TSX components/pages.

## Existing domain modules

- **Identity and tenancy:** users, memberships, tenant settings, invitations, roles/permissions,
  per-user overrides, branch scopes, registration attempts, domain reservations, audit logs.
- **Organisation:** branches, departments, warehouses, stock locations, zones, bins and activities
  (`tenant_activities`, `branch_activities`, `department_activities`).
- **Industry:** versioned taxonomy, categories/subcategories, profile/cart-mode metadata,
  configuration-pack references, onboarding questions.
- **Catalogue:** products, variants, barcodes, units/conversions, categories, imports/templates,
  declarations, versions, pricing policies, attributes, recommendations.
- **Inventory:** balances, movements, batches, serials, cut-offs and snapshots.
- **Stocktaking:** request/quote/job lifecycle, SOPs/checklists, assignments, count
  sessions/entries/revisions, evidence/exceptions, offline sync, QA/recount, tenant review,
  disputes and schedules.
- **Finance:** payments/callbacks/allocations, journals, reconciliation, refunds, earnings,
  payout batches/approvals.
- **POS:** terminals/profiles, shifts, sales/items/receipts, split payments, customers, suppliers,
  purchases, returns, transfers and POS-to-stocktake commissioning.
- **Integrations and platform:** external POS/ERP connections, mappings, sync/conflicts/webhooks,
  reports, support, notifications, feature flags, configuration control plane, public-site CMS/SEO/
  campaigns/analytics/automation.
- **Application platform:** desktop device registry, desktop releases/artifacts, public download
  catalogue and device telemetry.

## Tenant, activity and industry model

`Tenant` is the primary tenant aggregate. Current schema has legacy nullable `tenants.industry`,
`operating_mode`, `catalogue_policy` (`shared|separated`) and `requested_modules`
(`pos`, `stocktaking`, `both`).

Multi-activity foundation:

- `industry_taxonomy_versions` / `industry_categories` hold versioned taxonomy.
- `tenant_activities` links a tenant to an industry category with status/primary flags.
- `branch_activities` and `department_activities` link organisation units to activities.
- `tenant_activity_terminal_assignments` links POS terminals to activities.
- `tenant_activity_catalogue_policies` records `shared|separated` intent and configuration;
  `tenant_activity_conflicts` records detected conflicts.

Activity scoping implemented in Phase 1 (additive migration `2026_12_04_000100`):

- `product_activities` links products to activities with availability, price override and POS
  settings; `product_variant_activity_prices` holds per-variant activity prices. A product remains
  tenant-wide unless it is linked, so legacy catalogues keep working; linked products are filtered
  per activity in POS search.
- POS sale, sale item, payment, return, return item, purchase, purchase item, transfer and stock
  movement records can carry a nullable `activity_id`. Sales also record `activity_resolution`
  (`explicit`, `terminal_assignment`, `single_activity`, `unresolved`).
- `ActivityContextResolver` resolves the sale activity from an explicit request, a unique active
  terminal assignment, or the tenant's single active activity; ambiguous terminals are required to
  select one. Tenants with zero activities keep tenant-wide behaviour.
- `ActivityCatalogueService` enforces availability, resolves per-activity prices and syncs product
  assignments.

Remaining limitations:

- Historical sales for multi-activity tenants remain `unresolved` unless a unique terminal
  assignment existed at backfill time; no activity was guessed.
- Module selection is stored but not enforced by route middleware.

Activity/department enforcement and POS selection added in Phase 4:

- `MemberAccessScope` applies `user_activity_scopes` and `user_department_scopes`; an empty scope
  means unrestricted, and branch scopes are unchanged. Active activities and terminal assignments
  are filtered per member in `ActivityContextResolver`, so scoped cashiers cannot search or sell
  outside their activities. Explicit out-of-scope requests return 403.
- `GET /pos/activities` exposes visible activities, assignment flags and the default/required
  selection state to the POS. The POS terminal now has an activity selector and sends `activity_id`
  on search, barcode lookup and sales; switching with a cart requires confirmation and clears the
  unsent order.
- The activity directory and department directory are scope-filtered; out-of-scope updates return
  403.

Authentication and domain ownership added in Phase 2 (additive migration `2026_12_04_000200`):

- Google sign-in uses OAuth 2.0 Authorization Code + PKCE without Socialite. Users are matched by
  `google_id` or verified email; unknown Google emails are sent to business registration rather than
  auto-provisioning a tenant. The callback hands the frontend a short-lived one-time exchange code,
  and `POST /auth/google/exchange` issues the Sanctum token.
- `users.google_id` / `avatar_url` support linked accounts.
- `tenant_domains.verification_token`, `verification_status`, `verified_at` and
  `last_domain_checked_at` support DNS TXT ownership verification through an injectable
  `DomainDnsResolver`. Claim/verify/remove are permission-checked and audited.
- Google/DNS credentials and real DNS propagation were not exercised locally; tests use HTTP and
  resolver fakes.

Tenant operations added in Phase 3 (additive migration `2026_12_04_000300`):

- `invitation_branch_scopes`, `invitation_activity_scopes` and `invitation_department_scopes` hold
  pending invitation access; `user_activity_scopes` and `user_department_scopes` hold accepted
  member access alongside `user_branch_scopes`.
- Invitations and member updates accept multi-branch, activity and department scopes. Target UUIDs
  are resolved against the current tenant; the legacy single `branch_id` contract remains for one
  branch and for older clients.
- `TenantStructureDeactivationGuard` prevents branch, department, warehouse and stock-location
  deactivation while operational dependencies exist (active terminals/open shifts, assigned
  members, active locations or non-zero stock). Deactivation is a status change, not a delete.
- `registration_number` and `tax_pin` are editable through organisation settings and returned by the
  tenant resource.
- Activity and department scopes are enforced in Phase 4 for POS activity context, activity and
  department directories, and scope-targeted updates.

## Existing offline and delivery boundaries

The worker count app has an AES-GCM-encrypted IndexedDB queue, job-package download, idempotent
batch sync, conflict handling and device heartbeat. The PWA serves static assets and an offline
page but never caches `/api`. The Electron shell loads the hosted app, stores the auth token with
`safeStorage`, and only exposes validated IPC for token, device info, notifications, printing,
sync state and updates. The desktop shell does not create a second business database.

## M-Pesa and payments

`PaymentProviderManager` registers only sandbox/manual providers: `mpesa_sandbox`,
`card_sandbox`, `bank` and `manual`. The callback pipeline validates HMAC signatures, matches the
payment, validates amount/currency/ownership and processes idempotently. Tenant Daraja credentials
are stored encrypted in `tenant_payment_settings`, but there is no live Daraja OAuth/STK adapter,
transaction-status enquiry, reversal or provider-level reconciliation yet.

## Production and deployment limits

Production hosts, live schema, deployment process, provider credentials and production data were
not accessed. The production checklist documents owner/infrastructure actions still outstanding.
Two untracked files containing GitHub token strings were found in `backend/`; they are outside git
but must be removed and rotated. Do not treat local `.env`, historical browser reports or seeded
demo records as production evidence.
