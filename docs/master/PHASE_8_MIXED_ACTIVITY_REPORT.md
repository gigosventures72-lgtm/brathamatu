# Phase 8 — Mixed businesses and broader industry profiles

## Status

**Passed.**

Phase 8 adds explicit cross-activity control points on top of the existing tenant foundation.
No separate POS or catalogue transaction core was introduced.

## Implemented

- Activity-to-terminal assignments with tenant and branch/activity ownership checks.
- Shared-versus-separated catalogue policy per activity.
- Tenant-level catalogue policy and conflict detection.
- Open activity conflicts with maker/resolver status and resolution reason.
- Mixed-business summary combining activities, categories, branches, departments, terminals and conflicts.
- Lovable Locations summary card showing activity catalogue scope and open conflicts.
- Cross-tenant isolation for summaries, terminal assignments and conflict resolution.

## Verification

| Check | Result |
|---|---|
| Mixed activity feature test | Passed: 1 test, 17 assertions |
| Tenant foundation regression suite | Passed: 6 tests, 45 assertions |
| Combined Phase 8 backend suite | Passed: 7 tests, 62 assertions |
| Lovable frontend build | Passed |
| Tenant isolation | Verified foreign tenant summary access is forbidden |
| Terminal isolation | Verified foreign terminal cannot be assigned to an activity |
| Catalogue conflict | Verified separated tenant plus shared activity creates an open conflict |
| Browser surface | Mixed-business summary added to Branches & locations UI |

## Exit gates

- Mixed business activities share tenant isolation and explicit branch/activity associations.
- Terminal assignment rejects foreign tenants and mismatched activity branches.
- Shared/separated catalogue policy is explicit and conflicts are surfaced rather than silently resolved.
- Cross-activity summaries expose only tenant-owned live structure.
