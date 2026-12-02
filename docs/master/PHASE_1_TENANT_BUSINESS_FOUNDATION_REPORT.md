# Phase 1 — Tenant and business foundation

**Status:** Passed  
**Verified:** 2026-11-22  
**Scope:** One tenant business profile with multiple activities, versioned industry taxonomy,
requested modules, activity-to-branch/department associations, setup readiness and legacy
compatibility.

## Delivered

- Added a versioned industry taxonomy with 25 baseline categories and Super Admin APIs for draft
  versions, category maintenance and publishing.
- Added tenant activities and branch/department activity associations. Server-side validation
  enforces tenant isolation, branch-to-department activity consistency and primary-activity rules.
- Added `requested_modules` independently of `operating_mode` and subscription entitlements.
- Added onboarding selection and readiness blockers for the requested POS and/or stocktaking modules.
- Preserved legacy tenant industry and operating-mode fields; migration backfills existing tenants
  with a primary activity, initial stocktaking request and existing branch/department associations.
- Updated registration, tenant settings and branch/department screens, plus the OpenAPI contract.
- Corrected organisation-profile save feedback so a successful profile save shows its own success
  state rather than the module-request confirmation.

## Taxonomy completion update — 2026-11-23

- Expanded the published directory from the original 25 top-level categories to **224 entries**:
  25 top-level categories and 199 subcategories.
- Every entry has a published category configuration pack, registered capability suggestions,
  onboarding questions and catalogue attributes where defined.
- Applied the additive taxonomy seed migration to the local SQLite database. Verification returned
  224 categories, 224 category packs and 224 published pack versions. No production database was
  migrated.

## Migration and rollback

The additive migration is
[`2026_11_21_000000_create_industry_and_multi_activity_foundation.php`](../../backend/database/migrations/2026_11_21_000000_create_industry_and_multi_activity_foundation.php).
Rollback removes the Phase 1 tables and added columns; it does not rewrite legacy tenant fields.
No production database was migrated or modified.

## Verification evidence

- Backend focused suites: **20 tests passed, 133 assertions**, including taxonomy publishing,
  registration compatibility, migration backfill for legacy tenants and locations, onboarding
  readiness, branch/department consistency, tenant isolation and OpenAPI route parity.
- Frontend typecheck: `bun x tsc --noEmit` passed.
- Frontend production build: `bun run build` passed.
- Frontend full suite: **13 test files and 30 tests passed** with the default
  `bun x vitest run` command. The catalogue-form tests now populate inputs with change events rather
  than slow per-keystroke simulation, avoiding timeout and cross-test residue under parallel load.
- Updated catalogue-form test passes targeted ESLint and TypeScript checks.
- Browser verification used a temporary SQLite database outside the workspace. The API health
  endpoint returned 200 with all checks green. A seeded owner logged in, saved module requests,
  created a bakery activity from the published taxonomy, assigned it to a branch and department,
  and confirmed the saved state in the UI.
- Rechecked the premium Lovable frontend in the browser against the isolated SQLite API: public
  taxonomy returned 25 categories, owner sign-in and dashboard loaded, the POS + stocktaking
  request saved, a categorized bakery activity was created, and the branch activity assignment
  updated and displayed. Profile-save success feedback was also confirmed. The local `.env`
  expects Redis, which was unavailable; browser checks used an array cache and an extended local
  PHP request timeout. No production service or data was touched.
- Focused registration and locations tests passed.
- Current verification rerun: the Phase 1 backend feature suites passed **19 tests / 130
  assertions**; the focused frontend registration and locations tests passed **2 tests**; direct
  TypeScript checking and the Lovable production build passed.
- The current full frontend Vitest rerun passed **13 files / 30 tests** with one worker; targeted
  registration and locations tests also passed. ESLint reports pre-existing formatting violations
  in the settings file (and the workspace-wide lint also reports a formatting issue in
  `e2e-public/public-website.spec.ts`); unrelated formatting was intentionally left untouched.

## Exit gate and limitations

Existing tenant authentication/dashboard access, the multi-activity workflow and tenant/branch
isolation checks passed. Phase 1 is complete. MySQL/Redis production behavior and a production
migration remain unverified and require a separately approved deployment rehearsal. The temporary
browser-test database and servers are not production resources.
