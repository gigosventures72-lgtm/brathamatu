# Phase 14 — Super Admin device management status

**Status: In progress — implementation added; exit gates are not yet verified.**

## Scope delivered

- Added a general desktop installation registry keyed by installation ID and user, with tenant
  association, platform, architecture, app version, last seen/sync timestamps, update-failure
  aggregates, revocation state and reauthentication requirement.
- Electron now creates and persists a random installation UUID under its application data directory.
  Damaged identity data is rejected rather than silently replaced. The identity is not a hardware
  fingerprint or authentication secret.
- Desktop password login registers or refreshes the installation and receives a token bound to that
  installation. Regular web login behavior remains unchanged. A successful password login on a
  revoked installation is the reauthentication step.
- Authenticated API requests from desktop tokens check the registry and update last-seen and verified
  tenant association. Revocation deletes that user's installation token; the revoked token can no
  longer access protected APIs.
- Device telemetry accepts only `sync_attempt_completed` and `update_failed` events with the fixed
  `update_error` failure code. Extra fields are rejected. Raw diagnostics, IP addresses, hardware
  fingerprints and business payloads are not included in the telemetry request or device record.
- Added `devices.view` and `devices.manage`, a platform-only `device-manager` role, tenant-filtered
  device analytics, audited revocation, navigation and the `/platform/devices` management page.
- Added focused backend, Electron identity and frontend route tests.

## Validation and exit gates

The following checks could not run in this environment:

- `php artisan test --filter=DesktopDeviceTest` — PHP is not installed or available on `PATH`.
- `npm run desktop:test`, the frontend route test, lint and build — Node.js/npm are not installed or
  available on `PATH`.
- VS Code test discovery reported zero registered test controllers.
- The local preview at `http://127.0.0.1:4174/platform/devices` was unavailable. No authenticated
  browser workflow or production environment was accessed.

The generated TanStack route tree was synchronized with the new route because the route generator
could not run. Regenerate it with the repository's configured tooling when Node.js is available.

Before accepting Phase 14:

1. Run the new backend feature tests and apply the migration in an isolated test database.
2. Run the Electron identity tests, focused frontend route tests, lint and production build.
3. In an isolated local or staging browser, verify the platform-only device list, tenant filtering,
   audited revocation, rejection of the old token, and password-based reauthentication.
4. Verify an Electron sync and updater failure produce only the allowlisted telemetry.

**Exit-gate result:** blocked pending those checks. Phase 14 remains in progress; do not begin Phase
15 or claim production readiness from this implementation alone. No production migration or
deployment was performed.
