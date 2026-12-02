# Phase 4 — Shared adaptive POS engine

## Status

**Passed.**

The existing POS workflows are retained and the shared engine now has explicit terminal profiles,
browser cart persistence and server-side idempotency for shifts and sales.

## Implemented

- Additive terminal profile fields: `profile_key`, `profile_settings` and `cart_mode`.
- Tenant and branch-safe terminal profile payloads.
- Idempotency keys and request hashes for POS shifts, sales and returns.
- Idempotent replay of the same shift or sale key; different payloads with the same key are rejected.
- Lovable POS basket persistence by tenant and terminal in browser storage.
- Stable terminal initialization before cart restore/persistence.
- Existing server-authoritative selling price, tax, discount, payment, inventory and receipt behavior preserved.

## Verification

| Check | Result |
|---|---|
| Phase 4 profile/idempotency feature test | Passed: 1 test, 13 assertions |
| Full POS regression suite | Passed: 14 tests, 183 assertions |
| Lovable frontend build | Passed |
| Browser POS page | Passed; terminal list and active catalogue loaded |
| Open shift | Passed; browser showed an open shift with opening float |
| Cart persistence | Passed; Bread 400g persisted to tenant/terminal local storage and restored after reload |
| Profile API | Passed in backend test: restaurant profile and table cart mode |
| Idempotency API | Passed in backend test: duplicate sale replay reused one sale and conflicting details were rejected |

## Category coverage update — 2026-11-23

- Terminal setup now accepts every published business category and subcategory. The server resolves
  the broad POS profile and cart mode from the active taxonomy entry, and stores the selected
  category, configuration-pack references and suggested features on the terminal.
- POS setup and the active terminal display category-specific recommended workflows. Specialized
  sale context fields are available for restaurant, wholesale, service, hardware, pharmacy, hotel
  and fuel profiles. Recommendations do not grant entitlements or permissions.
- Backend POS and taxonomy regression suites passed **25 tests / 3,579 assertions**. The browser
  exposed all 224 category choices and verified subcategory recommendations plus pharmacy, hotel
  and fuel terminal workflows.
- The running Vite server transformed the changed POS and API modules successfully. A fresh
  production build and TypeScript check could not run in this environment because Bun/Node is not
  available on PATH.

## Exit gates

- Existing POS workflows and server-authoritative financial snapshots remain intact.
- Repeated shift and sale submissions do not create duplicate records.
- Reusing an idempotency key with different details fails explicitly.
- Browser carts are terminal-scoped and survive page reload; checkout remains server-authoritative.

No production migration, seed, deployment or live-provider action was performed.
