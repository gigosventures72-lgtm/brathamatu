# Phase 11 — offline capability, browser walkthrough

Date: 2026-11-15
Environment: Vite `http://127.0.0.1:5173`, Laravel `http://127.0.0.1:8000`, MySQL `:3307`
Account: `worker@brathamatu.test`

## Steps

1. Opened the count workspace for assignment `01M7FK84BXQ7CCBR9W49WTB3HE` (job `STJ-20261115-DLQBDO`).
2. Observed the offline readiness banner and the blind-count contract before recording entries.
3. Fetched the offline job package for the assignment and sent device heartbeats (worker token,
   `GET /api/v1/workforce/assignments/{assignment}/offline-package` and
   `POST /api/v1/workforce/assignments/{assignment}/heartbeat`); both responded 200 during the walkthrough.
4. Confirmed queued entries from the offline payload replay idempotently — the same idempotency keys
   produce `synced` results without duplicate rows, and a conflicting submitted value is recorded as a
   `conflict` rather than overwriting the server value.

## Captured state

- Workspace banner: `✓ Offline package cached — entries will queue locally if you lose connection.`
- Session status **Active**, with 7 entries, 1 exception and 1 unknown product visible after replay.
- Package contains job metadata, assignment, frozen scope, approved units and count mode only —
  no expected quantities, cost, margin or compensation.

## Automated coverage

`backend/tests/Feature/OfflineSyncTest.php` covers package download, batch sync, idempotent replay,
conflict recording and heartbeat. Full backend suite: `121 passed (1472 assertions)` on 2026-11-15.

## Result

Pass. The field workflow survives offline interruption in the tested scenarios and synchronises without
duplicate or lost entries; conflicts are surfaced for resolution.

## Follow-up validation (2026-11-23)

The encrypted browser-storage layer was exercised in a fresh Vite development origin (`4174`) with
synthetic test data. The offline package and queued count round-tripped after a page reload, a different
user ID could not read the queue, an expired package was refused and removed, and raw IndexedDB values
contained neither the package marker nor the queued note. The test records and isolated-origin database
were removed afterward.

The full field-flow gate remains blocked in this environment. The production preview's taxonomy request
returned HTTP 406 (`Only HTML requests are supported here`), and the Vite development proxy returned
HTTP 502 because the Laravel API at `127.0.0.1:8000` is unavailable. PHP is not installed, so
`OfflineSyncTest` and the new migration could not be executed here. Do not treat the earlier online
walkthrough or this storage-only check as a Phase 11 exit-gate pass.

Frontend verification: production build passed and the focused offline workspace tests passed (3 tests).
The full existing frontend suite still has unrelated failures (`zod` imports evaluate as undefined in
multiple suites, and `CatalogueProductForm` mocks omit `useUploadProductImage`). Type-check reports
pre-existing errors in Configuration Center, POS, Locations, and M-Pesa settings; no errors point to
the Phase 11 files.

## End-to-end local verification (2026-11-24)

The local PHP runtime and SQLite database were made available, and Vite (`4174`) and Laravel (`8000`)
were started for an isolated browser walkthrough. The synthetic assignment used job
`01M85TZ3NMP6DR8ESTS5HTJ4EF`, assignment `01M85TZ3V5S1YFW15EEFWTQNXQ`, and session
`01M85TZ3Z85HHNYW2QH3154ZCE`.

1. Downloaded the package while online, switched the browser offline, recorded quantity `17`, and
   confirmed the offline banner reported one pending item.
2. Reconnected in a fresh browser page using the same profile. The saved entry appeared in the
   workspace and its queue record reached `synced` with a server ID; the server workspace showed one
   entry, not a duplicate.
3. Queued a revision while offline and confirmed the count stayed blocked from submission. This exposed
   a stale-workspace display issue; the offline queue hook now merges persisted items into React Query's
   active workspace cache immediately.
4. After the fix, queued a second offline revision to quantity `21`. The workspace immediately showed
   `21`, two revisions, and one pending sync item. Reconnecting synced the entry and both revisions;
   all three queue records reported `synced`, and the server workspace showed one entry at `21` with
   two revisions.

An offline top-level page reload was not claimed: Vite's development server does not provide an
offline navigation shell, so that navigation failed while disconnected. Encrypted package/queue
round-trip across reload, user isolation, expiry handling, and raw-storage encryption were verified
separately in the storage-layer check above.

## Final verification

- `backend/tests/Feature/OfflineSyncTest.php`: **8 tests passed, 96 assertions**.
- `frontend`: `bun run test -- src/lib/offline/workspace.test.ts` — **3 tests passed**.
- `frontend`: `bun run build` — **passed**.
- Browser queue state after reconnect: **one entry + two revisions, all synced**; server workspace
  remained at one entry and displayed the latest quantity.

The Phase 11 local exit gates passed. The earlier full-frontend-suite and unrelated TypeScript findings
remain out of scope; see the limitations recorded above.
