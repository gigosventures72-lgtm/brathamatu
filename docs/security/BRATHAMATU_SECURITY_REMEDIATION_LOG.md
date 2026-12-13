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

- **SEC-009 MFA:** evaluate `laravel/fortify`-compatible or existing package TOTP for platform admins, tenant owners/admins, finance roles. Must not lock out existing users — phased enrolment.
- **SEC-010 Token TTL:** add expiry to Sanctum personal access tokens with refresh path for desktop installs.
- **SEC-011 localStorage token:** accepted risk; revisit if XSS sink appears or migrate to Sanctum SPA mode (requires CSRF plan).
- **SEC-012 Hosting:** document cPanel limits; recommend WAF/reverse-proxy if budget allows.

## Deployment requirements

- Backend changes: scp to production path, `php -l`, rebuild caches (`config:cache`, `route:cache`, `view:cache`).
- Frontend changes: `npm run build`, update `index.html`/`_shell.html` in `~/public_html` and `~/public_html/staff`.
- No DB migrations required for any fix above.
