import { api, setStoredTenantId } from "./api/client";

// First URL path segments that belong to the platform or SPA shell — these can
// never be tenant workspace slugs. Mirrors `tenancy.reserved_paths` in the
// Laravel config so both sides agree on what a workspace URL looks like.
const RESERVED_SEGMENTS = new Set([
  "api",
  "up",
  "tenants",
  "auth",
  "login",
  "logout",
  "register",
  "signup",
  "verify",
  "verification",
  "forgot-password",
  "reset-password",
  "change-initial-password",
  "onboarding",
  "app",
  "dashboard",
  "platform",
  "business",
  "workforce",
  "invitations",
  "pos",
  "profile",
  "settings",
  "notifications",
  "support",
  "resources",
  "forms",
  "media",
  "download",
  "pwa-install",
  "robots.txt",
  "sitemap.xml",
  "rss.xml",
  "storage",
]);

const SLUG_PATTERN = /^[a-z0-9]{2,63}$/;

/**
 * Returns the tenant workspace slug when the pathname starts with one
 * (/{slug}/...), otherwise null. Platform routes are never treated as tenants.
 */
export function tenantSlugFromPath(pathname: string): string | null {
  const segment = pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  if (!SLUG_PATTERN.test(segment) || RESERVED_SEGMENTS.has(segment)) {
    return null;
  }

  return segment;
}

/** Path inside the workspace after the leading /{slug} segment. */
export function workspaceInnerPath(pathname: string): string {
  const segments = pathname.split("/").filter(Boolean);
  const inner = segments.slice(1).join("/");

  return inner === "" ? "/app" : `/${inner}`;
}

export interface WorkspaceResolution {
  slug: string;
  name: string;
  tenant_uuid: string;
  url: string;
}

export interface WorkspaceContext {
  slug: string;
  name: string;
  tenant_uuid: string;
  /** Inner app path the visitor originally requested (e.g. /pos/terminal). */
  path?: string;
}

const WORKSPACE_CONTEXT_KEY = "brathamatu.workspace.context";

/**
 * Remembers which workspace the visitor entered through a /{slug} URL so the
 * sign-in page can show the tenant identity and verify membership after
 * authentication. Session-scoped: it must not leak into later visits.
 */
export function setWorkspaceContext(context: WorkspaceContext): void {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(WORKSPACE_CONTEXT_KEY, JSON.stringify(context));
}

export function getWorkspaceContext(): WorkspaceContext | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(WORKSPACE_CONTEXT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WorkspaceContext>;
    if (
      typeof parsed.slug === "string" &&
      typeof parsed.name === "string" &&
      typeof parsed.tenant_uuid === "string"
    ) {
      return {
        slug: parsed.slug,
        name: parsed.name,
        tenant_uuid: parsed.tenant_uuid,
        ...(typeof parsed.path === "string" ? { path: parsed.path } : {}),
      };
    }
  } catch {
    // Corrupt context is ignored — the platform login still works.
  }
  return null;
}

export function clearWorkspaceContext(): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(WORKSPACE_CONTEXT_KEY);
}

/**
 * Resolves a workspace slug via the public API. Returns null for unknown or
 * inactive workspaces so the caller can fall through to normal routing.
 */
export async function resolveWorkspace(slug: string): Promise<WorkspaceResolution | null> {
  try {
    return await api.get<WorkspaceResolution>(`/public/workspaces/${slug}`);
  } catch {
    return null;
  }
}

/**
 * Handles a path-based workspace entry (/{slug}/...). Resolves the slug,
 * stores the tenant UUID for API scoping and returns the inner app path to
 * redirect to. Returns null when the path is not a workspace URL.
 */
export async function enterWorkspace(pathname: string): Promise<string | null> {
  const slug = tenantSlugFromPath(pathname);
  if (!slug) {
    return null;
  }

  const workspace = await resolveWorkspace(slug);
  if (!workspace) {
    return null;
  }

  const inner = workspaceInnerPath(pathname);
  setWorkspaceContext({
    slug: workspace.slug,
    name: workspace.name,
    tenant_uuid: workspace.tenant_uuid,
    path: inner,
  });
  setStoredTenantId(workspace.tenant_uuid);

  return inner;
}
