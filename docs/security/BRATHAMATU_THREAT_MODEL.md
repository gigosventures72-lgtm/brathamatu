# BrathaMatu Threat Model

Baseline: OWASP ASVS 5.0.0. Scope: Laravel API + React/TanStack SPA + PWA + Electron shell + cPanel hosting.

## 1. Assets

- Tenant business data (products, stock, sales, financial journals, customers, suppliers).
- Authentication credentials and bearer tokens.
- Payment instructions and M-Pesa/card settlement records.
- Platform admin capabilities (tenant lifecycle, billing, marketing integrations).
- Uploaded files (product images, import CSV/XLSX, stocktake evidence, documents).
- Audit logs and security event records.
- Integration secrets (Daraja, OAuth, SMTP, payment sandbox secrets).

## 2. Trust boundaries

1. Internet → cPanel Apache → Laravel `public/` (only web root).
2. Browser/Electron renderer → `/api/v1/*` (Sanctum bearer).
3. Tenant context → `TenantContext` (server-resolved membership).
4. Tenant data → platform admin (explicit `platform:` gates).
5. App → payment providers / OAuth / SMTP (outbound HTTPS + signed callbacks).

## 3. Attacker profiles & scenarios

| # | Scenario | Primary controls | ASVS ref |
|---|---|---|---|
| 1 | Unauthenticated data access | Sanctum `auth:sanctum` on all protected routes; 401 verified across 8 endpoint classes | V2/V4 |
| 2 | Cross-tenant IDOR (URL/API manipulation) | `BelongsToTenant` global scope; membership-checked `X-Tenant-Id`; 404/403 non-disclosing | V8/V4.1 |
| 3 | Cashier → admin/financial surfaces | `permission:`/`module:`/`entitlement:` middleware + policies; pentest-verified 403s | V8 |
| 4 | Stock-taker → other jobs | Job ownership checks + tenant scope on `StocktakeJobController` | V8 |
| 5 | Tenant admin self-elevation / self-unsuspend | `TenantController@update` strips `status` for non-platform actors; member PATCH permission-gated | V8/V2.2 |
| 6 | Stolen session/token | Token revocation, device binding, password-change invalidation, logout-all; Electron safeStorage | V3/V7 |
| 7 | Registration abuse / mass assignment | Form Request validation; privileged fields ignored (pentest-verified) | V2 |
| 8 | Manipulated API payloads (prices, totals, tax, discounts) | Server-side recompute; client `tax_amount`/`discount_amount`/`unit_price` rejected unless permission override | V8/V11 |
| 9 | Malicious file upload | MIME+ext+size allowlists, randomised names, private disk, no execution from storage | V12 |
| 10 | Vulnerable dependency | `composer audit`/`npm audit` clean after Laravel 13.46 update | V14 |
| 11 | POS manipulation (discounts, duplicate payments, refund abuse) | Shift-scoped discount rule server-side, idempotent payment refs, refund authz | V11 |
| 12 | Predictable IDs | UUID route binding + tenant scope; non-sequential identifiers | V8 |
| 13 | Password-reset / login abuse | Hashed single-use tokens, `throttle:login` 10/min, generic errors | V2 |
| 14 | Integration abuse (callback forgery, SSRF) | HMAC `hash_equals` on sandbox callbacks (fail-closed in production, SEC-014); Daraja callbacks verified server-side via `stkpushquery` before settlement (SEC-013); outbound URLs server-configured | V10/V13 |
| 15 | Compromised account → privileged actions | RBAC granularity, audit logging, permission change audit, platform gates | V8/V16 |

## 4. Existing defensive controls (verified)

- Parameterized queries throughout; no string-concatenated SQL found.
- Security headers + HSTS + strict CSP on API; CORS single-origin, credentials off.
- `APP_DEBUG=false`, `APP_ENV=production`, secure+httponly cookies.
- Rate limiting on auth; login lockout behaviour.
- Upload validation on all import/image endpoints.
- Audit logging on privileged mutations.
- Service worker excludes `/api/*`; Electron fully sandboxed with encrypted token storage.

## 5. Known residual risks

- **localStorage token (web SPA):** mitigated — SEC-019 fix keeps web bearer tokens in JS memory only (never persisted); legacy localStorage copies are migrated to memory and scrubbed on first read. Residual: an XSS payload could still read the in-memory token during the page session, but cannot persist it across reloads. No current XSS sink; CSP tight on API.
- **Shared cPanel hosting:** no WAF, network segmentation, or kernel hardening; infrastructure is the soft underbelly.
- **No token TTL configured:** long-lived desktop tokens persist until revoked; recommend expiry policy.
- **GitHub PATs (SEC-017):** files deleted from working tree; **tokens must still be revoked** at github.com/settings/tokens — treat as compromised until then.
- **Trusted proxies (SEC-018):** fixed — `trustProxies` is env-gated by `TRUSTED_PROXIES`; empty trusts no proxy (spoof-proof default). Prod verified direct Apache → unset is correct today.
- **electron-builder dev deps:** 12 remaining npm advisories confined to the desktop packaging toolchain (build machines only, never shipped) — accepted risk pending upstream patches.
- **Daraja callback authenticity:** mitigated — tender settlement now requires Daraja `stkpushquery` confirmation, not just the unsigned callback body. Remaining gap: stocktake `payments` Daraja callbacks are not wired to `PaymentService` at all (functional gap, not a forgery path).

## 6. Out of scope / not tested

- Live payment transactions (never run against production providers).
- Destructive production tests; all testing used isolated test tenants/synthetic data.
- Third-party provider compromise (Safaricom, Google, Meta) — covered by contract/config review only.
