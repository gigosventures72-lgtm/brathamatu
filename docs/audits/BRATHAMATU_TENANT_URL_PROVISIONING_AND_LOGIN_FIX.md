# Tenant URL Provisioning & Tenant-Specific Login — Audit & Fix

Date: 2026-12-10 · Scope: registration → slug → domain → URL → tenant login → workspace isolation

## 1. Original problem

Tenants must receive a canonical path-based workspace URL of the form
`https://{platform-domain}/{tenant-slug}` (e.g. `/greenvalley`), that URL must
resolve to the correct tenant login experience, members must land in the
correct workspace, non-members must be denied, and every tenant — regardless of
which creation flow was used — must have a working URL.

## 2. Root causes found

The core provisioning engine was already sound (see §3). The defects were at
the edges:

1. **`POST /api/v1/tenants` created tenants with no slug and no `TenantDomain`.**
   Tenants added through the in-app "create another business" onboarding flow
   (`TenantController::store`) bypassed `DomainEngine` entirely, so they had no
   workspace URL and could never be reached via `/{slug}`.
2. **No tenant identity on the login page.** Entering `/{slug}` stored the
   tenant UUID and redirected to the generic `/login`; the page never showed
   *which* workspace the visitor intended, and post-login tenant selection
   relied on `current_tenant ?? tenants[0]` — a multi-tenant user could land in
   the wrong workspace, and a non-member got no explanation.
3. **Tenant URL was not exposed to tenant admins.** `TenantResource` returned
   neither `slug` nor `url`, and the settings page had no shareable link.
4. **Two sources of truth for the canonical domain.** `TenantUrl` builds URLs
   from `app.url` while `tenancy.base_domain` defaulted to a hardcoded
   `communitygroup.co.ke`; the two could silently diverge.
5. **Register page subdomain fallback.** If the API `url` field were ever
   absent, the UI fell back to constructing `https://{slug}.{base_domain}` — a
   subdomain URL that does not exist under path-based tenancy.
6. **No recovery path for a stale foreign tenant selection.** A logged-in
   non-member opening someone else's `/{slug}` had their stored tenant
   overwritten; the tenant switcher only rendered for multi-tenant users, so a
   single-tenant user could be stuck on "Select or create a business".

## 3. Existing tenancy architecture (verified, unchanged)

- **Path-based tenancy.** `ResolveTenantPath` (web middleware) reads the first
  path segment, skips `tenancy.reserved_paths`, resolves an allocated
  `TenantDomain` for an `active` tenant, and binds `tenant_host_id` +
  `tenant_slug` request attributes. `ResolveTenantHost` still supports
  subdomain hosts for legacy compatibility.
- **Central URL builder.** `App\Support\TenantUrl::for($slug)` →
  `rtrim(config('app.url'),'/').'/'.slug`. Used by registration responses,
  `DomainEngine`, and the public workspace endpoint.
- **Slug lifecycle.** `DomainEngine::reserve()` runs inside a DB transaction,
  enforces `isGeneratedSlug` (only addresses generated from the business name),
  `DomainNameNormalizer::isReserved` (reserved paths + `reserved_domain_names`
  blocklist), and concurrency safety via the `domain_reservations.active_slug`
  generated-column unique index (only one `reserved` row per slug). Expired
  reservations are reusable.
- **Registration attempts.** `registration_attempt_uuid` ties a reservation to
  a `RegistrationAttempt`; `verify()` re-checks reservation status/expiry under
  `lockForUpdate`, creates the user + tenant + membership + `TenantDomain` +
  entitlement in one transaction, and is idempotent for completed attempts.
- **Tenant context.** `TenantContext` resolves the tenant from
  `X-Tenant-Id` / `X-Tenant-Slug` / host attributes **only after** verifying
  `User::isMemberOf()` or platform-admin status — client-supplied identifiers
  are never trusted.
- **Frontend entry.** Root `beforeLoad` calls `enterWorkspace(pathname)` →
  `GET /api/v1/public/workspaces/{slug}` → stores tenant UUID → redirects to the
  inner app path. Unknown/inactive slugs fall through to the 404 page.

## 4. Changes made

### Backend

| File | Change |
|---|---|
| `config/tenancy.php` | `base_domain` now defaults to the host of `APP_URL` (explicit `TENANT_BASE_DOMAIN` still overrides). One canonical domain source; no hardcoded production host in code. |
| `app/Http/Resources/TenantResource.php` | Exposes `slug` and `url` (`TenantUrl::forTenant`) on every tenant payload. |
| `app/Services/Tenancy/DomainEngine.php` | New `allocateForTenant(Tenant)`: idempotent, concurrency-safe allocation of an allocated `TenantDomain` + `tenant.slug` for tenants lacking one. Skips reserved/malformed candidates; unique constraints decide races; writes a `DomainAllocationLog` entry. |
| `app/Http/Controllers/Api/V1/Tenant/TenantController.php` | `store()` now calls `allocateForTenant()` inside the creation transaction — every tenant gets a workspace URL regardless of creation flow. |
| `app/Console/Commands/AllocateTenantDomains.php` | New `tenants:allocate-domains` artisan command (optional `--tenant=`) to backfill domains for pre-existing slugless tenants. Idempotent. |
| `phpunit.xml` | Pins `TENANT_BASE_DOMAIN=communitygroup.co.ke` for deterministic tests. |

### Frontend

| File | Change |
|---|---|
| `src/lib/tenant-path.ts` | Workspace context (`slug`, `name`, `tenant_uuid`, inner `path`) persisted in `sessionStorage` on `/{slug}` entry; `get/set/clearWorkspaceContext` helpers. |
| `src/features/auth/LoginPage.tsx` | Shows "You opened the {name} workspace link" banner; after password **or** Google sign-in verifies membership — members are scoped to the workspace tenant and returned to their deep link; non-members see a clear denial plus "Open my workspace instead". |
| `src/features/tenant/TenantSettingsPage.tsx` | New "Workspace sign-in link" card: canonical URL, Copy link, Open, slug display, note that the address is platform-managed. |
| `src/lib/api/schemas.ts` | `tenantSchema` accepts `slug`/`url`. |
| `src/features/auth/RegisterPage.tsx` | Uses the verify-response `url` as authoritative; removed the nonexistent-subdomain fallback. |
| `src/components/AppShell.tsx` | Tenant switcher now also renders when the active tenant can't be resolved, so users can recover from a foreign/stale selection. |
| `src/components/Guards.tsx` | `RequireTenant` explains workspace unavailability when the account has businesses but none active. |
| `src/routeTree.gen.ts` | Regenerated (was stale — missing `/business/imports`). |

## 5. URL & config contract

- `APP_URL` is the single source for tenant URLs (`TenantUrl`).
- `TENANT_BASE_DOMAIN` (fallback: `APP_URL` host) drives subdomain labels,
  subdomain host resolution, and availability display.
- **Production requirement:** set `APP_URL=https://brathamatu.co.ke` (and
  optionally `TENANT_BASE_DOMAIN=brathamatu.co.ke`) in the production `.env`,
  then `php artisan config:cache`. Until the domain itself is live, production
  correctly keeps generating `communitygroup.co.ke/{slug}` URLs because
  `APP_URL` is authoritative — no code change is needed to switch domains.
- HTTP→HTTPS and canonical-host redirects are handled by the web server /
  `CanonicalHost` middleware (unchanged).

## 6. Security verification

- Slug claims: generated-slug policy + reserved-path blocklist + `active_slug`
  unique index + `lockForUpdate` reservation checks — concurrent registrations
  cannot obtain the same slug (existing `DomainEngineTest`/`TenantRegistrationTest`
  coverage, 42 tenancy tests total).
- `registration_attempt_uuid` is server-issued (ULID), reservation ownership is
  re-validated at verify time, expired reservations are rejected, completed
  attempts are idempotent.
- Tenant URLs are **not** credentials: every API request still requires a Sanct
  token and `TenantContext` enforces `isMemberOf`. Foreign `X-Tenant-Id` /
  `X-Tenant-Slug` values resolve to `null`, never to the foreign tenant.
- Platform routes are protected by the shared `reserved_paths` list, mirrored
  in `frontend/src/lib/tenant-path.ts` `RESERVED_SEGMENTS`. Slug charset is
  `[a-z0-9]{2,63}` so hyphenated SPA routes (`/stock-taking`,
  `/brathamatu-pos`) can never collide.

## 7. Tests executed

Backend (`php artisan test`):
- `TenantPathResolutionTest` + `DomainEngineTest` + `OrganisationTest` +
  `TenantRegistrationTest` — **76 tests, 440 assertions, all passing**,
  including new coverage:
  - `POST /tenants` allocates slug + `TenantDomain` + returns canonical `url`,
    resolvable via `/public/workspaces/{slug}`
  - `TenantResource` exposes `slug`/`url`
  - `allocateForTenant` idempotency, taken-slug skipping, artisan backfill

Frontend (`vitest run`):
- **24 files, 130 tests, all passing**, including new:
  - `tenant-path.test.ts` — slug extraction, reserved segments, inner paths,
    workspace-context round-trip/corruption
  - `LoginPage.test.tsx` — workspace banner, non-member denial (stored tenant
    never points at the foreign workspace), member scoping + context cleanup

`php artisan test` tenancy-related files were also run pre-change (42 tests)
with no regressions.

## 8. Deployment requirements (not deployed per instructions)

1. Deploy backend files + `phpunit.xml` is test-only; run
   `php artisan tenants:allocate-domains` once to backfill any tenants created
   via `POST /tenants` before this fix.
2. Deploy frontend build.
3. When moving to `brathamatu.co.ke`: update `APP_URL` /
   `TENANT_BASE_DOMAIN` in production `.env`, `config:cache`, and ensure the
   web server SPA fallback serves `index.html` for `/{slug}/...` while proxying
   `/api/*` to Laravel (current cPanel setup already does this).

## 9. Remaining limitations

- Tenant slugs are **immutable** by design (no slug-change endpoint exists);
  this guarantees link stability. A future slug-change feature would need the
  reservation/atomic-swap/audit flow described in the requirements.
- `/{slug}` for an unknown slug shows the generic 404 page rather than a
  dedicated "workspace not found" screen (meets the not-found requirement;
  cosmetic upgrade possible).
- Existing production tenants created through `POST /tenants` have no domain
  until `tenants:allocate-domains` is run post-deploy.
- `TenantUrl` still honours `app.url` for scheme/host; environments must keep
  `APP_URL` correct (no localhost leakage) — verified it is env-driven only.
