# API contract inventory

**Evidence date:** 2026-11-21. Static inspection only; Laravel route registration and contract tests
were not executable in the available environment.

## Contract shape

- Laravel route group: `/api/v1` (the `v1` prefix is added in `backend/routes/api.php`).
- Authentication: Sanctum bearer tokens for protected API routes.
- Response envelope, request IDs, rate limits and permission middleware are implemented in backend
  middleware/controllers and documented in the existing OpenAPI file.
- OpenAPI version: 3.0.3; title `BrathaMatu Stocktake API`; version `1.0.0`.
- Static YAML inspection found 357 distinct path keys. This conflicts with the historical Phase 21
  report's 219 paths / 273 operations. Do not treat either count as the current registered-route
  count until `php artisan route:list` and `OpenApiContractTest` run successfully.
- `backend/tests/Feature/OpenApiContractTest.php` exists and is intended to enforce API/OpenAPI
  parity.

## Route domains observed

| Domain | Existing API areas |
|---|---|
| Public/auth | Health, domain availability, registration, invitations, workforce sign-up, auth/email verification, public forms, analytics/vitals, articles |
| Tenant | Onboarding, membership/roles, branches/locations, catalogue/imports, inventory/cut-offs/snapshots, stocktaking requests/jobs/review, schedules, POS, integrations, reports, support |
| Workforce | Profile, assignments, earnings, SOP/check-in, count sessions/entries/exceptions/submission, offline sync |
| Platform | Tenant/operations, pricing, jobs/assignments, workforce, QA/recounts, disputes, finance/payouts, reports/support, marketing/CMS/SEO/analytics/integrations |
| Cross-cutting | Notifications/preferences, audit, payment callbacks, integration webhooks |

## New-plan contract gaps

The inspected route definitions expose current tenant/POS/stocktake functionality, but no dedicated
contract group was found for:

- Multi-activity tenant profiles and an industry taxonomy lifecycle.
- Capability registry, entitlement evaluation, configuration pack/version/approval/rollback, or
  configuration-scoped feature flags.
- Catalogue intelligence recommendations and approval actions.
- Industry-profile-specific POS/stocktake configuration endpoints.
- PWA device registration/release delivery, Electron release/download management, or a Super Admin
  device/release workspace.

These are gaps against the new plan, not a recommendation to add routes before verifying existing
services and contract conventions.

## Required verification before API changes

1. Restore PHP and a test database isolated from production.
2. Run `php artisan route:list --path=api/v1` and record actual routes/middleware.
3. Run the existing OpenAPI contract test; reconcile the 357-path static count against generated
   routes and historical docs.
4. For each phase, update OpenAPI and test old and new clients/permissions before browser acceptance.
