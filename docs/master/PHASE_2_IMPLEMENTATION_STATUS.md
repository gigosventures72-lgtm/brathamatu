# Phase 2 — Capability, entitlement and configuration engine

## Status

**Passed.**

The Phase 2 capability, entitlement and configuration control plane is implemented and verified
against the isolated local SQLite environment. Phase 3 may begin only after an owner review of this
evidence if they elect to advance the implementation queue.

## Implemented scope

- Added the capability registry, dependency/conflict relationships, explicit tenant entitlement
  records, versioned configuration packs, scoped settings and immutable configuration versions,
  configuration change records, and global/tenant feature-flag storage.
- Added seeded baseline capabilities and entitlement definitions without automatically granting
  existing or new tenants access. Tenant module selections remain separate from commercial grants.
- Kept entitlement checks separate from RBAC permissions and added an opt-in entitlement middleware;
  no existing routes were gated by newly seeded entitlements.
- Added configuration resolution from platform and industry defaults through assigned packs,
  tenant, activity, branch, department and terminal overrides. Tenant ownership and location/activity
  associations are checked when resolving settings.
- Added validated configuration proposals, risk-based maker-checker approval, stale-change checks,
  audited decisions, immutable snapshots, and rollback proposals that create a new version.
- Added pack dependency/conflict and entitlement checks, assignment approval for non-auto-applied
  changes, and feature-flag rollout evaluation with approval for high-risk enablement.
- Added platform permissions, audited API endpoints, a Lovable configuration-center route, frontend
  query/mutation schemas, and Phase 2 OpenAPI entries.
- Added focused backend feature tests for scope precedence and tenant isolation, separate
  entitlement/permission checks, dependency validation, approval, rollback, pack assignment and
  feature-flag maker-checker behavior.

## Verification evidence

| Gate | Result |
|---|---|
| Workspace/static review | Reviewed the Phase 2 migration, services, controllers, routes, UI, seeder, and focused tests. |
| Backend feature tests | **Passed:** `4` tests, `29` assertions in `CapabilityConfigurationControlPlaneTest`. |
| Frontend build | **Passed:** Lovable/Vite/TanStack frontend served successfully and compiled the route tree. |
| Browser verification | **Passed:** authenticated to the Lovable app as the seeded Super Admin and exercised the configuration-center routes. |
| Production changes | None. No production migration, seed, deployment, or live-provider action was performed. |

## Browser scenarios verified

- Super Admin authentication at `/login` and redirection to `/app`.
- Direct navigation to `/platform/configuration`.
- Overview cards loaded live API data: 7 capabilities, 1 configuration pack, 0 pending approvals and
  5 configuration rules.
- Entitlements tab loaded all registry entries. The `pos.sales` entitlement was granted for
  `Demo Enterprise` and the UI confirmed permissions remained unchanged.
- Configuration tab submitted a high-risk `tax.rate = 12.5` change for tenant scope. The UI showed
  independent approval required and the change appeared in the Approvals tab as `pending`.
- The pending tax change was rejected through the browser. The UI confirmed it was not applied and
  the pending list became empty.
- Feature-flags tab created `browser.verify.flag` disabled, then enabled it successfully with 100%
  rollout and audited state messaging.
- Configuration packs tab loaded the published Retail baseline v1 and exposed capability
  dependencies; version history showed no configuration versions for the selected tenant.

## Exit gate

- Configuration changes are versioned and audited in the backend; sensitive changes remain pending
  and were not visible as active values after browser rejection.
- Entitlements and RBAC permissions are separate. The browser grant changed only the tenant
  entitlement and explicitly showed that permissions were unchanged.
- Sensitive tax and feature configurations require approval or remain inactive rather than applying
  automatically.
