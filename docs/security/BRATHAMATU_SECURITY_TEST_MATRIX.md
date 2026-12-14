# BrathaMatu Security Test Matrix

Legend: ✅ pass · ❌ fail→fixed · ⏸ not run (reason) · 🔍 static review only.

## Authentication (ASVS V2/V3)

| Test | Method | Result |
|---|---|---|
| Unauthenticated access to 8 protected endpoint classes | SecurityPenetrationTest | ✅ 401 |
| Forged/malformed bearer tokens (4 variants) | SecurityPenetrationTest | ✅ 401 |
| Login brute force (12 attempts) | SecurityPenetrationTest | ✅ 429 throttle |
| Login open redirect `//evil.com`, `/\evil.com` | Manual + code | ❌→✅ fixed `92f0b3a` |
| Registration mass-assignment (`is_platform_admin`, `role`, `tenant_id`) | SecurityPenetrationTest | ✅ ignored |
| Weak password registration | AuthTest | ❌→✅ fixed `92f0b3a` |
| Password reset forged/expired token | SecurityPenetrationTest | ✅ 422 |
| Password reset revokes remember token | Code review | ✅ fixed |
| Email verification bypass | Code review | ✅ testMode gated to local/testing |
| MFA | — | ⏸ not implemented (SEC-009) |

## Tenant isolation (V4/V8)

| Test | Method | Result |
|---|---|---|
| Cross-tenant UUID access (branch, product) | SecurityPenetrationTest | ✅ 404/403 |
| Nested + direct tenant path manipulation | SecurityPenetrationTest | ✅ denied |
| `X-Tenant-Slug` / `X-Tenant-Id` spoofing | SecurityPenetrationTest | ✅ membership enforced |
| Archived membership access | Code review (`TenantContext`) | ✅ no context resolution |
| `withoutGlobalScope('tenant')` call sites | Manual enumeration | ✅ all re-constrained |
| Cross-tenant exports/reports | Code review (tenant scope on queries) | 🔍 scoped |
| Cross-tenant stocktake jobs | Code review + ownership checks | 🔍 scoped |

## Authorisation / RBAC (V8)

| Test | Method | Result |
|---|---|---|
| Cashier → members/tenant PATCH/product create/platform finance | SecurityPenetrationTest | ✅ 403 (except SEC-001, fixed) |
| Cashier self-promotion via member PATCH | SecurityPenetrationTest | ✅ 403 |
| Tenant owner self-unsuspend | SecurityPenetrationTest | ❌→✅ fixed `49291a1` |
| Platform admin status change | Policy review | ✅ still works |
| Permission middleware coverage | Route audit | ✅ aliases on sensitive routes |

## POS / financial integrity (V11)

| Test | Method | Result |
|---|---|---|
| Client `tax_amount`/`discount_amount` in sale lines | PosTest (new) | ❌→✅ server recompute |
| Client `unit_price` on external sale | PosTest (new) | ❌→✅ permission-gated override |
| Duplicate payment reference reuse | Code review (`provider_reference` unique matching) | 🔍 constrained |
| Discount limit / one-per-shift rule | Code review | 🔍 server-enforced |
| Refund authorisation | Code review | 🔍 permission-gated |
| Forged Daraja `stkCallback` (unsigned success) | PosMpesaTest (new) | ❌→✅ stays `pending` — `stkpushquery` disagrees |
| Daraja query transport failure | PosMpesaTest (new) | ✅ stays `pending` (fail closed) |
| Daraja confirm/cancel happy paths | PosMpesaTest | ✅ `ResultCode '0'`→confirmed, `'1032'`→failed |
| Sandbox callback w/ default secret in production | Code review | ❌→✅ forced invalid + warning log |
| Chunked upload out-of-range index | Code review | ❌→✅ 422 bound by declared size |
| Live payment transactions | — | ⏸ prohibited |

## Injection / web attacks (V1/V5/V6/V12)

| Test | Method | Result |
|---|---|---|
| SQLi payloads in search params (`' OR 1=1`, UNION, DROP) | SecurityPenetrationTest | ✅ inert |
| Raw SQL audit | Manual grep | ✅ parameterized |
| XSS sinks (`dangerouslySetInnerHTML`) | Frontend audit | ✅ static config only |
| CSV formula injection in exports | Code review → fix | ❌→✅ `App\Support\Csv` |
| File upload MIME/size bypass | Code review | ✅ allowlists + random names |
| Path traversal in downloads | Code review | ✅ scoped storage paths |
| Host-header / CORS abuse | Live header check | ✅ single origin, creds off |
| Open redirect | Manual | ❌→✅ fixed |

## Sessions / tokens / devices (V3/V7)

| Test | Method | Result |
|---|---|---|
| Token revocation on logout/password change | Code review | ✅ fixed SEC-006 |
| Desktop device revocation | Code review | ✅ server-side list |
| Electron renderer isolation | Static review | ✅ sandbox+contextIsolation+safeStorage |
| Token TTL / expiry | — | ⏸ SEC-010 planned |
| Concurrent session limits | — | ⏸ documented |

## Infrastructure / config (V14/V15)

| Check | Method | Result |
|---|---|---|
| `APP_DEBUG`, `APP_ENV` | Live `.env` (no secrets printed) | ✅ production/false |
| `.env`/`.git`/`composer.json`/`storage` exposure | HTTP probes | ✅ 404 |
| Security headers live | curl | ✅ full set + HSTS |
| CSP on API | curl | ✅ `default-src 'none'` |
| Cookie flags | curl | ✅ secure+httponly |
| `composer audit` | CLI | ✅ clean — `predis/predis` 3.8.1 |
| `npm audit` | CLI | ⚠️ 12 advisories — all inside `electron-builder` dev-only packaging tree (accepted risk; none ship to production) |
| SEC-019 token storage | Vitest | ✅ web token memory-only, never localStorage; legacy copy migrated+scrubbed; desktop safeStorage unchanged |
| DB credential least-privilege | — | ⏸ shared-host limit, documented |
| Backup protection | — | ⏸ documented |

## Frontend (V5/V14)

| Test | Method | Result |
|---|---|---|
| Route guards on protected routes | Code review (`routeGuards.ts`) | ✅ auth-gated |
| Query cache tenant/user isolation | Code fix | ❌→✅ cleared on logout/tenant switch |
| Safe redirect handling | Code review | ✅ fixed SEC-004 |
| Secrets in bundle | grep | ✅ none |
| Console logging of private data | Audit | ✅ none found |
| Service worker private-data caching | sw.js review | ✅ `/api/*` bypassed |

## Test suites run

| Suite | Result |
|---|---|
| SecurityPenetrationTest | 12/12 ✅ |
| PosTest | 49/49 ✅ |
| PosMpesaTest | 7/7 ✅ (incl. 2 new Daraja-verification regressions) |
| FinanceTest | 6/6 ✅ |
| ReportingSupportTest + LeadPipelineApiTest | 25/25 ✅ |
| Auth/Tenancy/ModuleAccess/BusinessProfile/OrgStructure | 50/50 ✅ |
| Pint | clean |
| tsc + production build | clean |
