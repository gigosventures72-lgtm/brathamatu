# BrathaMatu Security Audit

Baseline: OWASP ASVS 5.0.0. Method: full-repo inspection + scripted attack suite (`tests/Feature/SecurityPenetrationTest.php`) + dependency audits + live production header/config verification.

## Findings summary

| ID | Severity | Title | Status |
|---|---|---|---|
| SEC-001 | Critical | Tenant could self-modify `status` via `UpdateTenantRequest` (unsuspend suspended tenant) | Fixed (commit `49291a1`) |
| SEC-002 | High | 34 dependency advisories (Laravel framework, Symfony, Guzzle) incl. 2 high | Fixed (commit `92f0b3a`, Laravel 13.42→13.46) |
| SEC-003 | High | POS sale accepted client-supplied `tax_amount`/`discount_amount`/`unit_price` without recompute | Fixed — server recompute + permission-gated override |
| SEC-004 | Medium | Login open redirect via `?redirect=//evil.com` and `/\evil.com` | Fixed (commit `92f0b3a`) |
| SEC-005 | Medium | Weak registration password policy vs reset policy | Fixed (commit `92f0b3a`) |
| SEC-006 | Medium | Password reset did not revoke remember token / clear `must_change_password` | Fixed |
| SEC-007 | Medium | CSV formula injection in report/lead/import error exports | Fixed — `App\Support\Csv` sanitizer |
| SEC-008 | Medium | TanStack Query cache not cleared on logout/tenant switch (stale cross-tenant data risk) | Fixed — cache cleared on auth/tenant transitions |
| SEC-009 | Low | MFA absent for privileged roles | Fixed — TOTP opt-in enrolment |
| SEC-010 | Low | No Sanctum token TTL | Fixed — 30-day expiry + backfill |
| SEC-011 | Info | Token in localStorage (web SPA) | Fixed — httpOnly cookie session auth |
| SEC-012 | Info | Shared cPanel hosting limits (no WAF) | Partially fixed — .htaccess hardening; WAF remains infra limit |

## Evidence highlights

- **Pentest suite (12 scenarios):** unauthenticated 401s across 8 endpoint classes; forged/malformed bearer tokens rejected; cashier→admin 403s; cross-tenant IDOR 404/403; SQLi payloads inert; registration mass-assignment ignored; invitation/reset token forgery rejected; login brute-force 429; `X-Tenant-Slug` spoof ignored. **1 real vulnerability found and fixed (SEC-001).**
- **POS integrity:** regression tests prove client `tax_amount`/`discount_amount` line-item fields rejected and custom `unit_price` requires elevated permission; 49/49 PosTest pass.
- **Headers (live):** `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, Permissions-Policy, COOP, HSTS on HTTPS; API CSP `default-src 'none'`.
- **Exposure checks:** `.env`, `composer.json`, `.git`, `storage/` all 404 publicly; `APP_DEBUG=false`.
- **Dependencies:** `composer audit` → "No security vulnerability advisories found" after update; `npm audit` → 0 vulnerabilities.
- **Electron:** `contextIsolation:true`, `nodeIntegration:false`, `sandbox:true`, `webSecurity:true`; token via `safeStorage` encrypted file (0600); typed IPC via contextBridge.
- **PWA:** service worker bypasses `/api/*`, `no-store` navigations, offline fallback only.
- **MFA:** TOTP enrol/confirm/disable + login challenge verified by `MfaAndSessionAuthTest` (7 tests).
- **Session auth:** stateful login issues session cookie not token; logout invalidates; CSRF 419 verified live.
- **Daraja callback:** IP allowlist (opt-in env) + final-state replay guard.

## Areas verified clean (no change needed)

- Parameterized SQL everywhere; no injection sinks.
- Sanctum auth on all protected routes; generic auth errors.
- Hashed invitation/reset tokens (`Str::random(48)`→SHA-256; reset single-use+expiry).
- Upload MIME/ext/size validation; private storage for documents.
- `withoutGlobalScope('tenant')` call sites all re-constrain by verified IDs.
- CORS single-origin, credentials off.
- Security headers middleware active on all responses.

## Tests executed

- `tests/Feature/SecurityPenetrationTest.php` — 12/12 pass.
- `tests/Feature/PosTest.php` — 49/49 pass.
- `tests/Feature/ReportingSupportTest.php` + `LeadPipelineApiTest.php` — 25/25 pass (CSV export coverage).
- Auth/Tenancy/ModuleAccess/BusinessProfile/OrgStructure suites — 50/50 pass.
- `vendor/bin/pint --dirty` — clean.
- Frontend `tsc` + `npm run build` — clean (deployed bundle `index-C1Z2kM7F.js`).

## Tests NOT performed (and why)

- Live payment transactions — prohibited; callback verification reviewed statically + unit-level.
- External penetration testing of production — prohibited by programme rules; attack suite ran against app logic in test env.
- Load/DoS testing — out of scope; rate limits verified by code + 429 test.
- MFA flows — not yet implemented (SEC-009).
