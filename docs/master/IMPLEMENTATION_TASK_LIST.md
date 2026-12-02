# BrathaMatu Adaptive Platform — phased implementation task list

Source of truth: [`BRATHAMATU_MASTER_IMPLEMENTATION.md`](../../BRATHAMATU_MASTER_IMPLEMENTATION.md).
The existing [`BRATHAMATU_STOCKTAKE_MASTER_IMPLEMENTATION.md`](../../BRATHAMATU_STOCKTAKE_MASTER_IMPLEMENTATION.md)
remains the stocktake-specific operating baseline; this plan extends it rather than replacing it.

## Execution rules

- Work strictly in phase order. Implement only gaps confirmed by the Phase 0 audit; reuse existing
  modules and preserve API, data, tenant, financial, and permission behavior.
- Do not deploy, migrate production data, seed production, or activate live payment/provider actions.
- For every implementation phase, run the focused backend/frontend checks, then exercise the changed
  workflow in a real browser against an isolated local or staging-equivalent environment.
- Save test output and browser evidence in the phase report/evidence folder. Do not mark a phase
  complete or start its successor until its evidence is reviewed and its exit gate is met.
- A failed or unavailable check blocks progression; record the blocker instead of claiming acceptance.

## Phase queue

| Phase | Scope | Status |
|---|---|---|
| 0 | Repository, architecture, API, database, permissions, production and browser baseline audit | Approved for Phase 1 — owner authorized the scope; isolated runtime/browser baseline verified; production connectivity not tested |
| 1 | Tenant and business foundation; multi-activity model and compatibility | Passed — implementation and exit gates verified; see [Phase 1 report](./PHASE_1_TENANT_BUSINESS_FOUNDATION_REPORT.md) |
| 2 | Capability, entitlement, configuration, versioning, approvals and flags | **Passed** — focused backend tests, Lovable route/build and isolated browser scenarios verified; see [Phase 2 status](./PHASE_2_IMPLEMENTATION_STATUS.md) |
| 3 | Catalogue foundation and safe intelligence/recommendations | **Passed** — existing catalogue/import/variant foundation verified plus attributes, deterministic signals, recommendation approval/rejection and Lovable browser verification; see [Phase 3 report](./PHASE_3_CATALOGUE_INTELLIGENCE_REPORT.md) |
| 4 | Shared adaptive POS engine | **Passed** — shared terminal profiles, cart persistence, server-authoritative pricing, idempotent sales/shifts and POS browser verification passed; see [Phase 4 report](./PHASE_4_SHARED_POS_ENGINE_REPORT.md) |
| 5 | Initial industry POS experiences | **Passed** — retail, restaurant, wholesale, salon and hardware profiles validated through the shared POS engine and browser terminal controls; see [Phase 5 report](./PHASE_5_INDUSTRY_POS_REPORT.md) |
| 6 | Adaptive stocktaking profiles and workflows | **Passed** — versioned count profiles, frozen session snapshots, blind/guided controls, offline sync and QA/recount regression suites verified; see [Phase 6 report](./PHASE_6_ADAPTIVE_STOCKTAKE_REPORT.md) |
| 7 | Marketplace and financial settlement | **Passed** — quote/deposit/payment, signed callbacks, double-entry ledger, reconciliation, refunds, payout maker-checker and no-live-money safeguards verified; see [Phase 7 report](./PHASE_7_MARKETPLACE_SETTLEMENT_REPORT.md) |
| 7 | Marketplace and financial settlement | Pending |
| 8 | Mixed businesses and broader industry profiles | **Passed** — activity/terminal assignment, shared/separated catalogue policy, conflict detection/resolution and tenant isolation tests verified; see [Phase 8 report](./PHASE_8_MIXED_ACTIVITY_REPORT.md) |
| 9 | Role dashboards and operational reporting | **Passed** — tenant/platform/workforce workspace routing, live analytics/report APIs, permission-gated navigation and reporting/support regressions verified; see [Phase 9 report](./PHASE_9_ROLE_DASHBOARD_REPORT.md) |
| 10 | PWA foundation | **Passed** — manifest, install icons, persistent install banner/help, safe static-only service-worker caching, offline fallback and deferred update behavior verified; see [Phase 10 report](./PHASE_10_PWA_FOUNDATION_REPORT.md) |
| 11 | Offline stocktaking and synchronization | **Passed** — encrypted user-bound browser storage, immediate queued-edit rendering, retry/idempotent sync, and offline submission gates verified; `OfflineSyncTest` (8 tests/96 assertions), focused frontend tests (3), production build, and the local browser entry/revision/reconnect flow passed. Offline top-level navigation reload was not claimed because Vite dev has no offline shell; storage reload was verified separately. See [Phase 11 browser evidence](../evidence/phase-11/browser-walkthrough.md). |
| 12 | Electron desktop shell | **In progress** — secure hosted-app shell implemented; installer/browser gates remain open; see [Phase 12 status](./PHASE_12_ELECTRON_DESKTOP_STATUS.md) |
| 13 | Download centre and release management | **In progress** — release APIs, permissions and pages are implemented; route/build/lint checks passed and the public download page was smoke-tested locally. Approved artifact hosting, cryptographic signature verification, release success/rollout telemetry/feed and authenticated workflow verification remain open; Phase 14 adds only generic device-level updater-failure counts. See [Phase 13 status](./PHASE_13_DOWNLOAD_CENTER_STATUS.md) |
| 14 | Super Admin device and application management | **In progress** — device registration, token revocation/reauthentication, limited telemetry, RBAC and the platform page are implemented; PHP/Node tests and authenticated browser verification are blocked by unavailable runtimes/local preview. See [Phase 14 status](./PHASE_14_DEVICE_MANAGEMENT_STATUS.md) |
| 15 | Existing tenant migration and controlled rollout | Pending |
| 16 | Hardening and continuous improvement | Pending |

## Phase gates

Each phase brief must capture objective, scope/exclusions, verified dependencies, schema/API/UI
impact, permissions, migration and rollback plan, tests, browser scenarios, evidence, and approval.
Phase 0 is audit-only. It must not change application code or production data. The owner reviews the
verified findings and approves the smallest safe Phase 1 scope before implementation starts.

Operational status is tracked in the session task list as well as this committed checklist; update
both when a phase changes status.
