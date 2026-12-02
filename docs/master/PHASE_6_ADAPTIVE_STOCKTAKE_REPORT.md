# Phase 6 — Adaptive stocktaking engine

## Status

**Passed.**

The existing blind/guided count engine is preserved and now receives a versioned activity count profile.
Its catalogue scope, unit approvals, revisions, submission lock and worker isolation remain intact.

## Implemented

- Versioned stocktake count profiles and profile versions.
- Published baseline profiles for general, retail, restaurant, wholesale, pharmacy, hardware and serial assets.
- Tenant/job profile assignment with published immutable snapshots and optional cutoff.
- Count sessions pin the assigned profile and profile version.
- Session profile snapshot includes blind/guided mode, batch/serial/expiry requirements and cutoff.
- Worker count workspace exposes profile name and version while preserving blind-count secrecy.
- Existing append-only revisions, exception reports, unknown-product reports, recount and submission locks remain unchanged.

## Verification

| Check | Result |
|---|---|
| Count engine suite | Passed: 9 tests, 140 assertions |
| Count, QA/recount and offline combined suite | Passed: 33 tests, 510 assertions |
| Lovable frontend build | Passed |
| Blind count secrecy | Verified no expected quantity or valuation was exposed |
| Session snapshot | Verified profile id, version and cutoff are pinned at count-session start |
| Revisions | Existing append-only revision tests remained passing |
| Submission lock | Existing submitted-session and recount regressions remained passing |

## Exit gates

- Workers cannot access expected quantity or valuation through the count workspace.
- Count entries and revisions remain append-only/idempotent and submission locks are immutable.
- Recount and tenant/QA review flows remain unchanged and passed existing regression suites.
- Profile assignment is separate from the existing stocktake job lifecycle and can be rolled forward only by publishing a new profile version.
