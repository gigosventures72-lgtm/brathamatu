# Database and entity inventory

**Evidence date:** 2026-11-21. This is a migration/model inventory, not a live database schema
inspection. No database connection or migration was executed.

## Inventory method

- 47 Laravel migration files are present under `backend/database/migrations/`.
- A static scan found 220 `Schema::create(...)` statements across those files. This is a count of
  migration statements, **not** a count of distinct tables or a claim about the deployed schema.
- Backend Eloquent models are under `backend/app/Models/`; marketing models also use domain
  subfolders. Relationships and migration order must be inspected before any extension.
- `docs/ERD.md` is explicitly an early Phase 1 baseline and is stale for the current code. Do not use
  it as the sole current schema inventory.

## Domain/entity families

| Domain | Existing entities/tables observed in code and migrations |
|---|---|
| Framework / identity | `users`, tokens, sessions, cache/jobs, password resets, `roles`, `permissions`, `role_permissions`, `user_roles`, `user_permission_overrides`, `tenants`, `tenant_memberships`, `tenant_settings`, invitations, terms/acceptances, verifications, `audit_logs` |
| Tenant structure | `branches`, `departments`, `warehouses`, `stock_locations`, `stock_zones`, `stock_bins`, `user_branch_scopes` |
| Catalogue | `catalogues`, `catalogue_versions`, declarations/imports/rows, pricing policies/versions/invoices, products, variants, barcodes, categories, units and conversions |
| Inventory | `inventory_balances`, batches, serials, movements/lines, cut-offs and cutoff-movement links, snapshots/items |
| Stocktake/operations | policies, jobs, status history, quotes, deposits/payments, amendments, assignments/events, SOP templates/versions/job procedures/acknowledgements, checklists/responses, attendance, site check-ins/check-outs, progress events |
| Count/offline/QA | count sessions/locations/entries/revisions/evidence/exceptions/submission locks, unknown-product reports, device sessions, sync batches/conflicts, QA reviews/findings, verification tasks/samples, recount requests, discrepancies/evidence |
| Review/disputes/schedules | tenant result reviews/items, reconciliation reports/items/adjustments, stocktaking disputes/messages/evidence/decisions, schedules and occurrences |
| Finance | accounts, journals/lines, payments/attempts/callbacks/allocations, refunds, reconciliations/items, payout batches/approvals, worker earnings/payouts, prepaid agreements |
| POS/integrations | terminals, shifts, customers, sales/items/payments, receipts, suppliers, purchases/items, returns/items, transfers/items, external integration connections/mappings/runs/conflicts/webhook events |
| Reporting/support/account | report runs, support tickets/messages, notifications/preferences |
| Public marketing | CMS pages/sections/versions/menus, banners/CTAs/FAQs/testimonials, media assets/folders/usages/versions, SEO metadata/redirects/vitals/structured data, blog/editorial/resources, leads/consents/activities/assignments/exports, OAuth/provider sync records, social/campaign records, analytics/conversions/tracking preferences, automation workflows/steps/runs |
| Registration/domain/email security | tenant domains, domain reservations/settings/allocation logs, registration attempts/events/verification codes, email provider settings/events/delivery logs, password-change events |

The table families above are an architectural map, not a guarantee that every migration-created table
is present in a live database. The exact deployed schema, constraints, indexes, data volumes, and
foreign-key order must be confirmed from an isolated schema dump or approved read-only database
introspection when the database service is available.

## Important existing schema for the target phases

- `tenants.industry` is a nullable string, not an FK to an industry taxonomy.
- `tenants.operating_mode` is a single value; there is no verified business-activity pivot.
- `tenant_settings` is tenant/key/value JSON; no verified configuration-pack/version/approval schema.
- Catalogue versions/snapshots and stocktake request declarations already exist; do not duplicate
  them for recommendations or activity profiles.
- `count_device_sessions` supports count-device auditing, but does not establish a general
  platform-managed device registry or application-release model.

## Phase 1 activity-scope additions (2026-12-04)

Migration `2026_12_04_000100_add_activity_scope_to_catalogue_and_pos.php` adds
`product_activities`, `product_variant_activity_prices` and nullable `activity_id` columns on POS
sale/payment/return/purchase/transfer records plus inventory movements and lines. The same migration
records `pos_sales.activity_resolution`. See
[UPGRADE_IMPLEMENTATION_STATUS.md](./UPGRADE_IMPLEMENTATION_STATUS.md) for the backfill policy.

## Safe next schema work

Before any migration: compare current code and deployed schema, inspect FKs/indexes, preserve legacy
industry/operating-mode values, design additive backfill, and test both fresh and upgrade paths on
isolated databases. No production migration is authorized by this audit.
