# Phase 12 — Electron desktop shell status

**Status: In progress.** The secure desktop shell and packaging workflow are implemented, but Phase
12 is not accepted: no platform installer was produced or installed locally. The owner supplied
`https://communitygroup.co.ke/app` as the production target, and the desktop validation workflow
now uses it. The workflow has not yet been run. The owner reports that signing/notarization secrets
are configured in CI; they have not been verified by a release build. The trusted update feed
remains unconfigured.

## Implemented

- Electron wraps the existing hosted BrathaMatu frontend; it does not create a local business
  database. `BRATHAMATU_DESKTOP_URL` is mandatory when packaging and must be HTTPS. Local
  development may use `http://127.0.0.1:4174`.
- The renderer has context isolation, sandboxing, `nodeIntegration: false`, `webSecurity: true`,
  disabled webviews, and no privileged filesystem or shell API. Main-frame navigation is restricted
  to the configured app origin; external windows may open HTTPS destinations in the system browser.
- Auth tokens use Electron `safeStorage` and an atomic encrypted file in the OS user-data directory
  (Windows DPAPI, macOS Keychain, or a supported Linux keyring). Linux `basic_text` fallback is
  rejected. Browser sessions retain their existing browser storage behavior. Login and registration
  preflight secure-storage availability before submitting credentials.
- Existing HTML file inputs remain the only import path. App-origin downloads use the native Save
  dialog; the application menu provides printing. Native notifications are enabled for new
  unread-notification counts, and a tray menu provides show, update, and quit actions where the OS
  supports it.
- The hosted PWA service worker remains enabled for offline assets and queued counts; its install
  banner is hidden in the Electron shell.
- Updates are optional and require a configured HTTPS feed. Users must explicitly confirm an update
  download; automatic download and restart are disabled. Installation is blocked until offline
  queue state is known and clear; IndexedDB and the Electron user-data directory are retained
  across updates. Windows updates require the expected certificate publisher name; Linux
  auto-updates are blocked until signed update-metadata verification is configured.
- `desktop-build.yml` packages Windows, macOS, and Linux validation artifacts. They embed
  `https://communitygroup.co.ke/app`, are unsigned, and are not distributable releases. Configured
  release builds require signing credentials; macOS releases additionally require notarization
  credentials.

## Verification

| Check | Result |
|---|---|
| `bun install --frozen-lockfile` | Passed |
| Electron URL/navigation/input/update-gate tests | Passed, 4/4 |
| Focused ESLint on changed files, with the repository's existing Prettier rule disabled | Passed |
| `bun run build` | Passed |
| `bun audit --production` | Passed; no vulnerabilities found in 295 packages |
| Desktop URL configuration | Passed; the supplied HTTPS app URL is accepted by the packaging config |
| `bunx tsc --noEmit` | Still reports six pre-existing errors in `ConfigurationCenterPage.tsx`, `PosTerminalPage.tsx`, `LocationsPage.tsx`, and `TenantMpesaSettingsPanel.tsx`; none are in the changed files |
| Production browser check at `https://communitygroup.co.ke/app` | Redirected to `/login`; sign-in, registration, and workforce-application entry points rendered. No credentials were submitted. |
| Browser check at `http://127.0.0.1:4174/login` | The existing browser session redirected to `/app`; the app shell and PWA install banner rendered. API calls returned 502 because the local backend was unavailable. No login or registration was submitted. |
| Windows desktop package | Blocked: `electron-builder` timed out after 600 seconds fetching an Electron packaging artifact. The Electron development launcher also stalled downloading the runtime; its window was closed. No installer was produced. |

The local API backend was not running during the browser check; requests made by a pre-existing
authenticated browser tab returned 502 from the Vite API proxy. No account or tenant changes were
made.

## Remaining exit gates

1. Run the desktop workflow and verify the configured URL resolves to the intended production app.
2. Verify the reported Windows/macOS signing secrets in CI; configure the expected Windows
   publisher name and Apple notarization inputs if they are missing. Do not send private
   certificates or passwords in chat.
3. Select and configure an HTTPS update-feed provider, then verify signed release metadata;
   implement signed metadata verification before enabling Linux auto-updates. The provider remains
   undecided.
4. Produce, install, and update signed builds on each supported operating system; verify offline
   counts and authentication survive those updates.
5. Complete a native Electron security review and browser/desktop interaction check after the
   runtime artifact download is available.

Until these gates pass, Phase 12 remains in progress and no desktop artifact should be offered as a
production download.
