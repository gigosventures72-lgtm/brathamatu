# Phase 0 — Repository, architecture and production audit

**Audit date:** 2026-11-21  
**Status:** Blocked; static inspection is complete, but acceptance is blocked by unavailable local runtimes and browser services.  
**Scope:** Static inspection of the supplied workspace and project documentation. No application
code, database, or production system was changed.

## Executive summary

The repository is not an empty stocktake application. It contains a mature Laravel multi-tenant
stocktaking/POS platform, an existing React/TanStack application, offline count synchronization,
RBAC, reporting, integrations, and a large public-site/marketing subsystem. The newly supplied
adaptive-platform master plan is a broader target: several phases have substantial existing
foundations, but multi-activity business profiles, a capability/configuration control plane, adaptive
industry workflows, PWA installation, Electron, release management, and platform device management
are not established by the code inspected.

The safe approach is to extend existing modules, not replay the older stocktake phases or create
parallel POS/catalogue/finance systems. Phase 1 should not be scoped until the owner reviews this
audit and the current baseline can be run and browser-checked.

## Evidence and limits

### Inspected

- New master plan and stocktake-specific master plan.
- Repository `README.md`, `docs/BACKLOG.md`, `docs/VERIFICATION_2026-11-15.md`,
  `docs/ERD.md`, `docs/PRODUCTION_CHECKLIST.md`, API OpenAPI file, phase reports, and E2E config.
- Laravel route definitions, tenant and RBAC models/migrations/seeder, frontend onboarding/router,
  Composer/npm manifests, migration filenames, and application model inventory.
- Local `.env` **only for non-secret environment indicators**: `APP_ENV=local`, MySQL on
  `127.0.0.1:3307`, database name `panda_stocktake`. No credentials were read or exposed.

### Not verified in this environment

- `php`, `node`, `npm`, and `git` are not available in the command environment or the documented
  expected locations (`C:\php84`, XAMPP PHP, and standard Node/Git install paths).
- The Laravel API (`127.0.0.1:8000`) and Vite frontend (`127.0.0.1:5173`) were not running.
  HTTP health/front-end probes failed to connect; opening the app in the integrated browser returned
  `ERR_CONNECTION_REFUSED`.
- Consequently no current backend, Vitest, TypeScript/build, route-list, OpenAPI contract, or
  Playwright result can be claimed. The 2026-11-15 reports are historical evidence, not a current
  run.
- The database schema was not queried. Findings below are based on migrations/models, not a live
  database introspection. No migration or seeder was run.
- `.git` metadata exists and points to branch `main`, but `git` is unavailable; working-tree status
  and uncommitted changes could not be established.

## Verified current state

1. **Backend/API:** Laravel 13 application with Sanctum, API routes grouped under `/api/v1`,
   tenant/platform/workforce route areas, Form Requests, middleware, services, and an OpenAPI
   contract test.
2. **Frontend:** React 19 + TypeScript + Vite, TanStack Router/Query, Zod v4, role-aware routes and
   real API clients. Playwright E2E specs and Vitest tests are present in the repository.
3. **Tenant/business:** tenants, memberships, branches, departments, warehouses, stock locations,
   invitations, branch scopes, tenant settings and onboarding exist. Tenant `industry` is a
   nullable free-text value and `operating_mode` is a single setting; no multi-activity relation or
   approved industry taxonomy was located.
4. **Existing commercial/operational platform:** catalogue/import/versioning, inventory snapshots
   and movements, stocktaking lifecycle, workforce, finance ledger, payouts, POS, external
   integrations, reporting, support, notifications, and marketing workflows have existing
   migrations, models, services, screens, tests, and historical browser reports.
5. **Existing offline work:** indexed local count data, sync logic, conflict handling and device
   session records exist. This is not evidence of an installable PWA or Electron desktop client.
6. **PWA/Electron/release management:** no frontend `public/` directory was found; searches did not
   locate a service worker, web manifest, Electron runtime/`BrowserWindow`, or a download/release
   management module. `electron-to-chromium` in a lockfile is transitive metadata, not an Electron
   application.
7. **Production readiness:** the checklist records owner/infrastructure actions still pending,
   including legal/accounting sign-off, staging topology, production provider cut-over, and
   penetration testing.

Detailed artifacts:

- [Current-state architecture](CURRENT_STATE_ARCHITECTURE.md)
- [API contract inventory](API_CONTRACT_INVENTORY.md)
- [Database/entity inventory](DATABASE_ENTITY_INVENTORY.md)
- [Role/permission matrix](ROLE_PERMISSION_MATRIX.md)
- [Implementation gap matrix](IMPLEMENTATION_GAP_MATRIX.md)

## Documentation drift to resolve during normal phase delivery

- `docs/ERD.md` describes an early baseline and labels identity/tenancy as a planned phase, while
  migrations and models show those systems implemented. It is not a complete current ERD.
- `docs/VERIFICATION_2026-11-15.md` is explicitly a dated audit snapshot. README and phase reports
  include later claims and different suite totals; none is a substitute for rerunning tests now.
- OpenAPI currently contains 357 distinct path keys by static YAML inspection. The older Phase 21
  report states 219 paths / 273 operations. Runtime route parity could not be checked, so the
  discrepancy must be resolved by the contract test once PHP is available.
- `docs/BACKLOG.md` describes the earlier stocktake/platform roadmap and follow-up tasks. It is not
  equivalent to the new 17-phase adaptive-platform plan; use the task list in this folder for the
  new plan and keep the older backlog intact.

## Risk register

| Risk | Evidence / impact | Required control |
|---|---|---|
| Regression from duplicating completed modules | Existing catalogue, POS, inventory, marketplace and count modules are extensive | Trace call sites/contracts first; extend in place and preserve old flows |
| New master assumptions conflict with deployed behavior | Current production topology/data were not accessible | Treat live behavior as authoritative; obtain owner approval before schema/data changes |
| Phase gates cannot currently be demonstrated | PHP/Node/Git absent; both app servers unavailable | Restore supported local toolchain and isolated DB, then run tests and browser suite |
| API contract documentation may be stale | Static path count conflicts with historical route-count report | Run route:list and `OpenApiContractTest`; reconcile docs without silently removing paths |
| Industry field is currently unstructured | `tenants.industry` and onboarding accept text | Introduce taxonomy/activity mapping additively; preserve current values and tenant behavior |
| PWA/Electron scope can expand data exposure | Existing offline count cache is narrow and scoped | Define cache allowlist, device lifecycle, encryption/retention, and sync threat model before implementation |
| Production readiness is incomplete | Pending owner/infrastructure checklist items | Keep live providers, rollout, and production migration actions approval-gated |

## Phase 0 exit gate

**Not passed.** The current codebase has been statically inspected, but current test/browser evidence is
unavailable and the master plan requires owner approval of verified findings and Phase 1 scope.
Proceeding to Phase 1 implementation now would violate the phase gate. First restore the documented
PHP/Node toolchain and local services, rerun the existing suites, and browser-smoke the current app.
Then review this gap matrix and approve a narrowly scoped Phase 1 brief.
