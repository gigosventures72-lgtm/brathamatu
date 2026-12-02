# Adaptive-platform implementation gap matrix

**Evidence date:** 2026-11-24. Statuses are based on source inspection and the phase reports; unverified runtime
behavior is not marked accepted.

| New-plan phase | Current state | Safe interpretation |
|---|---|---|
| 0 — Audit | Partial; static inspection complete, execution/browser baseline unavailable | Keep open until tools/services, test evidence, and owner review are complete |
| 1 — Tenant/business foundation | Tenants, branches, onboarding, free-text industry and one operating mode exist; no multi-activity association/taxonomy located | Extend tenancy additively; preserve legacy values and behavior |
| 2 — Capability/configuration engine | Tenant settings, pricing policies, RBAC and audit exist; no dedicated capability/entitlement registry, versioned config packs, dependencies/conflicts or config approval engine located | Build shared control plane only after Phase 1 data model is approved |
| 3 — Catalogue/intelligence | Mature catalogue, import, versioning, declaration and pricing exist; recommendation/classification approval workflow not located | Reuse catalogue snapshots; add explainable recommendations without automatic master-data changes |
| 4 — Shared adaptive POS | POS terminals, pricing/search, sales, payments/receipts, shifts, back office and stock movements exist | Stabilize/refactor shared terminal profile only where a verified gap requires it |
| 5 — Initial industry POS | Demo data covers different businesses; current onboarding has a free-text industry, not configurable workflows | Avoid treating demo tenants as adaptive industry support; scope initial profiles explicitly |
| 6 — Adaptive stocktaking | Full count engine, offline sync, QA/recount/review exist | Extend with activity/count profiles; do not rebuild core count or blur expected vs physical stock |
| 7 — Marketplace/settlement | Quotes, deposits, sandbox payments, journals, reconciliation, refunds and payouts exist | Preserve financial contracts; live provider/legal/accounting activation remains owner-gated |
| 8 — Mixed business profiles | One tenant can have multiple branches; multi-activity model not located | Add activities to existing tenant/org context, not separate tenants/accounts |
| 9 — Dashboards/reporting | Role-aware screens, reports, analytics, support and notifications exist | Add capability/activity-aware navigation/reporting only after control-plane design |
| 10 — PWA | React app exists; no manifest/service worker/public directory located | PWA installation/caching/security is new scope; define explicit data cache policy |
| 11 — Offline sync | Count-only offline packages, IndexedDB queue, sync/conflict/device audit exist | Extend only for approved workflows; revalidate browser, tenancy, retention and conflict semantics |
| 12 — Electron | In progress: isolated hosted-app shell, OS-backed auth token storage, native downloads/printing/notifications/tray, and platform packaging are being added | Shared frontend/API only; the production URL is supplied and set in the validation workflow; signed installers/notarization and a trusted update feed remain release gates |
| 13 — Download/release management | Release metadata API, platform authorization, public stable-download page, channel/rollout fields, pause/resume/withdraw controls and manager UI implemented. Local route/build/lint checks pass; release data and authenticated manager flow were not verified against a running API. Artifact host allowlist is empty by default; signature review is a manual attestation. Phase 14 adds generic device updater-failure aggregates, but not release success/rollout telemetry or a trusted feed. | Do not publish production artifacts. Select and configure a controlled HTTPS artifact host, automate signature verification, connect a trusted feed and release-level success/rollout telemetry, and verify the authenticated workflow. The app origin is not an artifact host. |
| 14 — Device management | General registry, user/tenant association, device-bound desktop tokens, revocation/password reauthentication, allowlisted sync/update telemetry, platform analytics and management UI implemented; focused runtime and authenticated browser checks are blocked | Keep in progress until backend/Electron/frontend checks and isolated browser verification confirm tenant association, platform-only access, token invalidation, reauthentication and telemetry shape; see [Phase 14 status](./PHASE_14_DEVICE_MANAGEMENT_STATUS.md) |
| 15 — Tenant migration | Many additive migrations exist; no approved migration for activity/taxonomy mapping found | Requires resumable, reversible, measured backfill and compatibility plan; never run on production here |
| 16 — Hardening | Existing security headers/rate limits/health/retention/backup/runbooks and local evidence are documented | Verify current baseline; complete pending staging/legal/provider/on-call/penetration-test actions |

## Recommended sequencing

The new master sequence is directionally valid, but existing module maturity changes the
implementation approach: first close Phase 0 evidence and runtime blockers; then implement a minimal
tenant/activity compatibility layer; then capability/configuration foundations; thereafter make
small, measured extensions to catalogue/POS/stocktaking/marketplace and role experiences. PWA,
offline expansion, Electron, releases/devices, tenant migration and hardening remain explicitly
gated. Do not mark an entire new phase complete merely because its underlying older module exists.
