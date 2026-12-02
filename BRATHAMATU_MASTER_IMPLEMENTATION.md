# BrathaMatu
## Master Implementation Specification & Phased Delivery Plan

**Document type:** Product, architecture, engineering, migration, QA and rollout master contract  
**Product:** BrathaMatu  
**Status:** Master planning baseline — implementation must begin with Phase 0 audit  
**Primary architecture target:** Existing Laravel 13 backend + existing React/TanStack frontend, subject to repository verification  
**Implementation style:** Incremental, additive, API-contract-preserving, test-driven and release-controlled  
**Audience:** Product owner, Laravel engineers, frontend engineers, QA, DevOps, security reviewers and AI coding agents

---

# 0. How this document must be used

This document is the authoritative implementation baseline for the BrathaMatu universal business, POS, inventory, stocktaking and installable-application programme. It consolidates the business rules, architecture, data model, API boundaries, permissions, adaptive workflows, migration strategy, simulations, security requirements, phases, acceptance criteria and coding-agent instructions.

It is intentionally written as a phased programme. **Do not attempt to implement every phase in one uncontrolled change.**

## 0.1 Mandatory execution rules

1. Start with **Phase 0: repository and production architecture audit**. Do not start by creating migrations, replacing screens or rewriting existing modules.
2. Read the actual Laravel and frontend repositories, current database schema, migrations, routes, controllers, policies, services, DTOs, API documentation, tests, deployment configuration and existing production workflows.
3. Treat the currently deployed application and its database as live systems. Preserve existing tenants, users, role assignments, branches, products, stock, sales, payments, stocktakes, subscriptions, audit records and external references.
4. Do not assume that a route, table, permission, component, service, enum or feature exists because it appears in this specification. Verify the repository first.
5. Do not create duplicate modules, tables, API routes, business logic or frontend components where an existing implementation can be extended safely.
6. Do not silently change API paths, HTTP methods, payload fields, response envelopes, enum values, status meanings, error codes, pagination or permission semantics.
7. Do not use mock data as a substitute for live API integration. Demo fixtures are permitted only in isolated test environments.
8. Do not run production migrations, seed production data, deploy, change DNS, rotate credentials, alter payment integrations or trigger real payments without explicit approval.
9. Implement one phase at a time. Each phase must have a written scope, dependencies, tests, migration/rollback plan and acceptance evidence.
10. If the repository structure differs from this target architecture, document the difference and adapt the plan without pretending that work has been completed.
11. Every new business rule must be enforced server-side. Frontend checks are for user experience only.
12. Preserve backwards compatibility. Where an API contract change is genuinely necessary, document it, coordinate both ends, add compatibility handling or a versioned breaking change, and test old and new clients.
13. Use feature flags or equivalent controlled activation for high-impact capabilities.
14. Do not automatically alter historical transactions, physical stock, cost, tax, balances or financial records as a side effect of configuration changes or migrations.
15. Maintain a clear implementation log: files changed, schema changes, endpoints added/changed, tests run, known gaps and rollback steps.

## 0.2 Priority labels

- **MUST:** required for correctness, security or the agreed product.
- **SHOULD:** strongly recommended unless the audit establishes a valid reason not to.
- **LATER:** deliberately deferred to a later phase or product decision.
- **CONFIGURABLE:** must be controlled by tenant/platform configuration, not hardcoded.
- **APPROVAL REQUIRED:** cannot activate without an authorised human decision.

## 0.3 Source-of-truth hierarchy

1. Existing production data and verified live business behaviour.
2. Existing documented API contract and tested implementation.
3. This master specification for the new target behaviour.
4. Approved phase-specific technical decisions.
5. Coding-agent assumptions — never authoritative.

Where the current system conflicts with this specification, record the conflict, impact, proposed migration and approval requirement. Do not silently overwrite live behaviour.

---

# 1. Product vision and outcomes

BrathaMatu is a multi-tenant SaaS platform that supports businesses with different operating models through one configurable platform. It combines:

- Business onboarding and multi-activity business profiles.
- Tenant-owned product and service catalogues.
- Catalogue intelligence and safe configuration recommendations.
- Point of Sale (POS).
- Inventory and stock movement management.
- Managed stocktaking marketplace and internal stocktaking.
- Branches, departments, warehouses and locations.
- Staff, roles, permissions and operational dashboards.
- Reporting, audit trails and controlled approvals.
- Web access, installable PWA and desktop Electron application.
- Offline-first workflows for approved activities, especially stocktaking.
- Super Admin control of tenants, industry taxonomy, configuration, application releases and devices.

The platform must not become a collection of unrelated industry applications. It must use shared engines and configurable industry experiences.

## 1.1 Core product principles

1. **One tenant business profile, multiple activities.** A business can operate several activities under one tenant without creating separate accounts for each activity.
2. **One shared platform, adaptive workflows.** The platform changes relevant layouts, fields, validations and operational processes according to approved business configuration.
3. **Tenant catalogue is the source of truth.** Catalogue data belongs to the tenant. BrathaMatu may suggest classifications and settings, but cannot silently rewrite business-critical product data.
4. **Physical count is independent.** Expected stock and physical stock must remain distinct. Stock takers record what they observe; they do not manipulate expected quantities.
5. **Server is authoritative.** Pricing, tax, permissions, inventory valuation, payment state, stock movements and approvals are server-controlled.
6. **Human approval for sensitive changes.** Intelligence can recommend; authorised users approve high-impact configuration.
7. **Auditability by design.** Important changes and actions must be attributable, timestamped and traceable.
8. **Offline is controlled, not unrestricted.** Only explicitly authorised workflows and data may be cached locally.
9. **One identity and data platform.** Web, PWA and Electron use the same accounts, tenant context, APIs and backend records.
10. **Incremental migration.** Existing tenants and records are preserved and migrated through tested, resumable processes.

## 1.2 Success outcomes

The system should allow:
- A supermarket to operate retail POS and stocktaking.
- A restaurant to use table service, waiter allocation, kitchen workflows and ingredient-aware stocktaking.
- A wholesaler to handle bulk units, trade pricing and dispatch.
- A salon to manage services, appointments, products and staff commissions.
- A hardware business to count products using units, lengths, areas, volumes or other configured measurements.
- A mixed business to operate multiple activities and terminal profiles under one tenant.
- A stocktaking worker to receive a job, count assigned items, submit evidence and track review.
- Super Admin to control platform configuration, migration, device installations and application releases.

---

# 2. Product scope and module map

## 2.1 Platform modules

### Tenant and business foundation
- Tenant registration and lifecycle.
- Business profile.
- Business activities and industry taxonomy.
- Branches, locations, departments and warehouses.
- Tenant users, invitations, teams and role assignments.
- Tenant settings and preferences.
- Subscription and capability entitlements.

### Catalogue and intelligence
- Products, services and variants.
- SKU, barcode and packaging.
- Units of measure and conversion rules.
- Categories, brands and attributes.
- Images, documents and evidence.
- Batch, expiry, serial and lot tracking where enabled.
- Catalogue import/export.
- Catalogue versioning and snapshots.
- Catalogue analysis and classification suggestions.
- Configuration recommendations and approvals.

### POS and commerce
- POS terminals and profiles.
- Product/service search and selection.
- Cart and checkout.
- Customer and supplier records where relevant.
- Sales, receipts and invoices.
- Discounts, taxes and pricing rules.
- Cash drawer and shifts.
- Cash, M-Pesa, card and other configured payment methods.
- Returns, refunds and voids.
- Industry-specific workflows.
- Offline POS only for explicitly approved transaction types and controls.

### Inventory
- Stock by branch/location/warehouse.
- Stock movements.
- Receipts, purchases and supplier deliveries.
- Transfers.
- Adjustments with approvals.
- Reorder levels and alerts.
- Inventory valuation using the existing approved costing method.
- Inventory snapshots and reconciliation.
- Production, recipes, components and waste only where configured.

### Stocktaking
- Internal stocktakes.
- Paid managed stocktaking requests.
- Recurring stocktake schedules.
- Job scope and catalogue snapshots.
- Stock taker assignment.
- Physical count capture.
- Barcode and manual entry.
- Evidence and exceptions.
- Quality assurance and recounts.
- Tenant review and confirmation.
- Worker performance and accuracy.
- Financial settlement for marketplace jobs.

### Workforce and communications
- Staff profiles and schedules.
- Shifts and attendance where implemented.
- Task assignments.
- Internal notifications.
- Job messaging and evidence communication.
- Optional chat integration only where separately scoped and approved.

### Reporting and audit
- Sales and payment reports.
- Inventory and stocktake reports.
- Worker performance reports.
- Tenant and branch dashboards.
- Platform operations reports.
- Financial ledger and settlement reports.
- Configuration history.
- Security and audit logs.

### Application platform
- Web application.
- Installable PWA.
- Electron desktop application.
- Offline storage and synchronisation.
- Download centre.
- Device registry.
- Release and update management.
- Diagnostics and application health.

### Super Admin
- Tenant administration.
- Industry taxonomy.
- Capability library and configuration packs.
- Catalogue intelligence rules.
- Tenant configuration and approval queue.
- Migration centre.
- Simulation and QA centre.
- Marketplace operations.
- Device and application management.
- Release channels and rollout controls.
- Audit and platform analytics.

## 2.2 Explicit exclusions unless separately approved

- Replacing the live Laravel backend or frontend framework wholesale.
- Creating separate databases for PWA or Electron business data.
- Unrestricted offline financial processing.
- Automatically changing tax treatment, valuation, prices or historical balances.
- Automatically paying stock takers without review and payout authorisation.
- Hardcoding subscription limits, prices, deposits or worker compensation.
- Treating an unverified device fingerprint as a trusted identity.
- Giving stock takers access to expected quantities, prices, costs or catalogue editing.
- Activating regulated or high-risk workflows based only on AI classification.

---

# 3. Tenant, business profile and multi-activity architecture

## 3.1 Tenant model

A tenant is the organisation/account boundary. One tenant owns one primary business profile and can have multiple business activities, branches, departments, warehouses, terminals, users and catalogues.

A tenant may be:
- A single-activity business.
- A multi-activity business.
- A multi-branch business.
- A mixed business with several activities in one physical location.
- A business with central catalogue and branch-specific stock.
- A business with activity-specific catalogues and shared products where permitted.

Do not create a new tenant merely because the business adds a new activity, branch or terminal.

## 3.2 Registration module selection

During registration, the tenant selects:
- POS.
- Stocktaking.
- Both POS and stocktaking.

This selection is an initial product choice and entitlement request. It must not permanently prevent the tenant from enabling another module later if the subscription and platform policy allow it.

Registration must collect only the information needed to establish the account and initial business profile. More detailed industry questions can be completed through a guided setup.

## 3.3 Business activities

A business activity represents an operational line, for example:
- Grocery retail.
- Restaurant.
- Bakery.
- Wholesale distribution.
- Salon services.
- Hardware retail.
- Manufacturing.

Each activity can be associated with:
- One or more branches.
- One or more departments.
- One or more warehouses/storage areas.
- POS terminal profiles.
- Catalogue categories or product subsets.
- Stocktaking profiles.
- Relevant configuration packs and capabilities.

A physical branch may host multiple activities. An activity may operate across multiple branches.

## 3.4 Shared and separated data rules

- Tenant identity, users and core business profile are shared.
- Branch stock is branch-scoped unless an approved shared-stock model exists.
- Products can be shared across activities if the tenant chooses and permissions permit.
- Activity-specific fields and workflows are enabled only for relevant activities.
- Sales and stock movements must retain the activity, branch, terminal and user context where applicable.
- Reports must be filterable by tenant, activity, branch, department, warehouse and period as appropriate.
- Cross-activity access must be explicitly authorised and audited.

## 3.5 Onboarding completion

The onboarding process should guide the tenant through:
1. Create account and tenant.
2. Create business profile.
3. Select initial module(s).
4. Select primary industry and additional activities.
5. Add head office and branches.
6. Add departments and warehouses where needed.
7. Invite staff and assign roles.
8. Import or create catalogue.
9. Review catalogue analysis and recommendations.
10. Configure terminals and stocktake profiles.
11. Complete readiness checks.
12. Begin live operations.

Do not force a tenant to declare opening stock as a prerequisite to registration. Opening stock declaration or verification belongs to an explicit inventory setup or stocktake workflow.

---

# 4. Industry taxonomy and category framework

The taxonomy must be centrally managed by Super Admin and versioned. Avoid hardcoding all industry categories into frontend conditionals.

The following is the initial taxonomy baseline. Super Admin must be able to add, rename, deactivate, reorder and map categories without code changes where the architecture permits.

## 4.1 Initial industry families

1. Retail and grocery.
2. Fashion and apparel.
3. Electronics and appliances.
4. Hardware, construction and building supplies.
5. Automotive and motor spares.
6. Pharmacy and health retail.
7. Restaurants and food service.
8. Hotels and hospitality.
9. Food production and bakery.
10. Beauty, salon and spa.
11. Laundry and cleaning.
12. Wholesale and distribution.
13. Manufacturing and assembly.
14. Agriculture and agrovet.
15. Fuel and energy retail.
16. Furniture and home goods.
17. Education and institutional stores.
18. Entertainment and events.
19. Rental and hire businesses.
20. Transport and logistics.
21. Books, stationery and office supplies.
22. Gifts and specialist retail.
23. Professional and personal services.
24. Property and facilities operations.
25. Mixed or hybrid businesses.

## 4.2 Example subcategories

| Industry family | Example subcategories |
|---|---|
| Retail/grocery | Supermarket, minimarket, convenience store, liquor-free general retail, greengrocer, butcher, household shop |
| Fashion | Clothing, footwear, handbags, accessories, uniforms, tailoring |
| Electronics | Phones, computers, accessories, appliances, repair-linked retail |
| Hardware | Tools, timber, cement, plumbing, electrical, paint, steel, tiles, measured materials |
| Automotive | Spare parts, tyres, batteries, lubricants, accessories |
| Pharmacy/health retail | Pharmacy, medical supplies, wellness retail; regulated workflows require separate review |
| Food service | Restaurant, takeaway, café, fast food, catering, bar/food venue |
| Hospitality | Hotel, lodge, guest house, serviced accommodation |
| Food production | Bakery, butcher production, food processing, packaged food |
| Beauty | Salon, barber, spa, nail studio, skincare clinic, aesthetics |
| Laundry | Laundry, dry cleaning, cleaning services |
| Wholesale | Distributor, cash-and-carry, B2B supply, importer |
| Manufacturing | Workshop, assembly, fabrication, packaging, production plant |
| Agriculture | Agrovet, farm input, produce, feed, seed |
| Fuel | Petrol station, LPG, energy products; regulated controls apply |
| Furniture | Furniture retail, custom furniture, home décor |
| Education | School shop, uniform store, campus store |
| Entertainment | Events, venue, ticket-linked merchandise |
| Rental | Equipment hire, tool rental, vehicle rental, event equipment |
| Transport | Fleet supplies, logistics depot, courier inventory |
| Books/office | Bookshop, stationery, office supplies, printing supplies |
| Specialist | Florist, gift shop, cosmetics, craft, pet supplies |
| Services | Consulting, repair, professional services, training |
| Property/facilities | Property supplies, facilities maintenance, consumables |
| Mixed | Any combination of the above |

## 4.3 Taxonomy data requirements

Each category should support:
- Stable identifier/slug.
- Parent category.
- Display name and description.
- Active/deprecated state.
- Icon or visual identifier.
- Suggested capabilities.
- Required onboarding questions.
- Default configuration pack references.
- Suggested catalogue attributes.
- Risk classification.
- Version and change history.

A category is a recommendation source, not proof that every tenant needs every suggested feature.

---

# 5. Capability, configuration and entitlement engine

This is the central architecture of BrathaMatu. POS, stocktaking, inventory, reports, dashboards and industry-specific screens should derive from the same approved configuration model.

## 5.1 Separate these concepts

### Capability
A technical/business function the platform can perform, such as:
- Barcode scanning.
- Batch and expiry tracking.
- Restaurant table service.
- Kitchen display.
- Appointment booking.
- Serial number tracking.
- Weighed goods.
- Recipe costing.
- Bulk pricing.
- Credit sales.
- Offline stocktaking.
- Desktop printing.

### Configuration
How a capability behaves for a tenant/activity/branch/terminal, including values, rules, layout and workflow.

### Entitlement
Whether a tenant's plan or commercial agreement allows access to a capability, and any usage limits.

### Permission
Which user can perform an action within a tenant, activity, branch, warehouse, terminal or job.

### Recommendation
A suggested configuration derived from catalogue and business signals. It is not itself an active capability or permission.

Never collapse these concepts into a single `enabled` flag.

## 5.2 Configuration scope and precedence

Configuration can be scoped to:
- Platform default.
- Industry/category pack.
- Tenant.
- Business activity.
- Branch.
- Department/warehouse.
- POS terminal.
- Individual user only where genuinely required.

Define and document precedence. A recommended default is: platform baseline → approved industry pack → tenant override → activity override → branch override → terminal-specific operational setting. Security permissions and entitlements must not be overridden by visual preferences.

## 5.3 Configuration packs

A configuration pack is a versioned set of recommended capabilities, defaults, validations, layouts and workflow templates for a business activity.

Examples:
- Grocery retail pack.
- Restaurant pack.
- Salon pack.
- Wholesale pack.
- Hardware pack.
- Manufacturing pack.

Packs must:
- Be versioned.
- Declare required and optional capabilities.
- Declare dependencies and conflicts.
- Declare risk levels.
- Support preview and simulation.
- Support rollback to an earlier approved version.
- Avoid changing historical records.
- Be installable at tenant/activity/branch scope after validation.

## 5.4 Safe automatic configuration

The system may automatically apply low-risk, reversible settings when evidence is strong. Examples:
- Suggested catalogue category.
- Search field defaults.
- Sorting and filter defaults.
- Dashboard widgets.
- Non-sensitive screen layout.
- Optional product attributes.
- Suggested stocktake profile preview.

The system must clearly show what it applied and how to reverse it.

## 5.5 Approval-required configuration

The following must require explicit approval from an authorised tenant/platform role, according to policy:
- Tax rates, tax categories and tax treatment.
- Product selling prices and discount rules.
- Cost and inventory valuation method.
- Opening stock and stock adjustments.
- Recipe quantities, yields, wastage and production conversion rules.
- Payment methods, settlement settings and financial integrations.
- Credit limits and customer credit terms.
- Refund, void and approval thresholds.
- Role/permission changes.
- Regulated product workflows.
- Disposal/write-off rules.
- Offline financial transaction permissions.
- Worker payout, marketplace pricing and compensation.
- Changes that alter accounting or historical interpretation.

## 5.6 Recommendation record

Every recommendation should retain:
- Tenant and relevant activity scope.
- Analysis run ID.
- Rule ID and rule version.
- Evidence/signals used.
- Proposed value or capability.
- Confidence score or confidence band.
- Risk class.
- Dependencies/conflicts.
- Explanation in plain language.
- Created timestamp.
- Decision: pending, accepted, rejected, deferred, expired.
- Decision maker and timestamp.
- Applied configuration version, if accepted.
- Rollback reference where available.

Do not expose hidden chain-of-thought or private model reasoning. Provide concise evidence and explainable rule references.

## 5.7 Catalogue intelligence pipeline

1. Catalogue import or edit is committed.
2. Create an immutable catalogue version/snapshot reference.
3. Run deterministic validation and classification.
4. Identify missing fields, duplicate candidates, unit/packaging ambiguity and activity signals.
5. Run approved rules and, if enabled, model-assisted suggestions.
6. Produce recommendations with evidence, confidence and risk.
7. Automatically apply only approved low-risk rules.
8. Queue sensitive recommendations for human approval.
9. Record decisions and configuration version.
10. Re-run analysis when catalogue or business activity changes.

AI suggestions must never independently change financial, regulated, permission or stock records.

---

# 6. Catalogue and product data architecture

## 6.1 Tenant catalogue ownership

The tenant catalogue is the source of truth. BrathaMatu must preserve tenant-supplied values and provenance.

A catalogue record should support, where relevant:
- Product/service name.
- Description.
- SKU.
- Barcode(s).
- Brand.
- Category/subcategory.
- Variant attributes.
- Unit of measure.
- Packaging and pack quantity.
- Base unit and conversion rules.
- Image.
- Branch/activity availability.
- Warehouse/storage location.
- Active/inactive status.
- Supplier references.
- Optional cost and selling price.
- Batch/lot/expiry.
- Serial number.
- Dimensions, weight or volume.
- Regulated classification flags.
- Catalogue version and provenance.

Do not require every field for every industry. Use configurable attribute profiles.

## 6.2 Product identity and duplicates

- Preserve stable product IDs.
- Support duplicate detection without silently merging records.
- Barcode uniqueness rules must be tenant-scoped or platform-defined and documented.
- Variants must be distinguishable from separate products.
- Packaging must not be confused with base units.
- Record merge decisions and references if merge functionality exists.
- Never destroy transaction history when correcting a catalogue record.

## 6.3 Import and export

Support the existing verified import formats and extend carefully:
- CSV.
- Excel.
- Manual entry.
- Approved POS/API integration.
- Barcode-assisted creation where allowed.

Import process:
1. Upload.
2. Validate file and columns.
3. Preview mapping.
4. Identify errors and duplicate candidates.
5. Preview changes.
6. Confirm import.
7. Record user, timestamp, file checksum/reference and mapping.
8. Create catalogue version.
9. Trigger intelligence analysis.
10. Provide downloadable error report.

An import must not silently overwrite critical data or historical transaction snapshots.

## 6.4 Stocktaking catalogue declaration

For each stocktake request/job:
- Tenant declares the catalogue is accurate to the stated scope.
- Record declaring user, timestamp and declaration text/version.
- Record catalogue version used.
- Freeze the exact job snapshot.
- Later catalogue changes must not rewrite the active job snapshot.
- Stock taker sees only authorised fields and may flag exceptions.
- Stock taker cannot edit product name, SKU, price, cost, expected quantity or business settings.

---

# 7. Shared POS engine and adaptive industry experiences

## 7.1 Architecture

Build one shared POS transaction engine with configurable terminal profiles and industry-specific workflows. Do not fork the POS codebase into unrelated industry products.

Shared engine responsibilities:
- Product/service search.
- Cart.
- Quantity and unit selection.
- Price resolution.
- Discounts and tax resolution.
- Customer association.
- Stock availability validation.
- Payment initiation and confirmation.
- Receipt/invoice generation.
- Shift and terminal context.
- Returns/refunds/voids.
- Audit and reporting.

The backend remains authoritative for prices, tax, stock, payments, discounts, permissions and transaction state.

## 7.2 POS search and usability requirements

- Product-name search is the default search.
- Also search SKU, barcode, brand, category, variant and configured aliases.
- Support supported barcode scanners.
- Provide A–Z sorting and relevant filters.
- Keep cart contents when search/filter changes.
- Provide touch-friendly product cards and controls.
- Make quantity adjustments obvious.
- Show customer, discounts, tax, subtotal, total and payment state clearly.
- Prevent duplicate checkout submissions.
- Preserve cart safely through recoverable UI/network failures.
- Display pending, failed, confirmed and reversed payment states distinctly.
- Never mark a payment as successful based only on frontend action.

## 7.3 Shared transaction lifecycle

Typical lifecycle:
1. Select active terminal and shift context.
2. Search/select items or services.
3. Add lines to cart.
4. Resolve quantity, unit and modifiers.
5. Backend validates availability and pricing.
6. Apply authorised discount/tax rules.
7. Select customer if required.
8. Calculate server-authoritative totals.
9. Initiate payment.
10. Receive verified payment result/callback.
11. Commit sale and stock movements atomically according to backend design.
12. Generate receipt/invoice.
13. Update reporting and audit records.

Use idempotency keys for transaction/payment operations. Handle delayed callbacks and duplicate provider notifications safely.

## 7.4 Industry-specific POS profiles

### Grocery and supermarket
- Barcode-first checkout.
- Weighed products where supported.
- Pack/unit conversion.
- Promotions and discounts with approval.
- Cashier shifts and cash drawer.
- Returns and receipt lookup.
- Expiry/batch-aware selling where enabled.

### Restaurant, café and takeaway
- Table and order management.
- Waiter assignment.
- Dine-in, takeaway and delivery order types.
- Menu modifiers and add-ons.
- Kitchen ticket/KDS integration.
- Course/status progression where needed.
- Recipes/ingredients and wastage only after approved configuration.
- Split bills and partial payments only if supported by the backend contract.

### Salon, spa and services
- Service catalogue.
- Staff/technician assignment.
- Appointment or walk-in flow.
- Service duration.
- Product add-ons.
- Commission rules only with approved payroll/finance design.
- Deposits and cancellation policies where configured.

### Wholesale and distribution
- Trade/customer pricing.
- Bulk units and packaging.
- Minimum order quantities.
- Customer credit terms and limits with approval.
- Dispatch and delivery status.
- Branch/warehouse allocation.

### Hardware and measured goods
- Configured units such as length, area, volume, mass or piece.
- Validated unit conversions.
- Cutting/measurement capture only where designed.
- Waste/scrap records with approval.
- Do not infer measurement or conversion rules from product name alone.

### Automotive
- Part compatibility attributes.
- Vehicle references where supported.
- Serial/warranty tracking where enabled.
- Returns and warranty workflow.

### Rental/hire
- Asset availability.
- Reservation and issue/return.
- Condition and custody.
- Deposits and charges subject to approved financial rules.

### Manufacturing/production
- Work orders and bill of materials.
- Raw material issue.
- Finished goods receipt.
- Yield and waste recording.
- Production costing.
- All production quantities and cost logic must be explicitly configured and audited.

### Fuel/regulated operations
- Meter/pump integration only after technical validation.
- Reconciliation and compliance controls.
- Regulated workflows must receive specialist review before activation.

## 7.5 POS shifts and cash control

Where cash drawer/shift functionality exists or is introduced:
- Opening and closing must be attributable to a user and terminal.
- Preserve existing PIN/shift requirements if present.
- If a unique 4-digit shift PIN is part of the verified current contract, preserve it; do not weaken it.
- Record opening float, cash movements, expected cash, counted cash and variance.
- Variance approval and escalation must be configurable.
- Never expose another user's credentials or PIN.
- Shift closure must not silently alter sales or payment history.

---

# 8. Inventory architecture and controls

## 8.1 Inventory movement model

Inventory should be changed through explicit, attributable movements, not arbitrary direct quantity edits.

Movement types may include:
- Purchase receipt.
- Sale.
- Customer return.
- Supplier return.
- Transfer out/in.
- Approved adjustment.
- Production consumption/output.
- Waste/write-off.
- Stocktake reconciliation.
- Opening balance import.

Each movement should retain:
- Tenant.
- Product.
- Branch/warehouse/location.
- Activity where relevant.
- Quantity and unit.
- Movement type.
- Reference transaction/job.
- User/system actor.
- Timestamp.
- Approval reference if required.
- Cost/valuation snapshot where applicable.
- Reversal/correction reference.

## 8.2 Inventory valuation

Use the existing tenant-approved costing method and current backend implementation. Do not introduce or change FIFO, weighted average or other valuation methods without an explicit accounting decision, migration plan and approval.

Cost changes must not rewrite historical transaction snapshots.

## 8.3 Stocktake cut-off and movements during count

A stocktake needs a defined count scope and inventory cut-off/snapshot. The design must account for stock movements during the count:
- Freeze or snapshot expected quantities at the agreed cutoff.
- Record movements after cutoff separately.
- Reconcile according to an approved policy.
- Do not silently overwrite counts or expected balances.
- Preserve the exact snapshot used for variance calculations.

## 8.4 Conversion/production API contract protection

If the existing verified inventory conversion endpoint is present, preserve this contract unless a separately approved API version is agreed:

`POST /api/inventory/conversions`

Request:
- `branchId`
- `input: { productId, qty }`
- `outputs: [{ productId, qty }]`
- `wasteQty`
- optional `note`

The quantities are in kg for the current contract. Outputs plus waste must balance the input. The operator enters quantities. Backend validates, costs and records the conversion. Do not invent automatic yield settings, override input quantities or move this logic into the frontend. Verify the live contract before use.

---

# 9. Stocktaking engine

## 9.1 Two operating modes

### Tenant/internal stocktaking
The tenant manages its own stocktake process using authorised staff.

### BrathaMatu managed stocktaking marketplace
The tenant requests a professional stocktake job; BrathaMatu scopes, quotes, assigns, reviews and settles the job.

Both modes should reuse the same core stocktake engine and audit model, with different workflow permissions and financial controls.

## 9.2 Stocktake job lifecycle

A typical job:
1. Tenant creates request or schedule occurrence.
2. Select branches, warehouses, departments, activities and count scope.
3. Select catalogue version and confirm catalogue declaration.
4. Define cutoff, deadlines, count instructions and special handling.
5. Platform/tenant validates scope.
6. For marketplace job, platform reviews and quotes.
7. Deposit/payment requirements are confirmed.
8. Job is approved and assigned.
9. Stock taker receives only assigned scope and instructions.
10. Stock taker records physical quantities and observations.
11. System captures timestamps, actor, device/sync references and evidence.
12. Supervisor performs QA and exception review.
13. Recount is requested where needed.
14. Tenant reviews results and confirms or disputes.
15. Reconciliation is performed only by an authorised tenant user through approved workflow.
16. Marketplace financial settlement/payout is separately authorised.
17. Job is closed and immutable report/history retained.

## 9.3 Stock taker permissions

Stock takers may:
- View assigned job details and instructions.
- View permitted product identifiers and descriptions.
- View permitted location/bin details.
- Scan barcodes.
- Enter physical quantities.
- Record unit/count method.
- Add notes and permitted evidence.
- Flag unknown products, damaged goods, mismatches or inaccessible locations.
- Save drafts and submit assigned work.
- View their own job progress and permitted feedback.

Stock takers must not:
- Edit tenant catalogue.
- Edit product name, SKU, barcode or category.
- View or edit selling prices or costs unless a narrowly justified role requires it (default deny).
- View expected stock quantities during blind counts.
- Change inventory balances.
- Change job scope/deadlines/worker compensation.
- Approve their own work.
- Approve tenant reconciliation.
- Access other tenants or unassigned jobs.

## 9.4 Count methods and adaptive profiles

Profiles may enable:
- Blind count.
- Double-blind or independent verification.
- Barcode scan.
- Manual search.
- Piece/unit count.
- Weight/volume/length/area count.
- Batch/lot/expiry capture.
- Serial number capture.
- Asset condition/custody capture.
- Location/bin-based count.
- Photograph/evidence.
- Recount and supervisor verification.

The system should select a profile based on approved activity configuration and catalogue attributes, not solely on an AI guess.

## 9.5 Industry stocktake profiles

| Activity | Stocktake requirements |
|---|---|
| Grocery | SKU/barcode, units/packs, batch/expiry where enabled |
| Fashion | Size, colour, style, variant |
| Electronics | Serial number, model, accessories, condition |
| Pharmacy | Batch, expiry, regulated workflow controls |
| Restaurant | Ingredient units, storage areas, packaged stock; recipes are separate approved logic |
| Bakery/production | Raw materials, WIP, finished goods, batches, waste |
| Wholesale | Bulk packs, case quantity, base-unit conversion |
| Hardware | Pieces, length, area, volume, mass where configured |
| Automotive | Part number, compatibility, serial/warranty where applicable |
| Salon | Retail products, consumables, service materials |
| Hotel | Store rooms, minibar/amenities, linen/assets where enabled |
| Rental | Asset identity, condition, custody and availability |
| Manufacturing | Raw materials, WIP, finished goods, lot/yield |
| Agriculture | Inputs, feed, seed, chemicals subject to regulated controls |
| Fuel | Metered volume and specialist reconciliation controls |
| Furniture | Units, components, condition, location |
| Stationery | Pack/unit and variants |
| Florist | Perishable goods, bundles and wastage where configured |
| Mixed business | Activity-specific profiles under one tenant |

## 9.6 Accuracy and quality

Worker performance must be based on independently verified results and fair context:
- Compare initial count with verified count/recount.
- Distinguish worker error from catalogue error, cutoff movement, access issue or business-side correction.
- Do not punish workers for tenant catalogue defects.
- Keep the underlying evidence and formula transparent.
- Allow review/appeal.
- Avoid using a single aggregate score without showing sample size and context.
- Do not expose private worker performance data beyond authorised roles.

---

# 10. Managed stocktaking marketplace and financial controls

## 10.1 Commercial workflow

1. Tenant submits a stocktake request.
2. Tenant provides scope, catalogue, branches and desired schedule.
3. Configurable deposit may be required before job approval/submission.
4. Platform reviews scope and catalogue readiness.
5. Platform approves, requests clarification or rejects.
6. Platform calculates and issues final tenant quote.
7. Platform separately sets worker compensation.
8. Tenant accepts quote and completes required payment.
9. Platform assigns stock taker(s).
10. Work is performed and submitted.
11. Supervisor/platform QA reviews.
12. Tenant reviews and confirms or disputes.
13. Recount, reassignment, refund or escalation may occur.
14. Payout is authorised after successful completion and review.
15. Financial ledger is reconciled and job closed.

The tenant pays BrathaMatu, not the stock taker directly, under this marketplace model.

## 10.2 Financial records must be separate

Track distinct records for:
- Tenant quote/invoice.
- Deposit.
- Balance payment.
- Refund.
- Worker compensation.
- Platform fee/revenue.
- Platform margin.
- Payout instruction.
- Payout result.
- Payment provider fees where applicable.
- Dispute/adjustment.

Do not store all of these as one mutable amount on the job.

## 10.3 Payment methods and integration

Potential methods include:
- M-Pesa Daraja.
- Card.
- Bank transfer.

Only use integrations that are verified and configured in the current environment. Payment credentials must be secret-managed. Provider callbacks must be signature/identity validated where supported, idempotent and reconciled.

Never claim a payment is complete based only on a redirect or frontend response. Use verified server-side provider confirmation.

## 10.4 Ledger and payout controls

- Use an auditable financial ledger; double-entry accounting is recommended for marketplace money flows.
- Do not describe customer deposits as legally held escrow unless legal counsel confirms the arrangement.
- Payouts require authorisation and verified recipient details.
- Maker-checker separation for sensitive payout and refund actions.
- Reconcile provider settlement against internal records.
- Record idempotency keys and provider references.
- Never delete or rewrite completed financial records; use reversals/corrections.
- Legal and accounting counsel must review customer funds, deposits, refunds and payout obligations.

## 10.5 Pricing and recurring jobs

- Pricing formula, product bands, deposit percentage, review window and worker compensation remain configurable and require business approval.
- Previously discussed examples such as KSh 100 for 100 products and a KSh 2,000 ceiling for 6,000+ products are not a final pricing contract. Do not hardcode these figures.
- Support on-demand, monthly, annual and custom recurring schedules.
- A recurring schedule creates a request/occurrence for review and quote. It must not automatically commission a paid job or charge the tenant without the required consent.
- Silence during a review window must not automatically approve completion. Use reminders and escalation.

## 10.6 Disputes

A dispute may lead to:
- Clarification.
- Recount.
- Independent review.
- Worker reassignment.
- Corrected report.
- Refund/credit decision.
- Payout hold.
- Escalation.

Every decision must be attributable and recorded.

---

# 11. Roles, permissions and tenant isolation

## 11.1 Platform roles

Suggested platform roles, to be reconciled with existing roles:
- Super Admin.
- Product Manager.
- Operations Manager.
- Marketplace/Stocktake Operations.
- Finance Officer.
- Support Officer.
- Auditor.
- Release Manager.
- Security/Technical Administrator.

Do not create duplicate role systems if Spatie or an existing RBAC implementation is already used. Extend the existing permission model.

## 11.2 Tenant roles

Suggested tenant roles:
- Tenant Owner.
- Tenant Administrator.
- Business/Operations Manager.
- Branch Manager.
- Activity Manager.
- Department/Warehouse Manager.
- POS Manager.
- Cashier.
- Inventory Manager.
- Stocktaking Supervisor.
- Stock Taker.
- Finance Officer.
- Auditor.
- Service Technician/Attendant.
- Waiter/Order Attendant where relevant.

## 11.3 Permission dimensions

Permissions should be scoped to:
- Tenant.
- Activity.
- Branch.
- Department.
- Warehouse.
- POS terminal.
- Stocktake job.
- Financial function.

Examples:
- `catalogue.view`
- `catalogue.create`
- `catalogue.update`
- `catalogue.import`
- `catalogue.approve_classification`
- `pos.open_shift`
- `pos.sell`
- `pos.apply_discount`
- `pos.refund`
- `inventory.view`
- `inventory.adjust`
- `inventory.transfer`
- `stocktake.create`
- `stocktake.assign`
- `stocktake.count`
- `stocktake.review`
- `stocktake.confirm`
- `finance.view`
- `finance.refund`
- `finance.payout_authorise`
- `configuration.view`
- `configuration.approve`
- `devices.view`
- `devices.revoke`
- `releases.manage`

Names are illustrative; map to verified current permissions and conventions.

## 11.4 Security invariants

- Every tenant-owned query must enforce tenant scope server-side.
- Branch/activity/warehouse scope must be enforced by backend policies/services.
- Never trust a tenant ID or role supplied by the browser without server verification.
- Deny by default.
- Separate count, review and approval duties where practical.
- Users cannot approve their own high-risk changes unless a documented policy allows it.
- Super Admin actions must be audited.
- Do not leak cross-tenant records through IDs, exports, search, error messages or background jobs.
- Automated jobs must carry tenant and actor/system context.

---

# 12. Dashboards and user experience

## 12.1 Dashboard principles

Each role should see a relevant dashboard and navigation:
- Tenant owner: business health, branches, sales/stocktake summary, approvals, subscription.
- Branch manager: branch operations, shifts, stock alerts, staff and reports.
- POS cashier: terminal, shift, sales and assigned operational tasks.
- Inventory manager: catalogue, stock levels, movements, reorder and exceptions.
- Stocktaking supervisor: active jobs, progress, exceptions, QA and recounts.
- Stock taker: assigned jobs, instructions, count progress, sync status.
- Finance: payments, reconciliation, invoices, refunds and payouts.
- Super Admin: platform health, tenants, configuration, marketplace, migrations and releases.

## 12.2 Adaptive navigation

- Show only modules the user is entitled and authorised to access.
- Use capability configuration to show relevant industry workflows.
- Do not rely on hidden navigation as security.
- Preserve direct links and route guards.
- Keep consistent navigation patterns across web, PWA and Electron.
- Avoid duplicating pages for each industry; compose shared components from configuration.

## 12.3 Premium usability requirements

- Responsive desktop, tablet and mobile layouts.
- Touch-friendly POS and stocktaking controls.
- Accessible labels, keyboard navigation and contrast.
- Clear loading, empty, error, success and offline states.
- Forms preserve user input on failed saves.
- Clear validation and actionable errors.
- Pagination and filters remain stable when navigating where appropriate.
- Destructive actions require confirmation and clear impact.
- No decorative controls that do nothing.
- No fake charts, sample totals or fabricated status indicators in production.

## 12.4 Existing frontend API conventions

Where these are verified in the frontend repository, preserve:
- Central `apiFetch` in `src/lib/api.ts`.
- API hooks under `src/api/hooks/`.
- DTOs under `src/types/api.ts`.
- CamelCase JSON property names.
- Existing `{ data }` and `{ data, meta }` envelopes.
- Existing API paths, methods, status values and error contracts.
- Existing Sanctum cookie/session and CSRF/XSRF behaviour.
- Existing credential inclusion and refresh/session conventions.

Do not introduce bearer tokens or store authentication tokens in localStorage. The exact implementation must follow the verified current auth contract.

---

# 13. Installable application ecosystem: Web, PWA and Electron

## 13.1 Product model

BrathaMatu has three access experiences over one platform:

1. **Web:** existing browser application remains fully supported.
2. **PWA:** installable web experience on supported browsers and devices.
3. **Electron desktop:** downloadable Windows, macOS and Linux desktop application.

Electron is a desktop technology and is not the Android/iOS application. PWA provides the initial mobile installable experience. A dedicated native mobile app may be considered later if required.

## 13.2 Shared architecture

- One Laravel backend and business database.
- One shared React frontend where feasible.
- PWA capabilities layered onto the web frontend.
- Electron shell wraps the shared frontend and provides carefully controlled desktop capabilities.
- Shared account, tenant, roles, permissions and API contracts.
- Shared server-side business rules.
- Device registry and release management services added to the existing backend.

Do not create a separate Electron business database or separate tenant identity system.

## 13.3 PWA requirements

- Valid web app manifest.
- App name, short name, icons and theme.
- Installability checks and contextual install prompt.
- Service worker with versioned caching.
- Offline fallback.
- Cache only approved static assets and explicitly authorised operational data.
- Avoid caching sensitive API responses by default.
- Logout and device revocation must clear or invalidate protected local data as policy requires.
- Update lifecycle must preserve unsynchronised work.
- Test installation and updates on supported Chrome/Edge/Android and iOS Safari behaviour.
- Explain platform limitations rather than promising identical installation behaviour everywhere.

## 13.4 Electron requirements

- Signed installers for supported Windows, macOS and Linux targets.
- `contextIsolation: true`.
- `nodeIntegration: false`.
- Sandboxing where compatible.
- Narrow, typed preload/IPC API.
- Validate IPC sender and payload.
- No arbitrary shell execution from renderer.
- No broad filesystem access exposed to web content.
- Store credentials only in OS-backed secure storage where available.
- Do not bundle API secrets or private signing keys.
- Restrict navigation and external links.
- Apply a Content Security Policy appropriate to the deployed frontend.
- Use signed update metadata/packages and verify update channel.
- Do not force updates during active stocktake or while unsynchronised work exists.
- Support controlled printing and file import/export through explicit user actions.
- System tray and background behaviour must be user-configurable and transparent.

## 13.5 Desktop capabilities

Potential capabilities, subject to platform testing:
- Native application window.
- System tray.
- Desktop notifications.
- File import/export dialogs.
- Receipt and report printing.
- USB/Bluetooth barcode scanners using supported input methods.
- Camera access with explicit permission.
- Offline stocktake.
- Background synchronisation.
- Deep links.
- Secure credential storage.
- Application diagnostics.
- Automatic updates.

Do not claim every hardware feature works identically across all operating systems.

---

# 14. Offline data and synchronisation architecture

## 14.1 Offline scope

Initial priority:
- Assigned stocktake job details.
- Approved catalogue snapshot and permitted item fields.
- Count instructions.
- Physical quantity entry.
- Count notes and allowed evidence.
- Draft progress and completion state.
- Synchronisation queue and status.

Later, after separate risk assessment:
- Selected inventory operations.
- Selected POS operations with strict reconciliation and payment-state controls.

Financial approvals, payouts, permission changes, sensitive configuration and other high-risk actions should remain online-only unless a separately approved design proves otherwise.

## 14.2 Local data controls

- Store only the minimum data needed for the assigned workflow.
- Encrypt sensitive local data at rest using platform-appropriate secure storage.
- Do not rely on browser cache alone as secure storage.
- Bind local data to user, tenant, device and job.
- Apply expiry/retention policies.
- Clear protected data on logout, revocation or job completion according to policy.
- Prevent one user on a shared device from viewing another user's offline data.
- Provide device-level lock/reauthentication where supported.
- Never store raw passwords or long-lived API secrets in plaintext.

## 14.3 Sync event model

Each offline action should include:
- Unique client-generated event ID.
- Tenant, user, device and job context.
- Local event timestamp.
- Server receipt timestamp.
- Entity and operation type.
- Payload version/schema.
- Idempotency key.
- Dependency/reference IDs.
- Sync status and error details.

Server must:
- Authenticate and authorise every sync batch.
- Validate tenant/job assignment.
- Validate payload schema/version.
- Enforce idempotency.
- Reject stale or unauthorised changes.
- Preserve original event and audit context.
- Return per-event accepted/rejected/conflict status.
- Avoid all-or-nothing loss where partial safe acceptance is possible.

## 14.4 Conflict policy

Never silently overwrite:
- Physical counts.
- Inventory quantities.
- Sales.
- Payments.
- Financial records.
- Catalogue identity.
- Permissions.
- Approved configurations.

Use explicit conflict states and resolution workflows. For count conflicts, preserve both submissions and route to supervisor/recount. Server is the authority for final accepted state.

## 14.5 Connectivity and retry

- Queue offline actions durably.
- Retry with backoff and jitter.
- Show queued, syncing, synced, failed and conflict states.
- Prevent duplicate submission.
- Allow safe retry.
- Retain rejected payloads for correction when policy allows.
- Do not delete local work until server acknowledgement and integrity checks complete.
- Support app restart and device restart without losing unsynced work.

---

# 15. Download centre and release management

## 15.1 Download centre

Create a public download centre only after verified domain, hosting and release storage are available. A proposed route such as `/download` is a design suggestion, not a verified live URL.

Show:
- Detected platform and recommended installer.
- All supported platform downloads.
- Version.
- Release date.
- Architecture.
- File size.
- Minimum system requirements.
- Release notes.
- Checksum.
- Signature information.
- Installation and update instructions.
- Previous supported release only if policy permits.

Potential formats:
- Windows: EXE and optionally MSI.
- macOS: DMG/PKG.
- Linux: AppImage, DEB and optionally RPM.
- Android/iOS: PWA installation guidance initially.

Use official controlled storage. Do not link to arbitrary binaries.

## 15.2 Release channels

- Stable: normal production users.
- Beta: selected external testers.
- Internal: authorised platform team.

## 15.3 Release controls

Super Admin/Release Manager should be able to:
- Create release record.
- Upload or register signed artifacts.
- Set platform and architecture.
- Enter release notes.
- Set minimum supported version.
- Set mandatory/optional update.
- Select release channel.
- Stage rollout by tenant/user/device cohort or percentage.
- Pause rollout.
- Resume rollout.
- Withdraw a release.
- Select a safe rollback/previous version policy.
- View update success/failure.
- Audit all actions.

Do not roll back server data/schema automatically because a desktop binary is rolled back. Compatibility must be designed and documented.

## 15.4 Update safety

- Preserve local unsynced work.
- Check active stocktake/checkout state.
- Warn users and defer update when necessary.
- Verify signatures and checksums.
- Prevent downgrade to vulnerable builds unless an approved emergency process exists.
- Provide minimum supported version policy.
- Use staged deployment and health monitoring.
- Never force restart while a critical operation is in progress.

---

# 16. Super Admin Application & Device Management

Add a dedicated Super Admin area, subject to existing navigation and permission conventions.

Suggested sections:
1. Application overview.
2. Installations and devices.
3. Platform and OS analytics.
4. Version distribution.
5. Release management.
6. Update rollout.
7. Sync health.
8. Diagnostics and crash reports.
9. Device revocation.
10. Application settings and policies.
11. Audit history.

## 16.1 Device registry fields

A device/installation record may include:
- Stable installation ID.
- Tenant ID.
- User ID.
- Device display name, if supplied.
- Platform: web/PWA/Electron.
- OS family/version where available.
- App version/build.
- Architecture.
- First registered timestamp.
- Last seen timestamp.
- Last successful sync.
- Update channel.
- Update status.
- Installation status.
- Revocation timestamp and actor.
- Permitted diagnostic metadata.

Do not treat a hardware fingerprint as authentication. Use revocable device registration/credentials and normal user authentication.

## 16.2 Device actions

Authorised Super Admin actions:
- View installation details.
- View update history.
- View last sync health.
- Revoke device registration/session.
- Require reauthentication.
- Deactivate installation.
- Apply device policy.
- View permitted diagnostics.

Revocation must invalidate future access and sync. It cannot guarantee deletion of data from a device that is permanently offline; local-data expiry and encryption reduce this risk.

## 16.3 Privacy and telemetry

Collect only data needed for security, compatibility and support:
- Version and platform.
- Last seen/sync status.
- Error category and minimal diagnostic context.
- Release/update result.

Do not collect:
- Passwords.
- Authentication tokens.
- Private business files.
- Full catalogue or stocktake contents in crash logs.
- Unnecessary location or personal data.

Provide retention, access and deletion policies. Restrict diagnostic access and audit it.

## 16.4 Analytics

Show actual server-derived values only. Do not seed fake production figures. Useful metrics:
- Registered installations.
- Active installations over a defined period.
- Platform distribution.
- Version adoption.
- Update success/failure.
- Sync success/failure.
- Revoked devices.
- Crash/error trends.

Define every metric and its time window. Distinguish active device from registered device.

---

# 17. Suggested logical data model

This is a logical model, not an instruction to create all tables immediately. Audit existing schema and reuse/extend where appropriate. Names are illustrative and must follow repository naming conventions.

## 17.1 Tenant and taxonomy

- `business_industries`
- `business_categories`
- `business_profiles`
- `business_activities`
- `business_activity_branches`
- `business_activity_departments`
- `business_category_questions`
- `business_activity_answers`

## 17.2 Capability and configuration

- `business_capabilities`
- `configuration_packs`
- `configuration_pack_capabilities`
- `configuration_rules`
- `configuration_rule_dependencies`
- `tenant_capabilities`
- `tenant_configurations`
- `configuration_versions`
- `configuration_change_logs`
- `capability_entitlements`
- `tenant_entitlements`
- `capability_usage`

## 17.3 Catalogue intelligence

- `catalogue_analysis_runs`
- `catalogue_analysis_signals`
- `configuration_recommendations`
- `recommendation_decisions`
- `catalogue_classification_suggestions`

## 17.4 POS and stocktake profiles

- `pos_terminal_profiles`
- `pos_terminals`
- `pos_terminal_capabilities`
- `pos_terminal_assignments`
- `pos_terminal_settings`
- `stocktake_profiles`
- `stocktake_profile_rules`
- `stocktake_item_requirements`
- `stocktake_profile_versions`

## 17.5 Stocktaking marketplace

Reuse existing job, assignment and count tables if present. Potential additional entities:
- `stocktake_requests`
- `stocktake_quotes`
- `stocktake_deposits`
- `stocktake_job_assignments`
- `stocktake_reviews`
- `stocktake_disputes`
- `stocktake_recounts`
- `stocktake_catalogue_snapshots`
- `stocktake_declarations`
- `stocktake_evidence`
- `stocktake_recurring_schedules`

## 17.6 Financial settlement

- `financial_accounts`
- `ledger_transactions`
- `ledger_entries`
- `payment_attempts`
- `payment_provider_events`
- `refunds`
- `worker_compensations`
- `payouts`
- `payout_approvals`
- `reconciliations`

Use the existing finance/ledger architecture if present. Avoid duplicate ledgers.

## 17.7 Application platform

- `app_installations`
- `app_devices` (only if distinct from installation is needed)
- `app_releases`
- `app_release_artifacts`
- `app_update_campaigns`
- `app_update_events`
- `app_sync_batches`
- `app_sync_events`
- `app_diagnostics`
- `app_device_revocations`

## 17.8 Common data requirements

For relevant records:
- Primary key and stable public identifier.
- Tenant scope.
- Activity/branch scope where relevant.
- Created/updated timestamps.
- Actor/owner.
- Status with documented lifecycle.
- Version or optimistic concurrency field.
- Soft deletion only where safe and consistent.
- Audit history for sensitive actions.
- Appropriate indexes and unique constraints.
- Retention policy.
- Foreign-key and cascade behaviour reviewed for historical preservation.

Do not create every suggested table if existing entities already cover the use case.

---

# 18. API architecture and contract policy

## 18.1 API design principles

- Extend the current API style, versioning and authentication.
- Keep backend business logic in Laravel services/actions/domain layers consistent with the repository.
- Validate all input server-side.
- Enforce policies and tenant scoping server-side.
- Use idempotency for payments, sales, payouts and sync events.
- Return consistent errors and validation messages.
- Keep frontend DTOs aligned with documented API contracts.
- Add pagination/filtering consistent with current patterns.
- Avoid exposing database implementation details.

## 18.2 Potential API domains

These are design domains, not verified live endpoints:
- Business profile and activities.
- Taxonomy and onboarding.
- Catalogue import/versioning/analysis.
- Recommendations and decisions.
- Capability and configuration management.
- POS terminal profiles.
- Stocktake profiles and job lifecycle.
- Marketplace quotes, deposits and payouts.
- Device registration and revocation.
- Releases and update campaigns.
- Offline sync batches/events.
- Diagnostics and health.

Do not call an endpoint from the frontend until the Laravel endpoint exists and is tested, or a coordinated backend implementation is part of the same approved phase.

## 18.3 API contract preservation

Where verified in the current frontend/backend:
- Preserve paths and HTTP methods.
- Preserve camelCase JSON names.
- Preserve request and response fields.
- Preserve `{ data }` and `{ data, meta }` envelopes.
- Preserve enum/status values and meanings.
- Preserve pagination, sorting and filtering semantics.
- Preserve error codes and validation structure.
- Preserve Sanctum cookie/session/CSRF contract.
- Preserve credential inclusion and XSRF handling.
- Do not add bearer-token localStorage authentication.
- Keep DTOs in the established location and update API documentation.

If the project uses `src/lib/api.ts` `apiFetch`, `src/api/hooks/` and `src/types/api.ts`, continue those conventions. Verify before assuming.

---

# 19. Super Admin universal business configuration centre

This module is the control plane for industry configuration.

Suggested sections:
1. Industry directory.
2. Category and subcategory editor.
3. Onboarding question builder.
4. Capability library.
5. Configuration pack manager.
6. Rule and dependency manager.
7. Catalogue intelligence monitor.
8. Recommendation approval queue.
9. Tenant configuration explorer.
10. Configuration version history and rollback.
11. Entitlement and usage controls.
12. Simulation centre.
13. Migration centre.
14. Audit centre.

## 19.1 Super Admin controls

Super Admin should be able to:
- Create/edit/deactivate industry categories.
- Manage onboarding questions.
- Define capability metadata.
- Create/version configuration packs.
- Define safe auto-apply rules.
- Define approval-required rules.
- Set confidence thresholds and risk policies.
- Preview tenant impact.
- Simulate configurations.
- Approve/deny recommendations where platform policy allows.
- View tenant configuration history.
- Roll back supported configuration versions.
- Monitor adoption and failures.

High-risk global changes should use maker-checker approval and staged rollout.

---

# 20. Migration and existing-tenant compatibility

## 20.1 Non-negotiable rule

All existing tenants are in scope for the universal platform, but **no tenant is migrated blindly**. Every tenant passes compatibility assessment and simulation before activation.

## 20.2 Migration process

1. Inventory current schema, data, modules, roles, permissions and tenant configurations.
2. Build source-to-target mapping.
3. Identify missing, conflicting, duplicate or malformed records.
4. Define safe defaults and manual review cases.
5. Create a backup and verified restore procedure.
6. Run migration in an isolated copy/staging environment.
7. Simulate representative tenant workflows.
8. Reconcile counts, totals, balances, relationships and permissions.
9. Pilot selected tenants.
10. Obtain approval.
11. Execute idempotent, resumable batches.
12. Verify post-migration.
13. Monitor errors and tenant support issues.
14. Keep rollback/recovery plan available.

## 20.3 Preserve

- Tenant IDs and ownership.
- User IDs and role assignments.
- Branches, warehouses and departments.
- Product/catalogue IDs and history.
- Inventory balances and movement history.
- Sales, receipts and invoice references.
- Payment provider references.
- Stocktake jobs, snapshots, counts and evidence.
- Worker assignments and reviews.
- Subscription and billing history.
- Audit logs.
- External integration IDs.

## 20.4 Migration safeguards

- Never alter stock or financial history as a side effect.
- Never convert unknown values to arbitrary defaults without recording the mapping.
- Avoid destructive column/table changes until all dependent clients are compatible.
- Use additive schema first where possible.
- Use backfill jobs with checkpoints.
- Make jobs idempotent and resumable.
- Reconcile before and after.
- Record migration batch, tenant, actor, version and result.
- Stop rollout automatically on critical integrity failures.
- Provide tenant-specific exception handling.

---

# 21. Simulation, test and quality assurance programme

## 21.1 Required simulation profiles

At minimum, create isolated test fixtures for:
1. Supermarket.
2. Mini-market.
3. Clothing store.
4. Electronics shop.
5. Hardware shop.
6. Pharmacy/health retail (non-production regulated test environment).
7. Restaurant.
8. Takeaway.
9. Café.
10. Hotel.
11. Salon.
12. Spa.
13. Laundry.
14. Wholesale/distribution.
15. Manufacturer.
16. Agrovet.
17. Fuel retailer (simulation only until specialist controls approved).
18. Furniture shop.
19. School/institutional store.
20. Rental business.
21. Printing/stationery.
22. Auto spares.
23. Florist.
24. Professional services.
25. Mixed supermarket + bakery + restaurant tenant.

## 21.2 End-to-end scenario

For each profile, test:
1. Tenant registration.
2. Module selection.
3. Business activity setup.
4. Branch/department/warehouse creation.
5. Staff invitation and permissions.
6. Catalogue import and validation.
7. Catalogue declaration/version.
8. Intelligence analysis.
9. Recommendation and approval.
10. POS profile creation where selected.
11. POS sale/checkout/payment test.
12. Inventory movement.
13. Stocktake request and snapshot.
14. Worker assignment.
15. Online count.
16. Offline count and sync where supported.
17. QA/recount.
18. Tenant review.
19. Reconciliation approval.
20. Reports and audit verification.
21. Reanalysis after catalogue change.
22. Verify historical job/transaction snapshot remains unchanged.

## 21.3 Critical security tests

- Tenant A cannot read or mutate Tenant B data.
- Branch-scoped user cannot access unassigned branch.
- Stock taker cannot see expected quantity in blind count.
- Stock taker cannot edit catalogue or prices.
- Cashier cannot perform unauthorised refunds or discounts.
- User cannot approve own restricted action.
- Revoked device cannot continue authenticated sync.
- Offline payload from wrong tenant/user/job is rejected.
- Duplicate payment callback does not duplicate payment.
- Duplicate sync event does not duplicate count.
- Unauthorised release manager cannot publish update.
- Diagnostics do not leak secrets or business content.

## 21.4 Reliability tests

- Network drops during count.
- Browser/Electron closes unexpectedly.
- Device restarts with pending sync.
- Duplicate requests.
- Delayed payment callbacks.
- Partial sync acceptance.
- Server rejects stale payload.
- App update available during active count.
- Disk storage quota reached.
- Local data corrupted.
- API temporarily unavailable.
- Migration interrupted and resumed.

## 21.5 Regression

Run all existing backend and frontend test suites. Add regression tests around current production workflows before changing them. Include browser tests for high-risk flows and contract tests between frontend and Laravel.

---

# 22. Phased implementation roadmap

Each phase is a controlled deliverable. Do not skip gates.

## Phase 0 — Repository, architecture and production audit

**Goal:** Establish what exists and what is safe to change.

Tasks:
- Inspect backend/frontend repositories and deployment topology.
- Read API contract and current tests.
- Map tenant, role, permission, branch and activity models.
- Map catalogue, inventory, POS, stocktake and payment workflows.
- Map current tables and migrations.
- Identify current device/PWA/Electron work, if any.
- Identify technical debt and duplicate functionality.
- Record production safety constraints.
- Produce architecture and dependency diagrams.
- Build feature gap matrix against this document.

Deliverables:
- `docs/master/PHASE_0_REPOSITORY_AUDIT.md`
- `docs/master/CURRENT_STATE_ARCHITECTURE.md`
- `docs/master/API_CONTRACT_INVENTORY.md`
- `docs/master/DATABASE_ENTITY_INVENTORY.md`
- `docs/master/ROLE_PERMISSION_MATRIX.md`
- `docs/master/IMPLEMENTATION_GAP_MATRIX.md`
- Risk register and phase sequencing recommendation.

Exit gate:
- Product owner approves the verified current-state findings and phase plan.
- No production data or code changed as part of the audit.

## Phase 1 — Tenant and business foundation

**Goal:** Support one tenant business profile with multiple activities.

Tasks:
- Finalise tenant/business profile mapping.
- Introduce/version industry taxonomy.
- Support multiple activities per tenant.
- Associate activities with branches/departments.
- Preserve existing single-activity tenant behaviour.
- Add onboarding module selection (POS, stocktaking, both).
- Add setup progress/readiness states.
- Build compatibility mapping for existing tenants.

Exit gate:
- Existing tenants still authenticate and operate.
- Multi-activity test tenants work.
- Tenant/branch/activity isolation tests pass.

## Phase 2 — Capability, entitlement and configuration engine

**Goal:** Build the common control plane before adaptive modules.

Tasks:
- Capability registry.
- Entitlement checks.
- Configuration scopes and precedence.
- Configuration packs and versions.
- Dependencies/conflicts.
- Change logs and rollback support.
- Approval workflow.
- Feature flags.
- Super Admin configuration centre foundation.

Exit gate:
- Configuration changes are versioned, audited and permission-controlled.
- Entitlements and permissions remain separate.
- Sensitive changes cannot auto-apply.

## Phase 3 — Catalogue foundation and intelligence

**Goal:** Make catalogue the reliable source of truth and enable safe recommendations.

Tasks:
- Catalogue schema audit and extension.
- Product attributes and units.
- Variants and packaging.
- Catalogue import preview/validation.
- Catalogue versioning/snapshots.
- Catalogue declaration.
- Deterministic classification and signals.
- Recommendation records and approval queue.
- Optional model-assisted suggestions behind a feature flag.
- Audit and rollback.

Exit gate:
- Import does not corrupt existing catalogue.
- Analysis is explainable and reproducible.
- High-risk recommendations require approval.
- Active stocktake snapshots remain immutable.

## Phase 4 — Shared adaptive POS engine

**Goal:** Stabilise common POS workflows and terminal profiles.

Tasks:
- Audit existing POS and preserve working features.
- Shared terminal profile model.
- Search and barcode improvements.
- Cart persistence and robust checkout.
- Server-authoritative pricing/tax/stock/payment.
- Idempotent transaction/payment lifecycle.
- Shift/cash control integration.
- Industry profile configuration.
- Role-based terminal access.

Exit gate:
- Existing POS regression passes.
- Duplicate checkout/payment tests pass.
- No frontend-only authority over financial state.

## Phase 5 — Initial industry POS experiences

**Goal:** Prove the shared engine across diverse business models.

Prioritised profiles:
1. Retail/supermarket.
2. Restaurant/takeaway.
3. Wholesale/distribution.
4. Salon/service.
5. Hardware/measurement.

Tasks:
- Configure layouts and workflows.
- Add only verified required attributes and fields.
- Add profile-specific validations.
- Test cross-activity and mixed-tenant scenarios.

Exit gate:
- Five profiles pass simulation using shared engine.
- No duplicated industry-specific transaction core.

## Phase 6 — Adaptive stocktaking engine

**Goal:** Reuse one stocktake engine with activity-specific count profiles.

Tasks:
- Stocktake profile/version model.
- Blind count controls.
- Count methods and unit handling.
- Barcode/manual search.
- Batch/expiry/serial/variant/measurement requirements.
- Job snapshot and cutoff.
- Count event audit.
- QA/recount and tenant review.
- Worker performance model.
- Tenant-only and marketplace job modes.

Exit gate:
- Stock takers cannot access restricted catalogue/expected-stock data.
- Count history and snapshots are immutable.
- Recount and approval workflows pass.

## Phase 7 — Marketplace and financial settlement

**Goal:** Implement managed stocktake operations safely.

Tasks:
- Request, scope and quote.
- Configurable deposit.
- Tenant acceptance/payment.
- Worker compensation.
- Assignment and progress.
- Review, dispute and recount.
- Ledger and reconciliation.
- Payout approval.
- Recurring request generation.
- Payment provider integration tests.

Exit gate:
- No payout before approved completion.
- Idempotent payment callbacks.
- Financial reconciliation passes.
- Legal/accounting review completed before production money flow.

## Phase 8 — Mixed businesses and broader industry profiles

**Goal:** Support several activities in one tenant and expand the taxonomy.

Tasks:
- Activity-specific terminal/profile assignment.
- Shared vs separated catalogue rules.
- Cross-activity reports.
- Activity-specific stocktake profiles.
- Remaining industry simulation profiles.
- Tenant configuration conflict handling.

Exit gate:
- Mixed business simulation passes.
- Branch/activity access is correct.
- Shared data does not leak across unauthorised scopes.

## Phase 9 — Role dashboards and operational reporting

**Goal:** Make each role's daily work coherent.

Tasks:
- Role-based navigation.
- Owner/manager/cashier/inventory/stocktake/finance dashboards.
- Operational notifications.
- Reports and exports.
- Audit views.
- Empty/loading/error/offline states.

Exit gate:
- Dashboards use live API data.
- Permissions enforced by backend.
- No fabricated production metrics.

## Phase 10 — PWA foundation

**Goal:** Make the existing web application installable without breaking web access.

Tasks:
- Manifest and icons.
- Installability.
- Service worker.
- Static asset caching.
- Offline fallback.
- Safe update lifecycle.
- Device/browser test matrix.
- PWA install help page.

Exit gate:
- Existing browser workflows remain functional.
- Sensitive API data is not indiscriminately cached.
- PWA update does not destroy unsynced work.

## Phase 11 — Offline stocktaking and sync

**Goal:** Deliver reliable offline assigned-job counting.

Tasks:
- Local encrypted persistence strategy.
- Job-scoped data download.
- Local count drafts/events.
- Durable sync queue.
- Idempotency.
- Conflict handling.
- Per-event sync result.
- Logout/revocation/expiry behaviour.
- Recovery and corruption tests.

Exit gate:
- Offline count survives restart.
- Duplicate sync does not duplicate counts.
- Conflicts are explicit.
- Only authorised job data is available offline.

## Phase 12 — Electron desktop shell

**Goal:** Deliver signed downloadable desktop apps using the shared frontend.

Tasks:
- Electron project integration.
- Secure preload and IPC.
- Navigation/content security.
- OS secure storage.
- File import/export.
- Printing.
- Notifications/system tray where supported.
- Windows/macOS/Linux build pipeline.
- Code signing and notarisation where required.
- Update integration.

Exit gate:
- Security review passes.
- Supported builds install and update.

Phase status: In progress. The owner supplied `https://communitygroup.co.ke/app` as the production
target, and the desktop validation workflow now uses it, but that workflow has not yet been run.
The owner reports signing/notarization secrets are configured in CI, but they have not been
verified by a release build; the trusted update feed is not configured. Verify the origin in CI,
configure the feed, then install and update signed builds on supported operating systems. CI
artifacts built against `https://communitygroup.co.ke/app` are packaging checks only and are not
deployable releases. See the [Phase 12 status report](./docs/master/PHASE_12_ELECTRON_DESKTOP_STATUS.md)
for implementation and verification details.
- No unsafe Node access from renderer.
- Unsynced work survives application update.

## Phase 13 — Download centre and release management

**Goal:** Control distribution and staged releases.

Tasks:
- Release/artifact metadata.
- Official download page.
- Platform detection.
- Checksums/signature metadata.
- Release notes.
- Stable/beta/internal channels.
- Staged rollout and pause.
- Rollback policy.
- Update telemetry.

Exit gate:
- Only authorised signed releases are published.
- Rollout can be paused.
- Users are not forced to update during critical unsynced work.

## Phase 14 — Super Admin device and application management

**Goal:** Give Super Admin visibility and control over installations.

Tasks:
- Device registration.
- Tenant/user association.
- Installation analytics.
- Version distribution.
- Last seen and sync health.
- Update failures.
- Revocation and reauthentication.
- Privacy-controlled diagnostics.
- Audit trail.

Exit gate:
- Revoked devices lose future access.
- Device data is tenant-scoped.
- Analytics are based on real events.
- No secrets or business content leak into telemetry.

## Phase 15 — Existing tenant migration and rollout

**Goal:** Bring existing tenants onto the new architecture safely.

Tasks:
- Tenant-by-tenant compatibility report.
- Data mapping and dry run.
- Backup/restore verification.
- Pilot.
- Resumable migration batches.
- Reconciliation.
- Tenant communication/support.
- Controlled activation.
- Post-migration monitoring.

Exit gate:
- No unexplained record/balance discrepancies.
- All critical workflows pass.
- Rollback/recovery is tested.
- Product owner authorises general rollout.

## Phase 16 — Hardening and continuous improvement

**Goal:** Improve scale, security and operational maturity.

Tasks:
- Performance and load testing.
- Security assessment and penetration testing.
- Accessibility review.
- Backup/restore drills.
- Disaster recovery.
- Monitoring and alerting.
- API deprecation policy.
- Release governance.
- Industry profile expansion.
- Documentation and support readiness.

Exit gate:
- Operational runbooks and support ownership exist.
- Critical/high security findings are resolved or formally accepted.
- Production SLOs and monitoring are defined.

---

# 23. Phase delivery template

Every phase must have its own implementation brief with:

1. Objective and measurable outcomes.
2. In-scope requirements.
3. Explicitly out-of-scope requirements.
4. Verified current-state dependencies.
5. Database changes and migration plan.
6. API changes and contract impact.
7. Frontend changes.
8. Permission/security impact.
9. Data migration/backfill impact.
10. Tests and fixtures.
11. Observability/logging.
12. Rollback/recovery plan.
13. Documentation updates.
14. Acceptance checklist.
15. Approval gate.

A phase is not complete because code compiles. It is complete only when its acceptance tests pass and evidence is recorded.

---

# 24. Definition of done

A feature is done only when all applicable points are satisfied:

- Requirements implemented against approved scope.
- Existing behaviour preserved or approved migration provided.
- Backend validation and authorisation implemented.
- Tenant and branch isolation tested.
- API contract documented.
- Frontend DTOs/hooks aligned.
- Loading, empty, error, success and offline states handled.
- No fake/mock production data.
- Audit trail implemented for sensitive actions.
- Accessibility and responsive behaviour checked.
- Automated tests added and passing.
- Regression tests pass.
- Security tests pass.
- Migration is reversible or has documented recovery.
- Logs/metrics do not expose secrets or unnecessary personal data.
- Documentation updated.
- Product owner acceptance recorded.

---

# 25. Risks and controls

| Risk | Control |
|---|---|
| Live tenant disruption | Audit first, additive migration, pilot and rollback |
| Tenant data leakage | Backend tenant scoping and automated isolation tests |
| Industry over-customisation | Shared engines and versioned configuration packs |
| Incorrect AI classification | Evidence, confidence, approval and rollback |
| Stocktake disputes | Immutable snapshots, audit events and recount |
| Incorrect inventory valuation | Preserve current costing method and finance approval |
| Duplicate payments | Idempotency, callback verification and reconciliation |
| Premature worker payout | Review, maker-checker and payout authorisation |
| Offline data exposure | Minimal scoped data, encryption, expiry and revocation |
| Sync conflicts | Explicit conflict state; never silently overwrite |
| Unsafe Electron access | Context isolation, sandbox, narrow IPC and signed builds |
| Broken API clients | Contract tests and coordinated versioning |
| Migration data loss | Backup, restore rehearsal, checksums and reconciliation |
| Fake dashboard analytics | Server-derived metrics and documented definitions |
| Uncontrolled release | Signed artifacts, staged rollout and pause/rollback |
| Commercial uncertainty | Configurable prices, limits and deposits; no hardcoding |

---

# 26. Open decisions that must remain configurable or be approved

Do not invent final answers for:
- Subscription tiers, pricing and usage limits.
- Device limits.
- Stocktake pricing formula and product bands.
- Deposit percentage and timing.
- Worker compensation formula.
- Review window and escalation timing.
- Refund and cancellation policy.
- Tax treatment and rates.
- Inventory valuation method.
- Offline POS scope.
- Data retention periods.
- Supported OS versions and CPU architectures.
- Release signing/distribution account ownership.
- Final domain and artifact hosting.
- Regulated industry workflows.
- Accounting/legal treatment of customer deposits and payouts.

Record each decision in an ADR or product decision log with owner, date, rationale and impact.

---

# 27. Documentation structure

Maintain a clear documentation set. Suggested structure:

```text
docs/
  master/
    BRATHAMATU_MASTER_IMPLEMENTATION.md
    CURRENT_STATE_ARCHITECTURE.md
    API_CONTRACT_INVENTORY.md
    DATABASE_ENTITY_INVENTORY.md
    ROLE_PERMISSION_MATRIX.md
    IMPLEMENTATION_GAP_MATRIX.md
    RISK_REGISTER.md
    PRODUCT_DECISION_LOG.md
  universal-business/
    INDUSTRY_TAXONOMY.md
    MULTI_ACTIVITY_TENANT_MODEL.md
    CAPABILITY_CONFIGURATION_ENGINE.md
    CATALOGUE_INTELLIGENCE.md
    ADAPTIVE_POS_SPECIFICATION.md
    ADAPTIVE_STOCKTAKING_SPECIFICATION.md
    SIMULATION_TEST_MATRIX.md
  marketplace/
    STOCKTAKE_MARKETPLACE_WORKFLOW.md
    FINANCIAL_LEDGER_AND_PAYOUTS.md
    DISPUTES_AND_RECOUNTS.md
  application-platform/
    PWA_SPECIFICATION.md
    ELECTRON_ARCHITECTURE.md
    OFFLINE_SYNC_SPECIFICATION.md
    DOWNLOAD_CENTRE.md
    RELEASE_MANAGEMENT.md
    DEVICE_MANAGEMENT.md
    SECURITY_AND_PRIVACY.md
  phases/
    PHASE_0_REPOSITORY_AUDIT.md
    PHASE_1_TENANT_FOUNDATION.md
    ...
  operations/
    MIGRATION_RUNBOOK.md
    RELEASE_RUNBOOK.md
    BACKUP_RESTORE_RUNBOOK.md
    INCIDENT_RESPONSE.md
```

The master file remains the top-level contract. Phase documents may refine it but must not silently contradict it.

---

# 28. Master prompt for GitHub Copilot / coding agent

Use the following prompt in the actual BrathaMatu repository. Attach or place this master file in the repository so the agent can read it.

## MASTER IMPLEMENTATION PROMPT

You are the senior software architect and implementation engineer for BrathaMatu.

Read the complete `BRATHAMATU_MASTER_IMPLEMENTATION.md` before doing any work. Treat it as the approved product and architecture baseline, subject to verified current-state findings and explicit owner approval.

### Mission

Evolve the existing live BrathaMatu platform in controlled phases into a multi-activity, multi-industry SaaS platform with shared adaptive POS, inventory and stocktaking engines, managed stocktaking marketplace, catalogue intelligence, PWA, Electron desktop application, offline stocktaking, download/release management and Super Admin device/application management.

### First instruction: audit, do not code

Your first task is Phase 0 only.

1. Inspect the entire repository structure.
2. Identify Laravel backend and React/TanStack frontend boundaries.
3. Read composer/package manifests and lockfiles.
4. Inspect migrations and current database schema.
5. Inspect routes, controllers, services/actions, models, policies, middleware and jobs.
6. Inspect auth/session/CSRF implementation.
7. Inspect API documentation and frontend API client, DTOs and hooks.
8. Inspect tenant, branch, activity, roles and permissions.
9. Inspect catalogue, inventory, POS, stocktake, payment, marketplace and subscription modules.
10. Inspect existing PWA, Electron, offline, sync and device-management work, if any.
11. Inspect tests, CI, build scripts and deployment configuration.
12. Identify duplicated functionality, dead code and risky coupling.

Do not assume a feature is missing until you search for it. Do not assume a feature is complete merely because a screen exists.

### Phase 0 output

Create the audit documents specified in Section 27. Include:
- Verified current architecture.
- Existing modules and exact file paths.
- Existing tables and relationships.
- Existing API paths/methods/payloads.
- Current roles/permissions.
- Current test coverage.
- Gaps against the master specification.
- Risks and dependencies.
- Proposed phase order.
- Files likely to change in Phase 1.
- Any product decisions that block implementation.

Clearly distinguish verified facts, inferred risks and recommendations.

### Stop after Phase 0

Do not implement later phases in the same run. Present the audit and ask for approval to begin Phase 1. If the user explicitly approves a particular phase, implement only that phase and its approved dependencies.

### Engineering rules

- Preserve all existing live functionality.
- Preserve tenant data, IDs, roles, branches, catalogue, stock, sales, payments, stocktakes, subscriptions and audit history.
- No destructive migrations without explicit approval and verified backup/restore.
- Prefer additive, backward-compatible schema and API changes.
- Do not rewrite the application or replace the framework.
- Do not create duplicate tables/services/components.
- Do not invent endpoints or call endpoints that do not exist.
- Do not introduce mock APIs or production fake data.
- Do not hardcode commercial pricing, tax, valuation, deposits, compensation or entitlement limits.
- Backend is authoritative for permissions, stock, prices, tax, payments and approvals.
- Enforce tenant/activity/branch/warehouse scope server-side.
- Keep capability, configuration, entitlement, permission and recommendation as separate concepts.
- Sensitive configuration requires approval.
- Never let stock takers edit catalogue or expected quantities.
- Never silently overwrite stock, counts, sales, payments or financial records.
- Use idempotency for payments and offline sync.
- Keep offline scope limited to authorised data and approved workflows.
- Electron must use secure isolation, narrow IPC and signed builds.
- Do not expose secrets in frontend, logs or diagnostic reports.
- Add tests before changing high-risk workflows.
- Update documentation with every phase.

### Frontend contract

If the current repository confirms the existing conventions, continue using:
- `apiFetch` in `src/lib/api.ts`.
- Hooks in `src/api/hooks/`.
- DTOs in `src/types/api.ts`.
- CamelCase JSON.
- Existing response envelopes and pagination.
- Existing Sanctum session-cookie and CSRF/XSRF flow.
- Existing credentials and auth behaviour.

Do not store auth tokens in localStorage or replace cookie auth with bearer tokens unless the product owner approves a fully documented security architecture change.

### Backend contract

Use the existing Laravel architecture and patterns. Reuse existing models, policies, services, jobs, events, notifications and API resources where appropriate. Validate and authorise on the backend. Keep controllers thin according to current project conventions. Use transactions for multi-record financial/inventory operations. Add indexes and constraints only after reviewing data and query patterns.

### Database and migration rules

Before any migration:
- Explain why each table/column/index is required.
- Identify existing equivalents.
- Explain tenant scope and foreign keys.
- Define backfill/default behaviour.
- Define rollback and recovery.
- Test against a copy of representative existing data.
- Never drop or rename a live column until all clients are compatible and approval is recorded.

### Testing rules

For each phase:
- Unit tests.
- Feature/API tests.
- Permission and tenant-isolation tests.
- Contract tests.
- Frontend component/hook tests where appropriate.
- End-to-end tests for critical workflows.
- Migration tests.
- Regression suite.
- Failure/retry tests for payments and sync where relevant.

Do not report tests as passing unless you actually ran them. Report command, result and any skipped tests.

### Phase execution report

At the end of each approved phase, provide:
1. What was implemented.
2. Files created/changed.
3. Database changes.
4. API changes.
5. Permissions/security changes.
6. Tests added and commands run.
7. Test results.
8. Migration and deployment requirements.
9. Rollback/recovery steps.
10. Known limitations.
11. Acceptance checklist status.
12. Exact next phase recommendation.

Never claim production deployment or data migration unless it was explicitly authorised and verifiably completed.

### Definition of success

BrathaMatu must remain a functioning live application throughout the programme. New capabilities must be integrated into the existing architecture, tenant boundaries must remain secure, and each phase must be independently testable and releasable.

**Begin with Phase 0 audit only.**

---

# 29. First execution checklist

The first coding-agent run should do only the following:

- [ ] Read this entire master specification.
- [ ] Map the repositories and application boundaries.
- [ ] Inspect the live API contract.
- [ ] Inspect current database entities and migrations.
- [ ] Inspect roles and permissions.
- [ ] Map existing POS, inventory and stocktake workflows.
- [ ] Map payment and marketplace workflows.
- [ ] Inspect PWA/Electron/offline work already present.
- [ ] Run existing tests without changing production data.
- [ ] Create Phase 0 audit documentation.
- [ ] Produce gap and risk matrices.
- [ ] Recommend the smallest safe Phase 1 scope.
- [ ] Stop and request approval.

---

# 30. Final product architecture principle

The configuration engine is the centre of the universal BrathaMatu platform.

**Business profile + activities + approved capabilities + tenant configuration** determine the relevant catalogue attributes, POS terminal experience, stocktaking profile, inventory workflows, dashboards and reports.

The web application, PWA and Electron desktop application are different delivery experiences for the same platform. They must share identity, APIs, permissions and business records.

The marketplace is a controlled operational and financial workflow on top of the shared stocktaking engine. It must preserve independent physical counts, tenant review, auditability and authorised financial settlement.

The implementation sequence is therefore:

**Audit → tenant/activity foundation → capability/configuration engine → catalogue intelligence → shared POS → adaptive stocktaking → marketplace settlement → mixed-industry profiles → dashboards → PWA → offline sync → Electron → download/release management → device management → tenant migration → hardening.**

No phase should compromise the live system to accelerate the next one.

---

**End of master specification.**
