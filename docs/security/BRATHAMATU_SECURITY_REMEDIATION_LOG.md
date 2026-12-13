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

## Deployment requirements

- Backend changes: scp to production path, `php -l`, rebuild caches (`config:cache`, `route:cache`, `view:cache`).
- Frontend changes: `npm run build`, update `index.html`/`_shell.html` in `~/public_html` and `~/public_html/staff`.
- No DB migrations required for any fix above.
