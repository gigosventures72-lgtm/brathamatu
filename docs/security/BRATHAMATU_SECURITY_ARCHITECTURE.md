# BrathaMatu Security Architecture

Last updated: security programme 2026 (enterprise audit).

## 1. System overview

BrathaMatu is a multi-tenant SaaS POS + stocktake platform.

- **Backend:** Laravel 13, PHP 8.4, MySQL, Sanctum token auth, deployed to cPanel (`communitygroup.co.ke`).
- **Frontend:** React + TanStack Router/Query + TypeScript, Vite build, PWA service worker, Electron desktop shell.
- **Tenancy:** path/tenant-scoped API under `/api/v1`, `X-Tenant-Id` header honoured only for verified members.

## 2. Trust boundaries

| Boundary | Description |
|---|---|
| Browser ↔ API | All protected data crosses `api/*`; CSP `default-src 'none'` on API responses. |
| Tenant ↔ Tenant | Global `BelongsToTenant` Eloquent scope + `TenantContext` resolved server-side from authenticated membership. |
| User ↔ Privilege | `permission:`/`module:`/`entitlement:`/`platform:`/`workforce:` middleware aliases resolve per-tenant permissions via `User::hasPermission`. |
| Tenant ↔ Platform | Platform admin surfaces gated by `platform:` middleware and `isPlatformAdmin()`. |
| Renderer ↔ Electron main | `contextIsolation`, `nodeIntegration:false`, `sandbox:true`, `webSecurity:true`; token stored via `safeStorage` encrypted at rest (mode 0600). |
| Provider ↔ Callback | Payment callbacks verified by HMAC-SHA256 (`hash_equals`) or matched to an existing pending instruction (Daraja `CheckoutRequestID`). |

## 3. Authentication & sessions

- Dual mode: Sanctum personal access tokens (bearer) for desktop/Electron/non-stateful clients **and** Sanctum SPA stateful cookie sessions for first-party web requests (`statefulApi()` + `SANCTUM_STATEFUL_DOMAINS`); web login issues a session cookie, bearer only when stateful matching fails.
- Login throttled: `throttle:login` — 10/min keyed on email+IP.
- Registration password policy: `Password::min(8)->letters()->numbers()->mixedCase()->symbols()` (aligned with reset policy).
- Password reset tokens: hashed, time-limited, single-use; on use the remember token is revoked and `must_change_password` cleared.
- Invitation tokens: `Str::random(48)`, stored as SHA-256 hashes.
- Generic credential errors (no user enumeration).
- Desktop device binding with server-side revocation list.

## 4. Tenant isolation model

- Every tenant-owned model uses the `BelongsToTenant` global scope keyed off `TenantContext`.
- `X-Tenant-Id` is accepted only when the authenticated user has an active membership in that tenant; `X-Tenant-Slug` spoofing is ignored.
- Archived memberships do not resolve tenant context.
- `withoutGlobalScope('tenant')` call sites are enumerated and each re-constrains by a verified identifier (job id, payment id, etc.).
- Cross-tenant IDs return 404/403 (non-disclosing where appropriate).

## 5. Authorisation model

- RBAC: Platform Super Admin → platform operators → tenant owner → tenant admin → manager/cashier/stock-taker/accountant.
- Enforcement at route middleware **and** controller/policy level; TanStack route guards are UX only.
- Privileged mutations (tenant status, member roles) strip fields the actor cannot legitimately set — e.g. `TenantController@update` drops `status` unless `isPlatformAdmin()`.

## 6. Data & input security

- All raw SQL uses parameter bindings (`whereRaw('LOWER(email) = ?', ...)`).
- `$request->all()` never persisted directly; services re-validate.
- POS totals recomputed server-side; client-supplied `tax_amount`/`discount_amount`/`unit_price` rejected unless a permission-checked override path is used.
- Uploads: MIME + extension + size allowlists; randomised storage names; private disk for documents.
- CSV exports pass through `App\Support\Csv` formula-injection sanitizer.

## 7. Transport & headers

- HTTPS enforced in production; HSTS emitted when request is secure.
- SecurityHeaders middleware: `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, Permissions-Policy, COOP, API CSP.
- CORS: `api/*` only, credentials disabled, single allowed origin.
- `APP_DEBUG=false`, `APP_ENV=production`, secure+httponly session cookies.

## 8. Frontend security

- TanStack Query keys include tenant context; on logout/tenant switch the client clears the query cache (see remediation log — cache-isolation fix).
- Web bearer tokens are never persisted — held in JS memory for the page lifetime only (SEC-019 fixed); Electron uses the `safeStorage` bridge. Legacy `localStorage` token copies are adopted into memory and scrubbed on first read.
- No `dangerouslySetInnerHTML` on user content; sole sink is static chart theme CSS.
- Login `redirect` param validated against protocol-relative/backslash open redirects.

## 9. Integrations & webhooks

- M-Pesa Daraja STK callback: matched to `pos_sale_payments.provider_reference` (CheckoutRequestID), replay-guarded, amount-checked, then **verified against Daraja `stkpushquery` before settlement** — unsigned callbacks alone cannot confirm a tender (SEC-013).
- Sandbox card/mpesa callbacks: HMAC-SHA256 over raw body, `hash_equals` compare; in production a missing/shipped-default secret forces rejection (SEC-014).
- OAuth callbacks (Google auth, marketing integrations): single-use state tokens, user-bound.
- Integration webhooks inbound: per-connection verification via `IntegrationWebhookController`.

## 10. PWA & Electron

- Service worker (`public/sw.js`): never intercepts `/api/*`; navigations fetched `no-store` with offline fallback; only shell assets cached.
- Electron: sandboxed renderer, context isolation, safeStorage-encrypted token, typed preload IPC, `shell.openExternal` only for validated external URLs, update flow via `desktop:update:*` handlers.

## 11. Audit & monitoring

- `AuditLogger` on privileged operations (permission/membership/tenant changes, POS overrides, payment events).
- Audit records identify acting user; logs exclude passwords/tokens/full payment credentials.

## 12. Deployment surface

- Document root exposes only `public/`; `.env`, `composer.json`, `storage/`, `.git` verified 404 publicly.
- Dependencies audited: `composer audit` clean (`predis/predis` 3.8.1); `npm audit` 12 remaining advisories — all confined to the `electron-builder` dev-only packaging tree (accepted risk, nothing ships to production).
