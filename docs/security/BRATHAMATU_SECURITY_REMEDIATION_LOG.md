# BrathaMatu Security Remediation Log

Ordered P0→P3. Each entry: root cause → fix → regression coverage.

## P0 — Critical

### SEC-001 — Tenant self-service status manipulation
- **Root cause:** `UpdateTenantRequest` accepted `status` (`pending|active|suspended`) for any actor with `tenant.update` — every tenant owner could reactivate a platform-suspended tenant.
- **Fix:** `TenantController@update` strips `status` from validated data unless `$user->isPlatformAdmin()`. Platform admin tenant-detail flow unchanged (policy already branches on platform admin).
- **Regression:** `SecurityPenetrationTest` — owner PATCH `status:active` on suspended tenant now ignored; platform admin path still works.
- **Commit:** `49291a1` — deployed.

## P1 — High

### SEC-002 — Dependency advisories (2 high, 32 medium)
- **Root cause:** stale `composer.lock` — Laravel 13.42.0 with known advisories (numeric-validation DoS GHSA-c25c-x5r7-2v5m, http-kernel CVE-2026-133743, Symfony forwarded-header injection, Guzzle proxy/redirect issues).
- **Fix:** `composer update` on production (local PHP 8.1 incompatible); Laravel → 13.46.0; lockfile synced to repo; caches rebuilt.
- **Verification:** `composer audit` → no advisories.
- **Commit:** `92f0b3a` — deployed.

### SEC-003 — POS client-trusted pricing
- **Root cause:** `PosService::createSale` and `recordExternalSale` trusted client `tax_amount`, `discount_amount`, and (external sales) `unit_price`; totals could be manipulated downward.
- **Fix:** line-item `tax_amount`/`discount_amount` rejected — server recomputes tax; custom `unit_price` requires elevated permission (`pos.manage`-level) and sets `price_overridden` flag for audit.
- **Regression:** PosTest cases asserting rejection of forged amounts and permission-gated override; 49/49 pass.
- **Status:** implemented, tests green — pending commit/deploy review.

## P2 — Medium

### SEC-004 — Login open redirect
- **Root cause:** `redirect` param check `startsWith("/")` allowed `//evil.com` and `/\evil.com`.
- **Fix:** reject protocol-relative and backslash-prefixed paths. Commit `92f0b3a`.

### SEC-005 — Password policy mismatch
- **Fix:** `RegisterRequest` aligned to `Password::min(8)->letters()->numbers()->mixedCase()->symbols()`. Commit `92f0b3a`.

### SEC-006 — Password reset session hygiene
- **Fix:** `PasswordController` reset now revokes remember token and clears `must_change_password`.

### SEC-007 — CSV formula injection
- **Root cause:** exports wrote user-controlled strings beginning with `= + - @` unescaped — formula executes when opened in Excel/Sheets.
- **Fix:** new `App\Support\Csv::cell()/row()` sanitizer applied to `ReportService::toCsv`, `LeadService::export`, `CatalogueImportProcessor::errorReport`, `DataImportProcessor::errorReport`.
- **Regression:** ReportingSupportTest + LeadPipelineApiTest 25/25 pass.

### SEC-008 — TanStack Query cache isolation
- **Fix:** query cache cleared on logout and tenant switch so one tenant's/user's cached data cannot surface after transition.
- **Status:** implemented — pending commit/deploy review.

## P3 — Low / planned

### SEC-009 — MFA (TOTP)
- **Fix:** self-contained RFC 6238 TOTP (`App\Support\Totp`, SHA-1/30s/6-digit, no new dependency). Enrolment/confirm/disable endpoints (`/auth/mfa/*`), login challenge flow (`/auth/mfa/challenge`, 5-min cached challenge, throttled `throttle:login`), 8 single-use bcrypt-hashed recovery codes shown once. Secret stored encrypted (`Crypt`). Management UI on profile page; login page second-factor step. Opt-in for all users (phased enrolment — no lockout).
- **Regression:** `MfaAndSessionAuthTest` — enrol/confirm/challenge/recovery-single-use/disable, 7 tests.

### SEC-010 — Token TTL
- **Fix:** `SANCTUM_TOKEN_EXPIRATION=43200` (30 days) — Sanctum enforces `created_at + expiration` at authentication. Migration backfills `expires_at` on pre-existing tokens with a 30-day grace window (avoids mass desktop logout). Session lifetime raised to 1440 min for the cookie-auth SPA.
- **Regression:** `test_tokens_expire_after_sanctum_configured_ttl`.

### SEC-011 — localStorage token → httpOnly cookie
- **Fix:** Sanctum SPA mode. `statefulApi()` enabled; first-party requests (Referer/Origin in `SANCTUM_STATEFUL_DOMAINS=communitygroup.co.ke,*.communitygroup.co.ke`) authenticate via the `web` session guard — no bearer token minted for browsers. `LoginIssuer` establishes session + regenerates ID; register/Google exchange same. Logout invalidates session for cookie auth, deletes token for bearer. Frontend: `credentials:'include'`, XSRF-TOKEN cookie → `X-XSRF-TOKEN` header (primed via `/sanctum/csrf-cookie`), non-sensitive session hint replaces token storage; desktop/Electron keeps bearer + safeStorage unchanged. CSRF verified live: stateful POST without token → 419.
- **Regression:** `test_stateful_login_uses_session_not_token` (cookie auth, logout invalidation).

### SEC-012 — cPanel hardening
- **Fix:** `public/.htaccess` — `Options -Indexes`, FilesMatch deny for dotfiles (except `.well-known` for AutoSSL), `*.env/*.log/*.sql/*.bak/*.pem/*.key/*.sqlite/*.db` etc. Verified `.env` probes 404.
- **Residual:** no WAF/network-layer controls on shared hosting — documented infrastructure limit.

## P1 — High (second pass)

### SEC-013 — Forged Daraja callback settles POS tender (second pass)
- **Root cause:** `PosMpesaService::handleDarajaCallback` trusted the unsigned `stkCallback` body. Daraja callbacks carry no signature; a `CheckoutRequestID` leak allowed a forged `ResultCode:0` callback to flip a `pending` tender to `confirmed`.
- **Fix:** new `MpesaDarajaProvider::queryStkPush()` calls `stkpushquery/v1/query`; `PosMpesaService::verifyWithDaraja()` settles only on `ResultCode '0'` (confirm) or `'1032'` (fail). Inconclusive codes (e.g. `'1037'` timeout) and transport errors leave the tender `pending` — fail closed, reconcilable later. Replay/final-state and amount-mismatch guards unchanged.
- **Regression:** `PosMpesaTest` — confirm path, cancel path, forged-success-stays-pending, query-failure-stays-pending. 7/7 pass; `FinanceTest` 6/6 pass.
- **Status:** implemented + tested — **uncommitted, undeployed** (programme rules).

### SEC-014 — Sandbox callback secret fail-open in production (second pass)
- **Root cause:** `PaymentCallbackController::handle` accepted HMAC signatures keyed by `payments.callbacks.sandbox_secret`, which defaults to the publicly-known `local-sandbox-secret`.
- **Fix:** when `app()->environment('production')` and the secret is empty or a shipped default, `$valid` is forced `false` and a warning is logged.
- **Regression:** existing `FinanceTest` callback tests still pass (testing env unaffected); production path covered by code review — recommend one manual signed-callback probe post-deploy.
- **Status:** implemented + tested — **uncommitted, undeployed**.

## P2 — Medium (second pass)

### SEC-015 — Unbounded chunked-upload index
- **Root cause:** `CatalogueImportController::storeChunk` wrote `part-{index}` with no upper bound and no per-chunk tenant check — a `catalogue.import` user could fill disk with arbitrary part files.
- **Fix:** `storeChunk` now loads `state.json`, verifies `tenant_id`, and rejects `index >= ceil(size/chunk_size)` with 422.
- **Regression:** covered by existing import flow tests; boundary logic reviewed.
- **Status:** implemented — **uncommitted, undeployed**.

### SEC-018 — Trusted proxies not configured — **fixed**
- **Root cause:** no `trustProxies`/`TrustProxies` configuration; behind a reverse proxy `$request->ip()` returns the proxy address, weakening `throttle:*` IP keying and the opt-in `MPESA_DARAJA_CALLBACK_IPS` allowlist.
- **Fix:** `bootstrap/app.php` now calls `$middleware->trustProxies(at: ...)` only when `TRUSTED_PROXIES` (comma-separated IPs/CIDRs) is set; empty/unset trusts **no** proxy, so `X-Forwarded-*` cannot be spoofed by clients. Documented in `.env.example`.
- **Production verification:** `communitygroup.co.ke` responds directly from Apache (no `CF-*`/`Via`/proxy headers) → `TRUSTED_PROXIES` correctly remains unset. If a CDN/reverse proxy is added later, set it to that proxy's IPs/CIDRs only.
- **Status:** implemented — deployed with backend release; no env change required today.

## P3 — Low (second pass)

### SEC-016 — M-Pesa SecurityCredential plaintext fallback
- **Root cause:** `encryptCredential()` returned `base64_encode($password)` when `MPESA_CERTIFICATE_PATH` was unset — an effectively plaintext initiator credential sent to Daraja reversal/transaction-status endpoints.
- **Fix:** throws `RuntimeException` unless `app()->environment(['local','testing'])`. (Both call sites currently unused — hardening ahead of use.)
- **Status:** implemented — **uncommitted, undeployed**.

### SEC-017 — GitHub PATs in working tree — **files removed; revocation pending**
- **Evidence:** `backend/ACESSES TOKEN` and `backend/labooo` each contained a `ghp_…` token (untracked, never committed).
- **Done:** both files deleted from the working tree; `.gitignore` already covers `ACESSES TOKEN`, `labooo`, `*TOKEN*` patterns.
- **Still required (user action):** revoke both tokens at GitHub → Settings → Developer settings → PATs — deletion alone does not invalidate a leaked credential. Verify `git log -S'ghp_'` shows no committed copy.
- **Status:** local exposure eliminated; **token revocation remains the user's responsibility**.

### SEC-019 — Residual bearer token in localStorage — **fixed**
- **Evidence:** `frontend/src/lib/api/client.ts` wrote `brathamatu.auth.token` to `localStorage` for bearer-capable clients — XSS-exfiltratable.
- **Fix:** web bearer tokens now live in module memory only (`memoryToken`) for the page lifetime; `setStoredToken` never writes `TOKEN_KEY` on web and scrubs any legacy copy. Electron/desktop keeps the `safeStorage` bridge unchanged. `getStoredToken` performs a one-time migration: adopts a legacy localStorage token into memory and deletes the persistent copy. `hasAuthSession()` semantics unchanged (session hint only on web) — zero auth-flow regression.
- **Tests:** `src/test/setup.ts` clears the in-memory token before every test; `LoginPage.test.tsx` assertions updated to assert the token is **not** persisted. Vitest: no new failures (4 pre-existing failures unrelated to this change — see test matrix note).
- **Status:** implemented — deployed with frontend release.

## Dependency refresh (second pass) — **remediated**

- `composer audit`: **clean** — `predis/predis` upgraded v3.8.0 → v3.8.1 (RESP3 set-parsing CPU DoS, PKSA-2579-w4mt-p2q2).
- `npm audit`: **22 → 12 advisories.** `npm audit fix` resolved the entire runtime/dev-tooling surface (incl. critical `cross-spawn`, high `ws`). The remaining 12 (11 moderate, 1 high `tar`) are **exclusively inside the `electron-builder@26.18.x` packaging toolchain** — a devDependency that only runs on maintainer machines when building the desktop installer; none of it ships in the web bundle or production runtime. npm's only offered fix is a semver-major downgrade to `electron-builder@25.1.0`, which risks breaking the desktop build config — **accepted as dev-only risk**, to be revisited when upstream `app-builder-lib`/`@electron/asar` ship patched releases. `composer.lock`/`package-lock.json` updated.

## Deployment requirements

- Backend changes: scp to production path, `php -l`, rebuild caches (`config:cache`, `route:cache`, `view:cache`).
- Frontend changes: `npm run build`, update `index.html`/`_shell.html` in `~/public_html` and `~/public_html/staff`.
- No DB migrations required for any fix above.
