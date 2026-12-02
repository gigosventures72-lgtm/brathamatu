# Phase 10 — PWA foundation

## Status

**Passed.** The app now has an installable manifest and PNG icons, a persistent
installation banner with platform-specific help, an offline navigation fallback,
and a conservative service-worker cache policy.

## Implementation

- Added the web app manifest, 192px/512px PNG icons and document metadata.
- Added an accessible fixed install banner. It uses the native install prompt when
  the browser provides one, and otherwise links to the desktop, Android and iOS
  installation instructions.
- Added a service worker that caches only the offline shell and successful,
  versioned same-origin application assets. API requests, tenant uploads and
  unversioned resources are not cached.
- Document navigations are network-only; failed navigations show the offline page.
- Worker updates do not call `skipWaiting`, clear IndexedDB or touch the stocktake
  sync queue. The UI explains that a waiting update applies after BrathaMatu tabs
  close.
- Added `/pwa-install` to the TanStack route configuration and generated route tree.

## Verification

| Check | Result |
|---|---|
| Production frontend build | Passed |
| Focused service-worker tests | Passed: 3 tests for API/upload exclusion, versioned-asset cache policy and offline fallback |
| Focused ESLint | Passed for new PWA lifecycle, help page and worker tests |
| Production preview routes/assets | Passed: help page, manifest, worker, offline page, PNG icons and app stylesheet returned HTTP 200 |
| Browser install/help flow | Passed: install banner visible on both public home and help pages; banner link opened `/pwa-install` |
| Browser PWA metadata/worker | Passed: standalone manifest, PNG icon sizes/types and controlling active worker verified |
| API-data cache exclusion | Passed: no `/api` requests found in service-worker caches |
| Update lifecycle | Passed: browser showed a waiting update notice; worker waits rather than force-reloading open pages |
| Offline fallback | Passed during browser offline navigation; saved-count guidance displayed on the fallback page |

The existing app-routing test suite could not be used for additional route assertions:
it fails during module discovery at `src/lib/api/schemas.ts` with the known
`z.object` runtime error, before any assertions execute. The PWA help route itself
was verified in the production browser.

## Browser/install limitation

The integrated browser did not emit the browser-specific `beforeinstallprompt`
event, so an OS-level install confirmation was not performed. The persistent banner
remains available and links to the correct browser installation steps; native
installation behavior should be confirmed in supported desktop/mobile browsers
over HTTPS.

## Exit gate

The existing application build and browser navigation remain functional. API and
tenant data are excluded from caches; offline fallback and deferred worker updates
are in place without touching unsynced stocktake storage. Phase 11 may proceed.
