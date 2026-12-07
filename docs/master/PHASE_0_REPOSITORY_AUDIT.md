# Phase 0 — Repository, architecture and production audit

**Audit date:** 2026-12-04
**Repository:** `brathamatustock depolyment` (branch `copilot/complete-platform-pos-upgrades`, HEAD `c1cd8df`)
**Scope:** Static source inspection, route/schema validation, backend and frontend test runs, Electron security tests and a production build. No application code, database, or production system was changed.
**Status:** Static and local-execution audit complete. Browser E2E against a running stack and live-database introspection were not performed. Production actions remain blocked.

## Executive summary

BrathaMatu is a mature Laravel 13 + React 19 multi-tenant platform, not a greenfield product. The repository already contains:

- Multi-tenant identity, RBAC, invitations, branches, departments, warehouses, stock locations, zones and bins.
- Catalogue, inventory, stocktaking lifecycle, workforce, finance ledger, POS, reporting, integrations and a public marketing site.
- A multi-activity foundation (industry taxonomy, `tenant_activities`, branch/department activity links, terminal assignment and catalogue-policy records).
- Encrypted offline count capture with server sync, conflict handling and device sessions.
- An installable PWA (manifest, service worker, offline fallback, update detection).
- An Electron desktop shell with hardened IPC and OS-backed credential storage.
- Public download centre, desktop device registry and desktop release management.

The remaining work is concentrated in **operational enforcement and breadth**, not in rebuilding modules: POS activity selection/enforcement, discount approval policy, live M-Pesa/Daraja, Google authentication, branch/location deactivation guards, invitation scope breadth, reusable scanner/printer services, PWA installation tracking, and some Super Admin analytics.

## Evidence collected in this audit

### Environment used

- PHP 8.4.27 (Windows), Node 26.13.0, npm 11.20.0.
- The default PHP build lacks several bundled-in production builds extensions. Tests were executed with `mbstring`, `openssl`, `pdo_sqlite`, `sqlite3`, `fileinfo`, `curl`, `gd` and `zip` loaded, and `short_open_tag=0`.

### Commands and results

| Check | Result |
|---|---|
| `php artisan route:list` | 549 method routes load successfully |
| Backend PHPUnit (full suite) | **386 tests / 7,180 assertions pass** with required extensions (initial run had 1 error + 1 failure solely because `zip` was not loaded) |
| Frontend Vitest | **53 / 68 tests pass**, 15 fail in 9 files |
| Electron security tests (`npm run desktop:test`) | **5 / 5 pass** |
| Frontend production build (`npm run build`) | **Succeeds** (client, SSR and Nitro output generated) |
| Browser E2E / Playwright | Not run (no running API/web stack) |
| Live database introspection | Not performed (migrations/models inspected only) |

The 15 frontend failures share one cause: `localStorage` is `undefined` inside Vitest's jsdom environment (`jsdom ^20` with Node 26). All failing tests call `localStorage.clear()` in setup; non-storage tests pass. This is a test-infrastructure defect, not evidence that the pages are broken in a browser. Representative failures: Login, Register, Locations, Finance workspace, Tenant stocktake, Workforce pages, Accept Invitation.

### Repository metrics

| Item | Count |
|---|---|
| Migrations | 62 |
| Eloquent models | 174 |
| API/Web controllers | 122 |
| Service classes | 90 |
| API routes (`/api/v1`) + web routes | 549 method routes |
| Frontend route entries | 78 |
| TSX components/pages | 242 |

## Verified current architecture

| Layer | Implementation |
|---|---|
| Backend | Laravel 13.17 (`php ^8.3`), Sanctum tokens, service/controller/request/resource layers, queued mail, audit logging |
| Data | MySQL 8 documented (local port 3307), Redis/Predis documented; SQLite in-memory for tests |
| Frontend | React 19, TypeScript, TanStack Router/Start/Query, Zod 4, Vite 8, Tailwind 4; TanStack Start SPA mode |
| Public site | Laravel-rendered public pages/`/download` plus a React public site with CMS-backed marketing tools |
| Desktop | Electron 45 shell loading the hosted frontend; `electron-updater`; electron-builder packaging |
| Offline | IndexedDB queue with AES-GCM encryption; count-only job packages and batch sync |
| Tenancy | `tenant_id` on tenant entities via `BelongsToTenant`; host resolution and platform/tenant/workforce middleware |
| RBAC | Roles, permissions, per-tenant assignment, per-user overrides, branch scopes; `permission` middleware |
| Control plane | Capabilities, entitlements, configuration packs/rules/versions, feature flags, catalogue pricing, stocktake policy |

## Feature classification (requested capability → current state)

### Already implemented and working

- **Multi-tenant SaaS core:** tenants, memberships, tenant settings, invitations, role/permission model, audit log, platform admin role.
- **Branches:** create/edit, default-branch rule, activate/inactivate (`status`), historical records preserved, audit events.
- **Departments, warehouses, stock locations, zones, bins:** CRUD plus deactivation; history preserved.
- **Catalogue:** products, variants, barcodes, units/conversions, categories, imports/templates (XLSX), versions, declarations, pricing policies, attributes and recommendations.
- **Inventory:** balances, movements, batches, serials, cut-offs and snapshots.
- **Stocktaking:** request/quote/job lifecycle, assignments, SOPs/checklists, count sessions/entries/revisions, evidence/exceptions, QA/recount, tenant review, disputes, schedules.
- **POS:** terminals, shifts, sales, sale items, receipts, split payments, returns, transfers, purchases, customers, suppliers, profile settings and idempotency keys.
- **Offline count capture:** encrypted queue, job-package download, idempotent sync batches, conflict records, retries, device heartbeat.
- **PWA:** `public/manifest.webmanifest`, icons, restricted service worker (no `/api` caching), offline fallback, update detection and PWA install page.
- **Electron:** `contextIsolation`, `nodeIntegration: false`, `sandbox: true`, guarded navigation, narrow IPC with sender checks, `safeStorage` token encryption, notifications, printing, update gating on unsynced work, signed packaging config.
- **Download centre:** `/download` route, public release API, platform detection, artifacts with version/architecture/format/size/SHA-256/signature metadata, release notes and channels.
- **Desktop release management:** draft/publish/pause/resume/withdraw, channels (stable/beta/internal), minimum supported version, mandatory flag, rollout percent, artifact signature review.
- **Desktop device registry:** per-installation/user/tenant record, platform/architecture/version, last seen/sync, update-failure counters, revocation, forced reauthentication, token invalidation middleware.
- **Registration and provisioning:** domain normalization/suggestions/reserved words/availability, reservation with expiry, email/phone verification codes, idempotency keys, transactional tenant creation, initial activities, head-office provisioning, owner account and audit events.
- **M-Pesa (sandbox):** STK-push-shaped sandbox provider, signed-callback pipeline with idempotent processing, amount/currency/ownership validation, sandbox simulation, tenant credential storage (encrypted) and settings UI.
- **Finance:** double-entry journals, reconciliation, refunds, payout batches/approvals, platform finance workspace.

### Partially implemented

- **Multi-activity operations:** schema, taxonomy, activity creation at registration/onboarding, branch/department links, POS terminal assignment and catalogue-policy records exist. There is no POS runtime activity selector, no activity recorded on `pos_sales`, and product retrieval is tenant-wide rather than activity-scoped.
- **Activity catalogue separation:** `tenant_activity_catalogue_policies.catalogue_scope` supports `shared|separated` and conflict detection, but products have no activity association and separated scope does not yet partition catalogue queries.
- **Module selection:** registration/onboarding store `requested_modules` (`pos`, `stocktaking`, `both`); `EnsureCapabilityEntitlement` is registered but not applied to routes, so module access is not enforced server-side.
- **Invitations:** email, role, single branch, expiry, resend, revoke, acceptance and audit exist. Activity/department/multi-branch assignment scopes are absent.
- **Branch/department/location deactivation:** status flags and default-record guards exist; no blockers for open shifts, pending payments, active stocktakes, transfers or unsynchronised work.
- **Discounts:** `discount_amount` exists on sale lines and totals, but the server accepts it directly from the client. There is no discount policy, reason capture, manager approval workflow, expiry or approval audit trail.
- **Custom domains:** `tenant_domains.custom_domain` and host resolution fields exist; no DNS/TXT ownership-verification flow.
- **Super Admin provisioning oversight:** registration attempts record status/events, but there is no Super Admin provisioning-status list or retry action.
- **Device analytics:** totals, active/revoked, by-platform and by-version, last seen/sync and update failures exist. PWA installations, installation growth, sync-health aggregates, release success/rollout telemetry are absent.
- **Hardware:** POS accepts keyboard-wedge barcode input; browser and Electron printing print the current page/receipt. There is no reusable scanner service, camera/Bluetooth/Wi-Fi scanner support, ESC/POS or label-printer support, or hardware settings area.
- **Settings:** tenant branding and M-Pesa panels plus platform capability/configuration centre exist. A unified tenant settings experience for POS/inventory/security/application/finance scopes does not.
- **Product creation:** name, SKU, barcode, brand, category, unit, pricing, options, image, status and audit exist. Activity/branch availability fields do not.
- **Google authentication:** absent for staff/tenant accounts. A Google integration exists only inside the marketing module, and `laravel/socialite` is not installed.

### Missing

- POS activity selector, safe cart switching, activity-scoped product retrieval and transaction activity recording.
- Server-side discount policy and manager approval workflow.
- Live M-Pesa Daraja adapter (OAuth token, real STK push, reconciliation/enquiry/reversal). Current providers are sandbox/manual only.
- Google OAuth sign-up/sign-in and account linking for platform users.
- Reusable scanner abstraction and printer abstraction (including ESC/POS/labels).
- PWA installation registry and PWA analytics.
- Provisioning retry/status UI for Super Admin.
- Deactivation dependency blockers for branches, departments and stock locations.
- Custom-domain ownership verification.

### Requires external credentials or hardware

- Live M-Pesa Daraja credentials (consumer key/secret, passkey, shortcode, callback URL) and a publicly reachable HTTPS callback.
- Artifact HTTPS host, signing certificates/notarisation and a trusted update feed for desktop releases.
- Physical USB/Bluetooth/network scanners and ESC/POS/label printers for compatibility testing.
- Google OAuth client credentials.

### Requires architectural decisions

- Whether products are tenant-shared, activity-scoped, or hybrid; and how `catalogue_scope=separated` is enforced without duplicating products.
- Whether activity context is stored as a first-class `activity_id` on POS sales/lines or only inside `profile_context`.
- Scope and approval thresholds for discounts (role, activity, branch, amount).
- Whether PWA installations should be registered as devices and how they are identified without browser fingerprinting.

## Security and correctness findings

1. **Plaintext GitHub tokens on disk (high).** Two untracked files in `backend/` contain strings beginning `ghp_` (GitHub personal access tokens). They are not tracked by git, but they must be removed from the workspace and revoked. Values were not read into this report.
2. **POS financial inputs trusted from the client (high).** `storeSale` accepts `discount_amount` and `tax_amount` per line and recomputes totals from them. There is no server-side discount policy or approval, contrary to the required cashier-discount workflow.
3. **Module entitlements not enforced (medium).** `requested_modules` is stored but no route uses the `entitlement` middleware; a tenant registered for stocktaking only can still call POS endpoints if it holds the permission.
4. **Activity isolation not enforced (medium).** Product search and sale creation do not validate activity/terminal assignment.
5. **Branch/location deactivation lacks safety checks (medium).** Only the default-record guard exists.
6. **Custom domain mapping lacks ownership verification (medium).**
7. **Test environment drift (low/medium).** Frontend Vitest fails on `localStorage` because `jsdom ^20` is incompatible with the current Node runtime; backend requires extensions that the default Windows PHP build does not enable.
8. **Blade XML declaration fails with `short_open_tag=On` (low).** `resources/views/public/sitemap.blade.php` returns 500 when short tags are enabled. Production should keep `short_open_tag=Off`; the view can also be hardened.
9. **`.env` is present and ignored correctly.** No secrets were copied into this report.

## Documentation drift

- `docs/master/PHASE_0_REPOSITORY_AUDIT.md` (this file) supersedes the 2026-11-21 audit, whose "not located" statements predate the PWA, Electron, release, device and multi-activity work now present.
- `docs/master/IMPLEMENTATION_GAP_MATRIX.md` has been refreshed to the 2026-12-04 state.
- `docs/ERD.md` remains an early baseline and is not a complete current ERD.
- `docs/BACKLOG.md` describes the earlier stocktake roadmap and remains historical.

## Recommended implementation order

1. **Close Phase 0 evidence gaps:** remove/rotate leaked tokens, fix the frontend test environment, run the app and Playwright smoke against an isolated local stack.
2. **Phase 1 data decisions:** approve activity↔catalogue strategy, POS activity context, discount policy model and device identity for PWA.
3. **Activity enforcement:** add `activity_id` to POS sales/lines, enforce terminal/activity assignment server-side, add POS selector and cart-switch warning.
4. **Financial controls:** discount request/approval model bound to cart, server recalculation and audit; then live Daraja adapter behind credentials.
5. **Tenant operations:** invitation activity/department/multi-branch scopes; deactivation blockers; provisioning retry UI.
6. **Authentication:** Google OAuth with verified linking and onboarding.
7. **Hardware:** scanner service and printer abstraction, then device settings and capability detection.
8. **Platform telemetry:** PWA installation registration, release success/rollout metrics, sync health.
9. **Hardening and release:** E2E regression, staging migration rehearsal, signed artifacts and rollout.

## Phase 0 exit gate

**Local verification passed for backend, Electron, build and unit-level frontend checks; browser E2E and live-DB checks remain outstanding.**

Implementation may proceed only after the owner:

1. Reviews this audit and the refreshed gap matrix.
2. Approves the activity/catalogue and discount-policy decisions above.
3. Authorises removal/rotation of the leaked token files.
4. Provides or confirms credentials/hardware for integrations that cannot be tested locally.

No production data, migrations, deployments, M-Pesa transactions or desktop releases were performed during this audit.
