# Current-state architecture inventory

**Evidence date:** 2026-11-21. Static source inspection only; runtime topology and live database
were not reachable.

## Runtime and boundaries

| Layer | Current implementation | Evidence |
|---|---|---|
| Backend | Laravel 13, PHP requirement `^8.3`, Sanctum, service/controller/request/resource layers | `backend/composer.json`, `backend/routes/api.php` |
| Frontend | React 19, TypeScript, Vite, TanStack Router/Query, Zod v4 | `frontend/package.json`, `frontend/src/app/router.tsx` |
| API | Versioned REST routes under `/api/v1`; tenant context is server-validated | `backend/routes/api.php`, `docs/api/openapi.yaml` |
| Data | MySQL configured locally on port 3307; Redis is documented for cache/queue | local non-secret `.env` indicators, `README.md` |
| Public website | Laravel-rendered public site; staff/admin application is React | `README.md`, `backend/resources/views`, Vite proxy config |
| Browser tests | Playwright E2E specs, Vitest frontend tests; configured Chromium project | `frontend/playwright.config.ts`, `frontend/e2e/` |

The documented target is a modular monolith. No evidence supports splitting the system into
microservices or introducing a second business-data database.

## Existing domain modules

- Identity and tenancy: users, memberships, tenant settings, invitations, scoped roles and overrides.
- Organisation: branches, departments, warehouses, stock locations, zones, bins and user branch
  scopes.
- Catalogue: products, variants, barcodes, units/conversions, categories, imports, declarations,
  versions and pricing policies.
- Inventory: balances, movements, batches, serials, cut-offs and snapshots.
- Stocktaking: request/quote/job lifecycle, SOP, assignments, count sessions/entries/revisions,
  evidence/exceptions, offline sync, QA, recount, tenant review, disputes and schedules.
- Finance: payments/callbacks/allocations, double-entry journals, reconciliation, refunds, earnings,
  payout batches and approvals.
- POS: terminals, shifts, sales/receipts, customers, suppliers, purchases, returns, transfers and
  POS-to-stocktake commissioning.
- Integrations and platform: external POS/ERP connections, mappings, sync/conflicts/webhooks,
  reports, support, notifications, and public-site/marketing CMS/SEO/campaign/analytics/automation.

## Tenant and industry model

`Tenant` is the primary tenant aggregate and relates to users, memberships, branches, settings,
catalogue, inventory, jobs, POS, schedules and integrations. The current schema has a nullable
`tenants.industry` string and a single `operating_mode` string (`manual`, `external`, or
`brathamatu_pos`). Registration/onboarding collects these fields.

No separate business-activity association, versioned industry taxonomy, capability registry, or
tenant capability entitlement model was found in the inspected application code. `tenant_settings`
is a tenant key/value store and should be assessed for reuse, but it does not itself establish the
versioned/scope-aware control plane specified by the new master plan.

## Existing offline and delivery boundaries

The worker count app has IndexedDB-backed offline data, sync batches/conflicts, and device audit
records. The PWA and encrypted offline count flow are implemented in Phases 10–11. Phase 12 is
adding an Electron shell around the shared hosted frontend; its URL, signed release pipeline, and
trusted update feed remain deployment inputs. The desktop shell must not create a second business
database or clear the persistent Chromium profile during updates.

## Production and deployment limits

The local `.env` indicates a local app environment and MySQL port 3307; secrets were not read.
Production hosts, live schema, deployment process, provider credentials and production data were
not accessed. The production checklist documents owner/infrastructure actions still outstanding.
Do not treat local `.env`, historical browser reports, or seeded demo records as production evidence.
