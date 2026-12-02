# Phase 13 — Download centre and release management status

**Status: In progress.** The metadata API, platform release manager and public download route are
implemented. The phase is not accepted: no approved artifact host or signed release is configured,
signature review is a human attestation rather than cryptographic verification, and release-feed,
success/rollout telemetry and authenticated end-to-end verification remain open. Phase 14 adds a
generic device-level updater-failure aggregate, but it does not provide release health monitoring.

## Implemented

- Release metadata supports stable, beta and internal channels, version/minimum-version policy,
  release notes, mandatory updates, rollout percentage, artifact metadata and lifecycle states.
- Platform-only APIs support drafting/updating releases, registering artifacts, reviewing signature
  details, publishing, pausing, resuming and withdrawing, with permission checks and audit events.
- The public API returns only the latest stable published release and approved artifacts; artifact
  URLs must use HTTPS and an explicitly configured `BRATHAMATU_RELEASE_ALLOWED_HOSTS` host.
- `/download` displays the public release information, platform-recommended artifact, checksums,
  signature identity and PWA guidance. `/platform/releases` is authenticated and permission-gated.
- No artifact bytes are uploaded. An artifact is registered by URL and integrity/signature metadata.
  Signature review records a human attestation; it does not verify a platform signature.
- The allowlist defaults to empty. `https://communitygroup.co.ke/app` is the application origin and
  is not assumed to be a release host or update feed.
- Phase 14 adds an allowlisted generic updater-failure event to device management; runtime delivery
  is unverified and does not include update success, feed delivery or staged-rollout outcomes.

## Verification

| Check | Result |
|---|---|
| `DesktopReleaseTest` | Passed 4 tests / 25 assertions |
| PHP syntax checks for changed backend files | Passed |
| Frontend production build | Passed; 2,942 modules transformed and all three build stages completed |
| Focused ESLint on changed Phase 13 frontend files | Passed |
| Typed route tree | Regenerated from `src/app/routes.ts`; includes `/download` and `/platform/releases` |
| Direct route matching | Passed for both Phase 13 routes; both are direct children of the root |
| `bunx tsc --noEmit` | Phase 13 route errors are resolved. Six unrelated existing errors remain in `ConfigurationCenterPage.tsx`, `PosTerminalPage.tsx`, `LocationsPage.tsx` and `TenantMpesaSettingsPanel.tsx`. |
| Focused Vitest routing test | Blocked before tests ran: worker startup timed out with both fork and thread pools |
| Local browser smoke | The VS Code embedded browser loaded `/download`; the page title and site navigation/footer were visible. The route returned HTTP 200. |
| Release API/browser workflow | Not verified: the local Laravel API was unavailable, so release data and the authenticated manager workflow could not be exercised. No credentials were submitted. |
| Device-level updater failure telemetry | Implemented with Phase 14; runtime delivery remains unverified. It does not satisfy release success or rollout telemetry. |

## Remaining exit gates

1. Select and configure controlled HTTPS artifact storage and populate
   `BRATHAMATU_RELEASE_ALLOWED_HOSTS`; do not treat the application origin as the artifact host.
2. Provide signed release artifacts and add automated platform-signature verification before
   approving or distributing them. Keep human review notes as audit evidence, not as verification.
3. Configure the trusted update feed and signed update metadata. Integrate update success and
   staged-rollout health monitoring; the generic device-level failure aggregate is not release
   telemetry, and the percentage field alone is not telemetry.
4. Verify the manager, permissions, publication gates and public download data in an authenticated,
   isolated browser environment with the backend and migrations available.
5. Verify pause/withdraw/rollback behavior and the Electron update safety gate against a real staged
   release. Phase 12's installer/signing/feed gates remain open.
6. Run and review the release deployment workflow before any production publication.

Until these gates pass, do not publish artifacts or mark Phase 13 complete. No production deployment,
release publication or tenant data changes were performed for this phase.
