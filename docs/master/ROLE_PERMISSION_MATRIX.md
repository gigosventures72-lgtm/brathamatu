# Role and permission inventory

**Evidence date:** 2026-11-21. Static inspection of `backend/database/seeders/RbacSeeder.php` and
API route middleware; no seeded/live permission data was queried.

## Existing scope model

Role scopes in the schema/seeder are `platform`, `tenant`, and `workforce`. Permissions are named
slugs; user-role and permission-override records may be tenant-scoped. API routes use permission
middleware and platform/workforce role middleware. This is an existing RBAC foundation to extend,
not replace with a second authorization system.

## Existing roles (representative groups)

| Scope | Roles present in seeder |
|---|---|
| Platform | Super Admin, Platform Owner/Director, Operations Manager, Job Reviewer, Workforce Manager, Stock-taking Supervisor, Finance Manager/Officer, Support Manager/Agent, Auditor/Compliance, Integration Administrator, Content/Marketing Manager, Content Editor/Publisher, SEO Manager, Read-only Executive, Lead Agent, Marketing Integration Administrator |
| Tenant | Business Owner/Administrator, Business Finance Manager, Branch Manager, Inventory Manager, Stock Controller, Department/Warehouse Manager, Job Requester, Results Reviewer, Tenant Auditor, POS Manager/Cashier, Tenant Read-only User |
| Workforce | Applicant, Trainee, Verified/Professional/Senior Stock Taker, Workforce Supervisor, Agency Manager/Stock Taker |

The seeder is the static source for default role-permission assignments. Runtime overrides and
resource policies must also be inspected and tested; role names alone do not prove access.

## Permission families observed

- Tenant, branch, catalogue, inventory, stocktake request/quote/job/count/results/dispute.
- Finance invoice/payment/refund/ledger/payout.
- POS sales/refunds/shifts/management.
- Reports, export, audit, settings, integration, pricing.
- Workforce, assignment, SOP, check-in, QA, verification, earnings.
- CMS/media/SEO/blog, Google/Meta integrations, social, campaigns, analytics, automation, leads,
  and support.

## New-plan roles and authorization gaps

The current model has broad platform, tenant and workforce responsibilities, but no verified
configuration-centre capability/entitlement permissions, device/release administrator scope, or
fine-grained approval permissions for industry/activity configuration. These should be added only
after a permission matrix maps actions, data scope, maker-checker rules, tenant visibility, and
audit events. Tenant/worker financial confidentiality and existing stocktaker quantity-only
permissions must remain unchanged.

## Authorization gate for every phase

- Enforce tenant scope server-side; never trust a tenant ID, activity, branch, device, or role from
  the client without membership/policy verification.
- Separate permission checks from subscription/capability entitlements.
- Add positive and negative tests for each new action and cross-tenant access.
- Audit sensitive configuration, financial, device, release, approval and export actions.
- Browser-test the correct allow and deny paths using roles from the seeder or isolated fixtures.
