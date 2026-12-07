# Adaptive-platform implementation gap matrix

**Evidence date:** 2026-12-04. Statuses are based on source inspection plus local test/build runs
documented in [Phase 0](./PHASE_0_REPOSITORY_AUDIT.md). Runtime browser E2E and live-database
verification remain outstanding; unverified runtime behavior is not marked accepted.

| New-plan phase | Current state | Safe interpretation |
|---|---|---|
| 0 — Audit | Complete for static/local execution: 557 routes load, backend 412 tests pass with required extensions, frontend build passes, Electron 5/5 pass, frontend Vitest 70/70 passes; browser E2E and live DB not run | Keep open until the token leak is removed and an isolated local stack is browser-smoked |
| 1 — Tenant/business foundation | Tenants, branches, departments, warehouses, stock locations, free-text legacy industry, onboarding and multi-activity tables (`tenant_activities`, `branch_activities`, `department_activities`) exist; industry taxonomy seeded | Extend additively; preserve legacy industry values and current tenant behavior |
| 2 — Capability/configuration engine | Capabilities, entitlements, configuration packs/rules/versions, feature flags, pricing and stocktake policy exist at platform level; `EnsureCapabilityEntitlement` is registered but not applied to routes | Apply entitlements to module routes before claiming module enforcement |
| 3 — Catalogue/intelligence | Mature catalogue, import/template/versioning, declarations, attributes, pricing and recommend/approve workflow exist; Phase 1 added hybrid `product_activities` and per-variant activity prices | Reuse; extend UI for assignment editing in Phase 3/4 |
| 4 — Shared adaptive POS | Terminals, profiles, search, sales, split payments, receipts, shifts, returns, transfers, purchases and stock movements exist; idempotency present; Phase 4 adds member activity scopes and a POS activity selector with safe cart switching | Stabilize; add discount policy without replacing the engine |
| 5 — Initial industry POS | 20+ industry profile guides and terminal profile keys exist; onboarding captures category/activity; Phase 4 adds POS-time activity selection and switching | Distinguish registration-time activity from POS-time selection |
| 6 — Adaptive stocktaking | Full count engine, encrypted offline sync, QA/recount/review and count profiles exist | Extend with activity/count-profile scope; do not rebuild the count core |
| 7 — Marketplace/settlement | Quotes, deposits, sandbox payments, journals, reconciliation, refunds and payouts exist; M-Pesa is sandbox-only | Preserve financial contracts; live Daraja and provider reconciliation remain credentialed work |
| 8 — Mixed business profiles | Activity foundation exists; Phase 1 added activity-scoped products, activity-tagged POS/stock records and server-side activity resolution; Phase 4 adds member activity scopes and the POS activity selector | Review reporting filters |
| 9 — Dashboards/reporting | Role-aware navigation, reports, analytics, support and notifications exist | Add activity-aware reporting after activity context is recorded on transactions |
| 10 — PWA | Manifest, icons, supervised service worker, offline fallback, update detection, install page and tests exist | Do not cache API/auth data; add installation registration if analytics are required |
| 11 — Offline sync | Count-only job packages, AES-GCM encrypted IndexedDB queue, idempotent bootstrap sync, retries/conflict records and heartbeats exist | Extend only for approved workflows; revalidate retention and multi-device semantics |
| 12 — Electron | Hosted-app shell with context isolation, sandbox, guarded navigation, validated narrow IPC, `safeStorage` tokens, notifications, printing, update gating on unsynced work, packaging config and 5 passing security tests | Signed installers/notarisation, artifact host and trusted update feed remain release gates |
| 13 — Download/release management | Public `/download`, public release catalog, release channels, publish/pause/resume/withdraw, rollout percent, minimum version, SHA-256 and signature review exist; release success/rollout telemetry absent | Do not publish production artifacts without a configured HTTPS host and verified signatures |
| 14 — Device management | Desktop registry with tenant/user/platform/version/last-seen/last-sync, update-failure counters, revocation, forced reauth and token invalidation exists; analytics by platform/version; PWA installations and installation growth absent | Verify authenticated browser flow; add PWA identity only with a non-fingerprinting design |
| 15 — Tenant migration | 65 additive migrations; Phase 1 activity-scope migration includes a chunked, conservative backfill and reversible `down()`; Phase 2 adds Google identity and domain verification; Phase 3 adds invitation/member scope tables | Rehearse on an isolated copy of production data; never run on production here |
| 16 — Hardening | Security headers, rate limits, health checks, audit log, retention docs and runbooks exist; leaked `ghp_` token files on disk, module entitlement not enforced | Rotate tokens, close the enforcement gaps, complete staging/penetration-test actions |
| 17 — Google authentication | Complete locally in Phase 2: OAuth 2.0 Authorization Code + PKCE, existing-account linking, one-time exchange code, no Socialite; unknown emails routed to registration; 6 feature tests | Live Google credentials and browser flow remain unverified; configure `GOOGLE_AUTH_*` before use |
| 18 — Tenant operations | Complete locally in Phase 3: multi-branch/activity/department invitation and member scopes, cross-tenant validation, deactivation guards for branches/departments/warehouses/locations, registration number and tax PIN; 5 feature tests | Browser E2E outstanding |
| 19 — Activity enforcement and POS selection | Complete locally in Phase 4: member activity/department scopes enforced for POS search/sale/purchase/transfer, activity and department directories filtered, out-of-scope updates return 403, `GET /pos/activities`, POS selector and safe cart switching; 3 new backend tests | Browser E2E and live-database checks outstanding |

## Cross-cutting gaps

| Gap | Evidence | Priority |
|---|---|---|
| POS activity selector/enforcement | Closed locally in Phase 4: member activity scopes filter POS search, sale, purchase and transfer activity context; `GET /pos/activities` drives the selector; cart switching requires confirmation | Closed locally |
| Cashier discount approval | Closed locally in Phase 5: `discount_policies` and `pos_discount_requests` tables, `DiscountService` with policy caps/priority/approval TTL, server-side recalculation and consumption on sale creation, audit events, RBAC (`pos.discount.approve`), POS discount dialog and back-office approval queue; legacy per-line `discount_amount` remains accepted unchanged | Closed locally |
| Branch/location deactivation blockers | Closed locally in Phase 3: active terminals/open shifts/stock block branches; assigned members block departments; stock blocks locations; active locations/stock block warehouses | Closed locally |
| Invitation scope breadth | Closed locally in Phase 3: multi-branch, activity and department scopes on invitations and members, tenant-validated | Closed locally |
| Scanner/printer abstraction | Inline barcode input; page printing only | Medium |
| Module entitlement enforcement | Middleware unused on routes | Medium |
| Custom-domain ownership | Closed locally in Phase 2: DNS TXT claim/verify/disconnect endpoints, injectable resolver, platform-domain and cross-tenant guards, audit events; 6 feature tests | Closed locally |
| Super Admin provisioning recovery | Registration attempt events only; no retry/status UI | Medium |
| PWA analytics/installation registry | No installation records | Low |
| Frontend test environment | Resolved: Vitest does not copy storage globals and Node 26 shadows `localStorage`; `src/test/setup.ts` now bridges jsdom storage to the test global, 68/68 pass | Closed |

## Recommended sequencing

1. Remove/rotate leaked tokens; repair the Vitest environment; browser-smoke an isolated stack.
2. Approve data decisions (activity↔catalogue, POS activity context, discount policy, PWA identity).
3. Enforce activity context in POS and on sale creation (closed locally in Phase 4 with selector and safe cart switching).
4. Discount request/approval with server-side recalculation and audit (closed locally in Phase 5).
5. Tenant operations and deactivation blockers are complete locally (Phase 3); provisioning recovery remains.
6. Add Google authentication.
7. Add scanner/printer services and hardware settings.
8. Add PWA installation and release/sync telemetry.
9. Full E2E regression, staging migration rehearsal, signed release and controlled rollout.

Do not mark a phase complete merely because its underlying older module exists. PWA, Electron,
release/device management, tenant migration and hardening remain explicitly gated.
