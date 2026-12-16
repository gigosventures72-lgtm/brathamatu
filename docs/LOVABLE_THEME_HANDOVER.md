# Lovable Handover — Frontend Theme Addition & Transformation

**Audience:** Lovable (or any agent) restyling the BrathaMatu frontend.
**Goal:** change the visual theme — colours, surfaces, radii, shadows, typography, motion —
without breaking functionality or the Laravel API contract.

---

## 1. Hard rules (do not break these)

1. **Never change the API contract.** `frontend/src/lib/api/**` is the source of truth for
   the Laravel backend: endpoints, envelopes, zod schemas, TypeScript types. Do not rename,
   remove, or reshape fields, hooks signatures, or schema names. If a UI needs different
   data, ask for a backend change instead of faking it client-side.
2. **Never change behaviour.** Keep all permission gates (`user.permissions.includes(...)`),
   feature flags, route guards (`src/app/routeGuards.ts`), form validation, mutations,
   idempotency keys, keyboard shortcuts, and print/receipt logic exactly as they are.
3. **Do not touch backend files** (`backend/**`) for a theme task.
4. **Keep responsive behaviour.** Workspace pages must work from ~360 px phones to
   ultrawide desktops. Preserve the `sm:`/`md:`/`lg:`/`xl:` breakpoint structure; the POS
   terminal and stocktake count screens are used on real till hardware and phones.
5. **Keep `prefers-reduced-motion` support.** Every animation must collapse to static
   under the media query (see the existing `@media (prefers-reduced-motion: reduce)` block).
6. **Keep `color-scheme` declarations** on `.ws` and `.ws-chrome` in sync with the theme
   (light content / dark chrome today).
7. **Tenant branding stays dynamic.** `useQuery(["tenants", id, "settings", "branding"])`
   returns `primary_color`, `logo_url`, `receipt_title`, `advertisement`. These are used
   for receipt headers, the POS success banner, and adverts — keep reading them; never
   hardcode a tenant colour where branding data exists.
8. **Do not edit generated files** (anything marked auto-generated) or files under
   `supabase/`, `drizzle/` (not used by this project, but do not create them).

---

## 2. How the theme system works

All theming lives in **`frontend/src/styles.css`** (Tailwind v4, `@theme` + CSS custom
properties + `@utility`). Components consume **semantic tokens**, not raw colours, so a
re-theme is almost entirely a token exercise.

### 2.1 Token layers

| Layer | Variables | Used by |
|---|---|---|
| Tailwind palette | `--color-brand-50…900`, `--color-ink-900/700/500` | Legacy `brand-*`/`ink-*` classes, public site accents |
| shadcn/base tokens | `--background`, `--foreground`, `--card`, `--primary`, `--muted`, `--border`, `--ring`, `--destructive`, `--radius`, `--elevation-*` | `components/ui/*` primitives (Button, Field, Dialog, Table…) |
| **Workspace tokens (`ws-*`)** | `--ws-bg`, `--ws-sunken`, `--ws-surface`, `--ws-raised`, `--ws-line`, `--ws-line-strong`, `--ws-text`, `--ws-muted`, `--ws-faint`, `--ws-gold*`, `--ws-success*`, `--ws-warning*`, `--ws-danger*`, `--ws-info*`, `--ws-shadow-*` | **Every workspace page** via classes like `bg-ws-surface`, `text-ws-muted`, `border-ws-line`, `ws-card`, `ws-scroll` |
| Night/chrome tokens | `--night`, `--night-raised`, `--night-foreground`, `--night-muted`, `--night-line` | Sidebar, header, mobile drawer, auth brand panel |

All colours are **OKLCH** — keep that format for perceptually uniform palettes.

### 2.2 The two-scope trick (important)

```css
.ws        { /* light "paper" workspace content — default token values */ }
.ws-chrome { /* dark sidebar/header — re-declares every --ws-* token darker/brighter */ }
```

- Content pages render inside `.ws` (light warm paper + deep emerald).
- Chrome (sidebar, top bar, drawers, auth panels) renders inside `.ws-chrome`, which
  **re-declares the same `--ws-*` variables** with night values — so components inside
  chrome automatically get dark styling with zero per-component dark-mode code.
- **Consequence:** to re-theme, edit the `:root` defaults *and* the `.ws-chrome`
  overrides together, or chrome and content will drift apart.

### 2.3 Reusable utilities (keep the names)

`@utility` classes in `styles.css` — used across dozens of pages:

- `ws-card` — standard surface card (border, radius, layered shadow, hover transition)
- `ws-scroll` — thin themed scrollbar
- `skeleton` — shimmer placeholder
- `page-enter`, `pop-in`, `fade-in`, `drawer-in`, `badge-pulse`, `nav-bar`, `stagger` —
  entrance/motion classes (all gated behind `prefers-reduced-motion`)
- `reveal`, `rise`, `grain-grid`, `night-grid`, `eyebrow`, `headline`, `container-site`,
  `scan` — mostly public-site/homepage utilities

If you add utilities, follow the same `@utility` pattern and add reduced-motion guards.

### 2.4 Component primitives

`frontend/src/components/ui.tsx` + `ui/dialog.tsx`, `ui/alert-dialog.tsx` — the shared
Button/Card/Field/Select/Table/Badge/StatCard/PageHeader/PageLoader/EmptyState/Alert
primitives. They already consume `ws-*`/shadcn tokens; **prefer restyling tokens over
editing primitives**, and if a primitive must change, keep its props API identical.

---

## 3. Suggested transformation paths (pick one)

### Path A — Recolour only (safest, recommended first pass)

Change the palette in `:root` and `.ws-chrome`:

1. Pick a new primary hue; regenerate the emerald ramp for `--color-brand-*` and the
   OKLCH values for `--primary`, `--signal`, `--ring`, `--ws-gold*`, `--ws-shadow-glow`.
2. Adjust surface neutrals (`--background`, `--paper`, `--sand`, `--card`, `--ws-*`)
   keeping lightness/chroma relationships (paper slightly warm, surfaces lighter).
3. Mirror every change inside `.ws-chrome` with night-appropriate values.
4. Keep semantic colours (`--ws-success/warning/danger/info` + `-soft` pairs) hue-stable
   or retune deliberately — they carry meaning.

### Path B — Shape & depth

- `--radius` drives the whole radius scale (`--radius-sm…3xl`) — one value re-rounds
  every card, button, input, dialog.
- `--elevation-soft/card/float` → `--ws-shadow-card/pop/glow` control all depth.
- `ws-card` gradient/blur can be enriched here once for every card in the app.

### Path C — Typography

- `--font-sans`, `--font-display` in `@theme`. Inter/Inter Tight today; swapping the
  family is enough — weights are already consistent. Keep `font-display` for headlines.

### Path D — Full dark workspace (bigger job)

Content is intentionally light; chrome is dark. A full dark theme means adding a
`.ws.dark` (or `[data-theme="dark"]`) scope that re-declares the `:root`-level tokens
(`--background`, `--card`, `--foreground`, `--border`, `--input`, `--muted`…) **and**
the `--ws-*` set, plus a toggle persisted to `localStorage` and applied before first
paint to avoid flash. Do **not** attempt this by editing individual pages.

### Path E — Per-tenant theming (future)

`settings/branding.primary_color` already exists per tenant. A tenant accent could
override `--ws-gold`/`--primary` on `.ws` scope at runtime via inline style on the
workspace root — but verify contrast for text-on-accent usages first, and keep the
fallback palette when no branding is set.

---

## 4. File map (what to touch vs. leave alone)

| File | Role | Theme task |
|---|---|---|
| `frontend/src/styles.css` | **All tokens, utilities, keyframes** | ✅ primary edit target |
| `frontend/src/components/ui.tsx`, `ui/*.tsx` | Shared primitives | ⚠️ only if a token can't express the change |
| `frontend/src/features/**` | Pages (POS terminal, catalogue, stocktake, back office…) | ❌ leave logic; classes already token-driven |
| `frontend/src/lib/api/**`, `lib/pos/**`, `lib/auth/**` | API contract & hooks | ❌ never touch |
| `frontend/src/app/routes.ts`, `routeGuards.ts` | Routing & auth | ❌ never touch |
| `frontend/src/features/home/**` | Public marketing site | Optional — shares `styles.css` tokens; homepage has its own semantic tokens per `AGENTS.md` |

---

## 5. Verification checklist (run before declaring done)

```bash
cd frontend
npx tsc --noEmit     # must be clean
npm run build        # must succeed; watch for missing manifest errors
npm test             # if present — keep green
```

Then eyeball these routes at mobile (~390 px) and desktop widths:

- `/` public homepage (uses `container-site`, `eyebrow`, `headline`, `reveal`)
- Login / register (auth brand panel uses `.ws-chrome`)
- `/pos` POS terminal (uses `--ws-*` + tenant `primary_color` accents)
- `/pos/sales` sales history (cards on mobile, table on desktop)
- `/business/stocktaking/*` stocktake screens (used on phones at shelves)
- A dashboard/settings page (forms, tables, dialogs)

Check both light content and dark chrome side by side — mismatched chrome is the
most common regression.

Deploy (when asked): `./scripts/deploy-live.sh --frontend-only` from repo root.

---

## 6. Known pitfalls

- **OKLCH only** — don't paste hex into `--ws-*`/`--color-*` slots without converting;
  mixing colour spaces causes banding and inconsistent dark/light pairs.
- **`.ws-chrome` overrides are mandatory** — every `--ws-*` token re-declared there.
  Miss one and chrome picks up the light value.
- **`ws-card` is a `@utility`** — its styles live in `styles.css`, not in a component.
- **POS terminal performance** — it renders large grids; avoid heavy backdrop-blur or
  large shadow repaints on `.ws` surfaces used there.
- **Print/receipts** use their own inline styles + tenant branding — theme tokens do
  not (and should not) affect printed output.
- **`brand-*`/`ink-*` Tailwind classes still exist** in older pages; they map to the
  `--color-brand-*`/`--color-ink-*` ramp — retune the ramp rather than hunting usages.
