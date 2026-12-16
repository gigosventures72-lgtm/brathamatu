import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  CircleHelp,
  ClipboardCheck,
  ClipboardList,
  CloudSun,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  FileUp,
  FolderTree,
  Gauge,
  Gift,
  Globe,
  HandCoins,
  Image,
  LayoutDashboard,
  Leaf,
  LifeBuoy,
  ListTree,
  LogOut,
  Mail,
  Megaphone,
  Menu,
  MonitorSmartphone,
  Moon,
  Package,
  PackageSearch,
  Plug,
  Receipt,
  Search,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Sun,
  Tags,
  Truck,
  User,
  UserCheck,
  Users,
  Wallet,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api/client";
import {
  useCurrentUser,
  useLogout,
  useSwitchBranch,
  useSwitchTenant,
} from "../lib/auth/hooks";
import { TENANT_STOCKTAKE_VIEW_PERMISSIONS } from "../lib/auth/permissions";
import { formatOperatingMode } from "../lib/formatting";
import { publicSiteUrl } from "../lib/publicSite";
import { useNotifications } from "../lib/reporting/hooks";
import { setWorkspaceTheme, useWorkspaceTheme, type WorkspaceTheme } from "../lib/workspace-theme";
import { useConnectionStatus } from "../lib/offline/hooks";
import { Badge, PageLoader } from "./ui";
import { SetupAssistant } from "./SetupAssistant";
import { ModuleGuide } from "./ModuleGuide";
import { ThemeSwitcher } from "./ThemeSwitcher";
import { useApplyWorkspaceTheme } from "../lib/workspace-theme";
import posBackdropImage from "../assets/home/pos.webp";
import stocktakingBackdropImage from "../assets/home/stocktaking.webp";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { AppShellNavigationMenuContext } from "./AppShellNavigationMenu";
import "../lib/pwa-installation";

/* ------------------------------------------------------------------ */
/* Navigation model — visibility rules mirror the original shell.       */
/* ------------------------------------------------------------------ */

export type NavLink = { to: string; label: string; icon: LucideIcon; external?: boolean };
export type NavSection = { id: string; label: string; items: NavLink[] };

function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function useNavigation() {
  const { data: user } = useCurrentUser();
  return useMemo(() => {
    const isPlatform = Boolean(
      user?.roles.some((role) => role.scope === "platform" && !role.tenant_id),
    );
    const isWorker = Boolean(user?.roles.some((role) => role.scope === "workforce"));
    const isAgent = Boolean(user?.roles.some((role) => role.scope === "agent"));
    const permissions = new Set(user?.permissions ?? []);
    const can = (permission: string) => permissions.has(permission);
    const canAny = (...required: string[]) => required.some(can);
    const currentTenant = user?.current_tenant ?? null;
    const hasStocktakingModule = currentTenant?.requested_modules.includes("stocktaking") ?? false;
    const hasPosModule =
      currentTenant?.operating_mode === "brathamatu_pos" ||
      (currentTenant?.requested_modules.includes("pos") ?? false);
    const sections: NavSection[] = [];
    const add = (items: Array<NavLink | false>) =>
      items.filter((item): item is NavLink => Boolean(item));
    // Single source of truth for the Stocktaking module nav so the section is
    // identical whether the tenant also has POS or not. POS workspaces
    // additionally get the till-integrated commission stock-take link.
    const stocktakeNavPrimary = (includeCommissionStocktake: boolean) =>
      add([
        hasStocktakingModule &&
          TENANT_STOCKTAKE_VIEW_PERMISSIONS.some(can) && {
            to: "/business/stocktaking",
            label: "Stock-taking jobs",
            icon: ClipboardCheck,
          },
        hasStocktakingModule &&
          TENANT_STOCKTAKE_VIEW_PERMISSIONS.some(can) && {
            to: "/business/stocktaking/assignments",
            label: "Assignments",
            icon: UserCheck,
          },
        hasStocktakingModule &&
          TENANT_STOCKTAKE_VIEW_PERMISSIONS.some(can) && {
            to: "/business/stocktaking/counts",
            label: "Physical counts",
            icon: PackageSearch,
          },
        hasStocktakingModule &&
          canAny(
            "stocktake.results.review",
            "stocktake.results.accept",
            "stocktake.dispute.create",
            "stocktake.count.recount.request",
          ) && {
            to: "/business/stocktaking/reviews",
            label: "Reviews & approvals",
            icon: ClipboardList,
          },
            // Commission stock-take (/pos/stocktake) is intentionally not a
            // sidebar item — it lives inside the POS back office hub.
      ]);
    const stocktakeNavSecondary = () =>
      add([
        hasStocktakingModule &&
          canAny("stocktake.schedule.manage", "stocktake.request.create") && {
            to: "/business/schedules",
            label: "Schedules",
            icon: CalendarClock,
          },
        hasStocktakingModule &&
          canAny(
            "stocktake.schedule.manage",
            "stocktake.request.create",
            "tenant.update",
          ) && {
            to: "/business/stocktaking/configuration",
            label: "Configuration",
            icon: Settings,
          },
      ]);
    // The Point of sale section keeps the till and the back office hub;
    // every other POS workspace lives inside the back office tools directory.
    const posNavItems = () =>
      add([
        can("pos.sales.create") && {
          to: "/pos/terminal",
          label: "POS Terminal",
          icon: ShoppingCart,
        },
        canAny("pos.sales.create", "pos.manage", "pos.refund.create") && {
          to: "/pos/back-office",
          label: "Back office",
          icon: CreditCard,
        },
      ]);
    if (isPlatform) {
      sections.push({
        id: "platform",
        label: "Platform",
        items: add([
          { to: "/platform", label: "Operations overview", icon: Gauge },
          { to: "/marketplace", label: "Marketplace", icon: Store },
          can("tenant.view") && { to: "/platform/tenants", label: "Tenants", icon: Building2 },
          can("tenant.view") && { to: "/platform/referrals", label: "Referrals", icon: Gift },
          can("agents.manage") && { to: "/platform/agents", label: "Agents", icon: HandCoins },
          can("agents.manage") && {
            to: "/platform/agent-referrals",
            label: "Agent referrals",
            icon: UserCheck,
          },
          can("agents.manage") && {
            to: "/platform/agent-payouts",
            label: "Agent payouts",
            icon: Wallet,
          },
          can("tenant.view") && {
            to: "/platform/catalogue-setup",
            label: "Catalogue setup",
            icon: PackageSearch,
          },
          (can("stocktake.job.review") ||
            can("finance.payment.record") ||
            can("stocktake.quote.view")) && {
            to: "/platform/stocktaking-jobs",
            label: "Stock-taking jobs",
            icon: ClipboardList,
          },
          (can("stocktake.job.monitor") || can("stocktake.job.assign") || can("sop.manage")) && {
            to: "/platform/operations",
            label: "Field operations",
            icon: Workflow,
          },
          can("sop.manage") && { to: "/platform/sops", label: "SOP templates", icon: BookOpen },
          can("pricing.manage") && {
            to: "/platform/catalogue-pricing",
            label: "Catalogue pricing",
            icon: Tags,
          },
          can("configuration.view") && {
            to: "/platform/configuration",
            label: "Capabilities & configuration",
            icon: SlidersHorizontal,
          },
          can("releases.view") && {
            to: "/platform/releases",
            label: "Desktop releases",
            icon: Download,
          },
          can("devices.view") && {
            to: "/platform/devices",
            label: "Desktop devices",
            icon: MonitorSmartphone,
          },
          can("pricing.manage") && {
            to: "/platform/stocktake-policy",
            label: "Stocktake policy",
            icon: SlidersHorizontal,
          },
          (can("finance.ledger.view") || can("finance.payment.record")) && {
            to: "/platform/finance",
            label: "Finance",
            icon: Wallet,
          },
          can("report.view") && {
            to: "/platform/reports",
            label: "Reports & analytics",
            icon: BarChart3,
          },
          can("support.view") && {
            to: "/platform/support",
            label: "Support queue",
            icon: LifeBuoy,
          },
          can("workforce.view") && {
            to: "/platform/workforce",
            label: "Workforce",
            icon: UserCheck,
          },
          can("audit.view") && { to: "/platform/audit", label: "Audit trail", icon: FileSearch },
          can("tenant.view") && {
            to: "/platform/marketplace",
            label: "Marketplace",
            icon: Store,
          },
          can("platform.users.manage") && {
            to: "/platform/users",
            label: "Platform users",
            icon: Users,
          },
          can("email.manage") && { to: "/platform/email", label: "Email delivery", icon: Mail },
          can("domain.manage") && { to: "/platform/domains", label: "Domains", icon: Globe },
          can("industry.taxonomy.manage") && {
            to: "/platform/taxonomy",
            label: "Industry taxonomy",
            icon: FolderTree,
          },
        ]),
      });

      if (can("cms.view")) {
        sections.push({
          id: "website",
          label: "Website",
          items: add([
            { to: "/platform/marketing", label: "Marketing overview", icon: Megaphone },
            { to: "/platform/marketing/pages", label: "Marketing pages", icon: FileText },
            can("media.manage") && {
              to: "/platform/marketing/media",
              label: "Media library",
              icon: Image,
            },
            { to: "/platform/marketing/navigation", label: "Navigation", icon: ListTree },
            { to: "/platform/marketing/content", label: "Content library", icon: Boxes },
            { to: "/platform/marketing/seo", label: "Technical SEO", icon: Search },
            can("blog.manage") && {
              to: "/platform/marketing/blog",
              label: "Blog & resources",
              icon: BookOpen,
            },
            can("social.publish") && {
              to: "/platform/marketing/social",
              label: "Social publishing",
              icon: Share2,
            },
            can("campaigns.view") && {
              to: "/platform/marketing/campaigns",
              label: "Campaigns",
              icon: Megaphone,
            },
            can("analytics.view") && {
              to: "/platform/marketing/analytics",
              label: "Analytics",
              icon: BarChart3,
            },
            can("automation.view") && {
              to: "/platform/marketing/automation",
              label: "Automation",
              icon: Workflow,
            },
            can("integrations.google.manage") && {
              to: "/platform/marketing/integrations/google",
              label: "Google integrations",
              icon: Plug,
            },
            can("integrations.meta.manage") && {
              to: "/platform/marketing/integrations/meta",
              label: "Meta integrations",
              icon: Plug,
            },
            can("leads.view") && { to: "/platform/marketing/leads", label: "Leads", icon: Users },
            { to: publicSiteUrl(), label: "View public website", icon: Globe, external: true },
          ]),
        });
      }
    }

    // Every workspace with the POS module shares the unified grouped sidebar,
    // regardless of whether POS or stocktaking was selected at registration.
    if (hasPosModule) {
      // Unified Business Operations workspace: POS + stocktaking tenants get a
      // single sidebar covering selling, stock and business administration.
      sections.push(
        {
          id: "overview",
          label: "Overview",
          items: add([
            { to: "/app", label: "Business dashboard", icon: LayoutDashboard },
            { to: "/marketplace", label: "Marketplace", icon: Store },
          ]),
        },
        {
          id: "point-of-sale",
          label: "Point of sale",
          items: posNavItems(),
        },
        {
          id: "stocktaking",
          label: "Stocktaking",
          items: [...stocktakeNavPrimary(true), ...stocktakeNavSecondary()],
        },
        {
          id: "products-inventory",
          label: "Products & inventory",
          items: add([
            can("catalogue.view") && {
              to: "/business/catalogue",
              label: "Catalogue",
              icon: Tags,
            },
            can("inventory.view") && {
              to: "/business/inventory",
              label: "Inventory",
              icon: Package,
            },
          ]),
        },
        {
          id: "business-management",
          label: "Business management",
          items: add([
            can("branch.view") && {
              to: "/business/locations",
              label: "Branches, warehouses & locations",
              icon: Store,
            },
            can("tenant.users.manage") && {
              to: "/business/team",
              label: "Team members",
              icon: Users,
            },
            can("tenant.audit.view") && {
              to: "/business/audit",
              label: "Activity log",
              icon: FileSearch,
            },
            can("tenant.view") && {
              to: "/business/referrals",
              label: "Referrals",
              icon: Gift,
            },
            canAny("pos.manage", "tenant.users.manage", "branch.create") && {
              to: "/business/imports",
              label: "Import data",
              icon: FileUp,
            },
            canAny("tenant.update", "pos.manage") && {
              to: "/business/marketplace",
              label: "Sell on marketplace",
              icon: Megaphone,
            },
          ]),
        },
        {
          id: "intelligence",
          label: "Intelligence",
          items: add([
            can("report.view") && {
              to: "/business/reports",
              label: "Reports & analytics",
              icon: BarChart3,
            },
          ]),
        },
        {
          id: "connections",
          label: "Connections",
          items: add([
            can("integration.manage") && {
              to: "/business/integrations",
              label: "Integrations",
              icon: Plug,
            },
          ]),
        },
        {
          id: "administration",
          label: "Administration",
          items: add([
            can("tenant.update") && { to: "/settings", label: "Business settings", icon: Settings },
          ]),
        },
      );

      // POS workspaces keep Point of sale on top; Stocktaking sits below it as
      // its own clearly labelled module.
    } else if (currentTenant) {
      sections.push({
        id: "business",
        label: "Business",
        items: add([
          { to: "/app", label: "Dashboard", icon: LayoutDashboard },
          { to: "/marketplace", label: "Marketplace", icon: Store },
          can("branch.view") && {
            to: "/business/locations",
            label: "Branches & locations",
            icon: Store,
          },
          can("catalogue.view") && {
            to: "/business/catalogue",
            label: "Catalogue",
            icon: Tags,
          },
          can("inventory.view") && {
            to: "/business/inventory",
            label: "Inventory",
            icon: Package,
          },
          can("integration.manage") && {
            to: "/business/integrations",
            label: "Integrations",
            icon: Plug,
          },
          ...stocktakeNavPrimary(currentTenant.operating_mode === "brathamatu_pos"),
          can("tenant.users.manage") && {
            to: "/business/team",
            label: "Team members",
            icon: Users,
          },
          can("tenant.view") && {
            to: "/business/referrals",
            label: "Referrals",
            icon: Gift,
          },
          canAny("pos.manage", "tenant.users.manage", "branch.create") && {
            to: "/business/imports",
            label: "Import data",
            icon: FileUp,
          },
          canAny("tenant.update", "pos.manage") && {
            to: "/business/marketplace",
            label: "Sell on marketplace",
            icon: Megaphone,
          },
          ...stocktakeNavSecondary(),
          can("tenant.audit.view") && {
            to: "/business/audit",
            label: "Activity log",
            icon: FileSearch,
          },
          can("report.view") && {
            to: "/business/reports",
            label: "Reports & analytics",
            icon: BarChart3,
          },
          can("tenant.update") && { to: "/settings", label: "Settings", icon: Settings },
        ]),
      });
    }

    if (isAgent) {
      sections.push({
        id: "agent",
        label: "Agent",
        items: add([
          { to: "/agent", label: "Dashboard", icon: LayoutDashboard },
          { to: "/agent/referrals", label: "Referrals", icon: Gift },
          { to: "/agent/earnings", label: "Earnings", icon: Coins },
          { to: "/agent/payouts", label: "Payouts", icon: Wallet },
          { to: "/agent/profile", label: "Payout details", icon: User },
        ]),
      });
    }

    if (isWorker) {
      sections.push({
        id: "workforce",
        label: "Workforce",
        items: add([
          { to: "/app", label: "My dashboard", icon: LayoutDashboard },
          { to: "/marketplace", label: "Marketplace", icon: Store },
          { to: "/workforce/profile", label: "My profile", icon: User },
          can("assignment.view") && {
            to: "/workforce/assignments",
            label: "Assignments",
            icon: Briefcase,
          },
          can("earnings.view") && { to: "/workforce/earnings", label: "Earnings", icon: Coins },
        ]),
      });
    }

    sections.push({
      id: "account",
      label: "Account",
      items: add([
        { to: "/notifications", label: "Notifications", icon: Bell },
        { to: "/profile", label: "Profile", icon: User },
        { to: "/pwa-install", label: "Install app", icon: MonitorSmartphone },
        canAny("support.request", "support.view") && {
          to: "/support",
          label: "Support",
          icon: LifeBuoy,
        },
      ]),
    });

    const visibleSections = sections.filter((section) => section.items.length > 0);
    return {
      user,
      sections: visibleSections,
      isPlatform,
      isWorker,
      isAgent,
      currentTenant,
      hasStocktakingModule,
      hasPosModule,
    };
  }, [user]);
}

function HeaderConnectionStatus() {
  const { online, pending, failed, conflict } = useConnectionStatus();
  const unsynced = pending;
  const label = !online ? "Offline" : unsynced > 0 ? `${unsynced} unsynced` : "Online";
  const title = !online
    ? "You are offline — count entries are saved on this device and will sync when you reconnect."
    : unsynced > 0
      ? `${unsynced} offline entr${unsynced === 1 ? "y" : "ies"} waiting to sync${failed > 0 ? ` (${failed} failed)` : ""}${conflict > 0 ? `, ${conflict} conflict${conflict === 1 ? "" : "s"}` : ""}.`
      : "Connected — everything is synced.";
  const dotClass = !online
    ? "bg-amber-500"
    : unsynced > 0
      ? "bg-sky-500 animate-pulse"
      : "bg-emerald-500";
  const textClass = !online ? "text-amber-600" : unsynced > 0 ? "text-sky-600" : "text-emerald-600";

  return (
    <span
      role="status"
      aria-label={`Connection status: ${label}`}
      title={title}
      className="hidden h-9 items-center gap-2 rounded-full border border-ws-line-strong bg-ws-surface px-3 text-xs font-medium sm:inline-flex"
    >
      <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
      <span className={textClass}>{label}</span>
    </span>
  );
}

function navPath(to: string) {
  return to.split("?")[0].split("#")[0];
}

function navQueryMatches(query: string, search: Record<string, unknown>): boolean {
  const params = new URLSearchParams(query);
  for (const [key, value] of params) {
    if (String(search[key] ?? "") !== value) return false;
  }
  return true;
}

function isActivePath(pathname: string, to: string) {
  const path = navPath(to);
  if (path === "/app" || path === "/platform" || path === "/pos" || path === "/platform/marketing")
    return pathname === path;
  return pathname === path || pathname.startsWith(`${path}/`);
}

function isStocktakingModulePath(pathname: string) {
  return (
    pathname === "/business/stocktaking" ||
    pathname.startsWith("/business/stocktaking/") ||
    pathname === "/business/schedules" ||
    pathname.startsWith("/business/schedules/") ||
    pathname === "/pos/stocktake" ||
    pathname.startsWith("/pos/stocktake/")
  );
}

function findActive(sections: NavSection[], pathname: string) {
  let best: { section: NavSection; item: NavLink } | null = null;
  for (const section of sections) {
    for (const item of section.items) {
      if (item.external) continue;
      const path = navPath(item.to);
      const match = pathname === path || pathname.startsWith(`${path}/`);
      if (match && (!best || path.length > navPath(best.item.to).length)) best = { section, item };
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */

const NavItem = memo(function NavItem({
  item,
  pathname,
  search,
  claimedByQuery,
  collapsed,
  badge,
  onNavigate,
}: {
  item: NavLink;
  pathname: string;
  search: Record<string, unknown>;
  /** True when a query-string sibling at the same path currently matches —
      keeps plain items from double-highlighting filtered views. */
  claimedByQuery: boolean;
  collapsed: boolean;
  badge?: number;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const [toPath, toQuery] = item.to.split("?");
  const pathMatch = !item.external && isActivePath(pathname, toPath);
  const queryMatch = !toQuery || navQueryMatches(toQuery, search);
  const active = pathMatch && queryMatch && !(claimedByQuery && !toQuery);
  const className = `group/nav relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-all duration-150 hover:translate-x-0.5 ${
    active
      ? "bg-ws-gold-soft font-medium text-ws-gold shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--ws-gold)_28%,transparent)]"
      : "text-ws-muted hover:bg-ws-raised hover:text-ws-text"
  } ${collapsed ? "justify-center px-0" : ""}`;

  const content = (
    <>
      {active && !collapsed && (
        <span
          aria-hidden
          className="nav-bar absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-ws-gold shadow-ws-glow"
        />
      )}
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${
          active
            ? "bg-ws-gold/15 text-ws-gold"
            : "text-ws-faint group-hover/nav:bg-ws-line/60 group-hover/nav:text-ws-text"
        }`}
      >
        <Icon className="h-[17px] w-[17px]" strokeWidth={1.75} />
      </span>
      {collapsed ? (
        <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-ws-line-strong bg-ws-raised px-2.5 py-1.5 text-xs text-ws-text opacity-0 shadow-ws-pop transition-opacity group-hover/nav:opacity-100 group-focus-visible/nav:opacity-100">
          {item.label}
          {badge ? ` · ${badge} new` : ""}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate">{item.label}</span>
          {badge ? (
            <span className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-ws-gold px-1.5 text-[10px] font-semibold text-ws-gold-ink">
              {badge > 99 ? "99+" : badge}
            </span>
          ) : null}
        </span>
      )}
      {item.external && !collapsed && (
        <ExternalLink className="ml-auto h-3.5 w-3.5 shrink-0 text-ws-faint" />
      )}
    </>
  );

  if (item.external) {
    return (
      <a
        href={item.to}
        target="_blank"
        rel="noreferrer"
        className={className}
        aria-label={collapsed ? item.label : undefined}
      >
        {content}
      </a>
    );
  }
  const linkSearch = toQuery
    ? (Object.fromEntries(new URLSearchParams(toQuery)) as Record<string, string>)
    : undefined;
  return (
    <Link
      to={toPath}
      search={linkSearch}
      className={className}
      onClick={onNavigate}
      aria-label={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
    >
      {content}
    </Link>
  );
});

function BrandLockup({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      to="/app"
      className="flex items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-ws-gold"
    >
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-ws-gold-soft shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--ws-gold)_35%,transparent)]">
        <span className="absolute inset-x-2 top-2 h-[3px] rounded-full bg-ws-gold" />
        <span className="absolute inset-x-2 top-[15px] h-[3px] rounded-full bg-ws-gold/70" />
        <span className="absolute left-2 top-[22px] h-[3px] w-3 rounded-full bg-ws-gold/45" />
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block font-display text-[1.05rem] font-semibold leading-tight tracking-tight text-ws-text">
            BrathaMatu
          </span>
          <span className="block text-[11px] text-ws-faint">Stocktake platform</span>
        </span>
      )}
    </Link>
  );
}

const SIDEBAR_SECTIONS_KEY = "brathamatu.sidebar.sections";

/**
 * Branch picker shown in the top bar and side nav. Reads the caller's branch
 * list from /me (already scoped to their allowed branches) and persists the
 * choice server-side so it follows the user across devices.
 */
function BranchSwitcher({
  collapsed = false,
  onExpand,
}: {
  collapsed?: boolean;
  onExpand?: () => void;
}) {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const switchBranch = useSwitchBranch(tenantId);
  const tenant = user?.current_tenant ?? null;
  const branches = tenant?.branches ?? [];
  const activeBranch = tenant?.active_branch ?? null;

  if (!tenant || branches.length === 0) return null;

  const currentName = activeBranch?.name ?? "All branches";

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onExpand}
        title={`Branch: ${currentName} — expand menu to switch`}
        aria-label={`Branch: ${currentName}. Expand menu to switch branch.`}
        className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-ws-line bg-ws-surface text-ws-muted transition hover:border-ws-info/40 hover:text-ws-text"
      >
        <Building2 className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  // A single branch with nothing selected needs no picker — show context only.
  if (branches.length === 1 && !activeBranch) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-ws-line bg-ws-surface px-3 py-2 text-sm text-ws-muted">
        <Building2 className="h-4 w-4 shrink-0 text-ws-faint" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-ws-text">
          {branches[0].name}
        </span>
      </div>
    );
  }

  return (
    <label className="flex items-center gap-2 rounded-xl border border-ws-line bg-ws-surface px-3 py-2 text-sm text-ws-muted transition-colors focus-within:border-ws-gold/50">
      <Building2 className="h-4 w-4 shrink-0 text-ws-faint" aria-hidden="true" />
      <span className="sr-only">Active branch</span>
      <select
        aria-label="Active branch"
        className="w-full min-w-0 bg-transparent text-sm font-medium text-ws-text outline-none"
        value={activeBranch?.id ?? ""}
        disabled={switchBranch.isPending}
        onChange={(event) => switchBranch.mutate(event.target.value || null)}
      >
        <option value="">All branches</option>
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
            {branch.is_default ? " (HQ)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Sidebar({
  sections,
  pathname,
  collapsed,
  onToggle,
  onNavigate,
  mobile = false,
  badges,
}: {
  sections: NavSection[];
  pathname: string;
  collapsed: boolean;
  onToggle?: () => void;
  onNavigate?: () => void;
  mobile?: boolean;
  /** Optional unread-count chips keyed by nav target (e.g. "/notifications"). */
  badges?: Record<string, number>;
}) {
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const search = useRouterState({ select: (state) => state.location.search });
  const filterRef = useRef<HTMLInputElement>(null);

  // "/" focuses the menu filter from anywhere (unless typing in a field).
  useEffect(() => {
    if (collapsed || mobile) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;
      event.preventDefault();
      filterRef.current?.focus();
      filterRef.current?.select();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [collapsed, mobile]);

  // Restore collapsed sections once mounted (SSR-safe: workspace routes are
  // client-rendered, but keep the read in an effect regardless).
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SIDEBAR_SECTIONS_KEY);
      if (raw) setClosed(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* corrupted preference — start expanded */
    }
  }, []);

  function toggleSection(id: string) {
    setClosed((value) => {
      const next = { ...value, [id]: !value[id] };
      try {
        localStorage.setItem(SIDEBAR_SECTIONS_KEY, JSON.stringify(next));
      } catch {
        /* storage unavailable — state still applies for this session */
      }
      return next;
    });
  }

  const q = query.trim().toLowerCase();

  // Paths that currently have an active query-string sibling — computed once
  // per render instead of once per nav item (URLSearchParams parsing was
  // previously repeated for every item on every pathname/search change).
  const claimedQueryPaths = useMemo(() => {
    const paths = new Set<string>();
    for (const section of sections) {
      for (const item of section.items) {
        const [itemPath, itemQuery] = item.to.split("?");
        if (itemQuery && navQueryMatches(itemQuery, search)) paths.add(navPath(itemPath));
      }
    }
    return paths;
  }, [sections, search]);

  // Sections containing the current page — used to mark collapsed rails and
  // keep the active area discoverable even when its section is folded away.
  const activeSectionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const section of sections) {
      for (const item of section.items) {
        if (!item.external && isActivePath(pathname, navPath(item.to))) {
          ids.add(section.id);
          break;
        }
      }
    }
    return ids;
  }, [sections, pathname]);

  const filtered = useMemo(
    () =>
      sections
        .map((section) => ({
          ...section,
          items: q
            ? section.items.filter((item) => item.label.toLowerCase().includes(q))
            : section.items,
        }))
        .filter((section) => section.items.length > 0),
    [sections, q],
  );

  return (
    <div className="flex h-full flex-col">
      <div
        className={`flex h-16 items-center gap-2 px-4 ${collapsed ? "justify-center px-2" : "justify-between"}`}
      >
        <BrandLockup collapsed={collapsed} />
        {!mobile && onToggle && !collapsed && (
          <button
            type="button"
            onClick={onToggle}
            aria-label="Collapse menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ws-faint hover:bg-ws-raised hover:text-ws-text"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="px-4 pb-2">
          <label className="flex items-center gap-2 rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-muted transition-colors focus-within:border-ws-gold/50">
            <Search className="h-4 w-4 shrink-0 text-ws-faint" />
            <span className="sr-only">Filter menu</span>
            <input
              ref={filterRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setQuery("");
                  filterRef.current?.blur();
                }
              }}
              placeholder="Find a page…"
              className="w-full !bg-transparent text-sm text-ws-text outline-none placeholder:text-ws-faint"
            />
            {!query && (
              <kbd className="shrink-0 rounded-md border border-ws-line-strong px-1.5 py-0.5 text-[10px] text-ws-faint">
                /
              </kbd>
            )}
          </label>
        </div>
      )}

      <div className={collapsed ? "px-3 pb-2" : "px-4 pb-2"}>
        <BranchSwitcher collapsed={collapsed} onExpand={onToggle} />
      </div>

      <nav
        aria-label="Main"
        className="ws-scroll flex-1 overflow-y-auto overflow-x-visible px-3 pb-4"
      >
        {filtered.map((section) => {
          const isClosed = !q && closed[section.id];
          const holdsActive = activeSectionIds.has(section.id);
          return (
            <div key={section.id} className="pt-3">
              {collapsed ? (
                <div className="relative mx-auto mb-2 flex h-3 w-6 items-center justify-center" aria-hidden>
                  <span className="h-px w-6 bg-ws-line" />
                  {holdsActive && (
                    <span className="absolute right-0 h-1.5 w-1.5 rounded-full bg-ws-gold shadow-ws-glow" />
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => toggleSection(section.id)}
                  aria-expanded={!isClosed}
                  className="group/section flex w-full items-center justify-between px-3 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ws-faint hover:text-ws-muted"
                >
                  <span className="flex items-center gap-1.5">
                    {section.label}
                    {holdsActive && isClosed && (
                      <span className="h-1.5 w-1.5 rounded-full bg-ws-gold" aria-label="Contains current page" />
                    )}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${isClosed ? "-rotate-90" : ""}`}
                  />
                </button>
              )}
              {!isClosed && (
                <div className="flex flex-col gap-0.5">
                  {section.items.map((item) => (
                    <NavItem
                      key={`${section.id}-${item.to}`}
                      item={item}
                      pathname={pathname}
                      search={search}
                      claimedByQuery={!item.to.includes("?") && claimedQueryPaths.has(navPath(item.to))}
                      collapsed={collapsed}
                      badge={badges?.[item.to]}
                      onNavigate={onNavigate}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="px-3 pt-4 text-sm text-ws-faint">No pages match “{query}”.</p>
        )}
      </nav>

      <div className="border-t border-ws-line p-3">
        {!collapsed && (
          <p className="px-1 pb-2 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-ws-faint">
            Appearance
          </p>
        )}
        <ThemeSwitcher className={collapsed ? "flex-col" : "w-full justify-between"} />
      </div>

      {!mobile && collapsed && onToggle && (
        <div className="border-t border-ws-line p-3">
          <button
            type="button"
            onClick={onToggle}
            aria-label="Expand menu"
            className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl text-ws-faint hover:bg-ws-raised hover:text-ws-text"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function CommandSearch({ sections, onClose }: { sections: NavSection[]; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const seen = new Set<string>();
    return sections.flatMap((section) =>
      section.items
        .filter(
          (item) =>
            !item.external && (!q || `${item.label} ${section.label}`.toLowerCase().includes(q)),
        )
        .filter((item) => (seen.has(item.to) ? false : (seen.add(item.to), true)))
        .map((item) => ({ ...item, section: section.label })),
    );
  }, [sections, query]);

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => setIndex(0), [query]);

  function go(to: string) {
    onClose();
    const [path, query] = to.split("?");
    router.navigate({
      to: path,
      search: query
        ? (Object.fromEntries(new URLSearchParams(query)) as Record<string, string>)
        : undefined,
    });
  }

  return (
    <div
      className="fade-in fixed inset-0 z-[60] flex items-start justify-center bg-ws-bg/70 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search pages"
        className="ws-card pop-in w-full max-w-lg overflow-hidden shadow-ws-pop"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-ws-line px-4">
          <Search className="h-4 w-4 text-ws-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((value) => Math.min(value + 1, items.length - 1));
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((value) => Math.max(value - 1, 0));
              }
              if (event.key === "Enter" && items[index]) go(items[index].to);
            }}
            placeholder="Search pages…"
            aria-label="Search pages"
            className="h-12 w-full !bg-transparent text-sm text-ws-text outline-none placeholder:text-ws-faint"
          />
          <kbd className="rounded-md border border-ws-line-strong px-1.5 py-0.5 text-[10px] text-ws-faint">
            Esc
          </kbd>
        </div>
        <ul className="ws-scroll max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Pages">
          {items.map((item, itemIndex) => {
            const Icon = item.icon;
            return (
              <li key={item.to} role="option" aria-selected={itemIndex === index}>
                <button
                  type="button"
                  onMouseEnter={() => setIndex(itemIndex)}
                  onClick={() => go(item.to)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm ${
                    itemIndex === index ? "bg-ws-gold-soft text-ws-gold" : "text-ws-text"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0 opacity-80" />
                  <span className="flex-1 truncate">{item.label}</span>
                  <span className="text-[11px] text-ws-faint">{item.section}</span>
                </button>
              </li>
            );
          })}
          {items.length === 0 && (
            <li className="px-3 py-6 text-center text-sm text-ws-faint">No pages match.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

const THEME_OPTIONS: Array<{ value: WorkspaceTheme; label: string; Icon: LucideIcon }> = [
  { value: "midnight", label: "Dark navy", Icon: Moon },
  { value: "dusk", label: "Blue-grey", Icon: CloudSun },
  { value: "day", label: "Light", Icon: Sun },
  { value: "original", label: "Original green", Icon: Leaf },
];

function ProfileMenu({
  name,
  email,
  roles,
  onSignOut,
  signingOut,
  canManageSettings,
  canAccessSupport,
}: {
  name: string;
  email: string;
  roles: string[];
  onSignOut: () => void;
  signingOut: boolean;
  canManageSettings: boolean;
  canAccessSupport: boolean;
}) {
  const [open, setOpen] = useState(false);
  const workspaceTheme = useWorkspaceTheme();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-full border border-ws-line-strong bg-ws-surface py-1 pl-1 pr-3 transition-colors hover:border-ws-info/40"
      >
        <span
          className="flex h-8 w-8 items-center justify-center rounded-full bg-ws-gold text-xs font-semibold text-ws-gold-ink"
          aria-hidden
        >
          {initials(name)}
        </span>
        <span className="hidden min-w-0 text-left md:block">
          <span
            className="block max-w-40 truncate text-[13px] font-medium leading-tight text-ws-text"
            data-testid="current-user"
          >
            {name}
          </span>
          <span className="block max-w-40 truncate text-[11px] leading-tight text-ws-faint">
            {email}
          </span>
        </span>
        <ChevronDown className="hidden h-4 w-4 text-ws-faint md:block" />
      </button>
      {open && (
        <div
          role="menu"
          className="ws-card pop-in origin-top-right absolute right-0 top-full z-50 mt-2 w-72 p-2 shadow-ws-pop"
        >
          <div className="border-b border-ws-line px-3 pb-3 pt-2">
            <p className="truncate text-sm font-medium text-ws-text">{name}</p>
            <p className="truncate text-xs text-ws-faint">{email}</p>
            {roles.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {roles.map((role) => (
                  <span
                    key={role}
                    className="rounded-full border border-ws-line-strong px-2 py-0.5 text-[10px] text-ws-muted"
                  >
                    {role}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div className="border-b border-ws-line px-3 pb-2.5 pt-1">
            <p className="px-1 pb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-ws-faint">
              Appearance
            </p>
            <div role="radiogroup" aria-label="Workspace look" className="grid grid-cols-2 gap-1">
              {THEME_OPTIONS.map(({ value, label, Icon }) => {
                const selected = workspaceTheme === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => setWorkspaceTheme(value)}
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                      selected
                        ? "bg-ws-gold-soft font-semibold text-ws-text"
                        : "text-ws-muted hover:bg-ws-raised hover:text-ws-text"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden />
                    <span className="flex-1 truncate text-left">{label}</span>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-ws-gold" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="py-1">
            <Link
              to="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ws-muted hover:bg-ws-raised hover:text-ws-text"
            >
              <User className="h-4 w-4" /> Profile
            </Link>
            {canManageSettings && (
              <Link
                to="/settings"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ws-muted hover:bg-ws-raised hover:text-ws-text"
              >
                <Settings className="h-4 w-4" /> Settings
              </Link>
            )}
            {canAccessSupport && (
              <Link
                to="/support"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ws-muted hover:bg-ws-raised hover:text-ws-text"
              >
                <LifeBuoy className="h-4 w-4" /> Help &amp; support
              </Link>
            )}
          </div>
          <div className="border-t border-ws-line pt-1">
            <button
              type="button"
              role="menuitem"
              disabled={signingOut}
              onClick={onSignOut}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ws-danger hover:bg-ws-danger-soft disabled:opacity-60"
            >
              <LogOut className="h-4 w-4" /> {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PosWorkspaceLocked({ tenantName }: { tenantName: string }) {
  return (
    <div className="ws flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl border border-ws-line bg-ws-surface p-6 text-center shadow-ws-pop">
        <h1 className="text-lg font-semibold text-ws-text">POS is not enabled yet</h1>
        <p className="mt-2 text-sm text-ws-muted">
          BrathaMatu POS modules unlock for {tenantName} after the operating mode is upgraded to
          BrathaMatu POS.
        </p>
        <Link
          to="/settings"
          className="mt-4 inline-flex rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink hover:brightness-105"
        >
          Open business settings
        </Link>
      </div>
    </div>
  );
}

function StocktakingModuleLocked({ tenantName }: { tenantName: string }) {
  return (
    <div className="ws flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-xl rounded-2xl border border-ws-line bg-ws-surface p-6 text-center shadow-ws-pop">
        <h1 className="text-lg font-semibold text-ws-text">Stocktaking is not included</h1>
        <p className="mt-2 text-sm text-ws-muted">
          {tenantName} was registered for POS only, so stock-taking jobs, counts, reviews and
          schedules are not available in this workspace. Stock-taking is available as a paid
          add-on — ask your administrator to request it.
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <Link
            to="/app"
            className="inline-flex rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink hover:brightness-105"
          >
            Back to dashboard
          </Link>
          <a
            href={publicSiteUrl("/stock-taking")}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium text-ws-gold underline-offset-4 hover:underline"
          >
            See how stock-taking works
          </a>
        </div>
      </div>
    </div>
  );
}

function StocktakeUpgradeBanner({
  tenantId,
  canManage,
}: {
  tenantId: string;
  canManage: boolean;
}) {
  const storageKey = `brathamatu.stocktake-upgrade-banner.dismissed:${tenantId}`;
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(storageKey) === "true");

  if (dismissed) return null;

  return (
    <aside
      className="rise relative mx-4 mt-4 flex flex-col gap-3 overflow-hidden rounded-2xl border border-ws-gold/25 bg-ws-gold-soft px-5 py-4 sm:mx-6 sm:flex-row sm:items-center sm:justify-between lg:mx-8"
      aria-label="Add professional stock-taking"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-ws-gold/20 blur-3xl"
      />
      <div className="relative">
        <p className="font-semibold text-ws-text">
          Add professional stock-taking to your POS workspace.
        </p>
        <p className="mt-1 text-sm text-ws-muted">
          {canManage
            ? "Request verified stock counts, approve quotes and reconcile variances — stock-taking appears as its own module alongside Point of sale."
            : "Verified stock counts, quote approvals and variance reconciliation are available as an add-on. Ask your administrator to enable stock-taking."}
        </p>
      </div>
      <div className="relative flex shrink-0 flex-wrap items-center gap-3">
        {canManage && (
          <Link
            to="/settings"
            className="rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink hover:brightness-105"
          >
            Request stock-taking
          </Link>
        )}
        <a
          href={publicSiteUrl("/stock-taking")}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-ws-gold underline-offset-4 hover:underline"
        >
          See how stock-taking works
        </a>
        <button
          type="button"
          aria-label="Dismiss stock-taking recommendation"
          className="rounded-full px-3 py-1.5 text-sm text-ws-muted hover:bg-ws-raised hover:text-ws-text"
          onClick={() => {
            localStorage.setItem(storageKey, "true");
            setDismissed(true);
          }}
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}

function PosUpgradeBanner({ tenantId }: { tenantId: string }) {
  const storageKey = `brathamatu.pos-upgrade-banner.dismissed:${tenantId}`;
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(storageKey) === "true");

  if (dismissed) return null;

  return (
    <aside
      className="rise relative mx-4 mt-4 flex flex-col gap-3 overflow-hidden rounded-2xl border border-ws-gold/25 bg-ws-gold-soft px-5 py-4 sm:mx-6 sm:flex-row sm:items-center sm:justify-between lg:mx-8"
      aria-label="BrathaMatu POS upgrade"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -left-10 -top-16 h-40 w-40 rounded-full bg-ws-gold/20 blur-3xl"
      />
      <div className="relative">
        <p className="font-semibold text-ws-text">
          Bring sales, inventory and stock-taking together with BrathaMatu POS.
        </p>
        <p className="mt-1 text-sm text-ws-muted">
          Get real-time sales and stock visibility, connected records and a smoother path to
          professional stock-taking.
        </p>
      </div>
      <div className="relative flex shrink-0 flex-wrap items-center gap-3">
        <Link
          to="/settings"
          className="rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink hover:brightness-105"
        >
          Upgrade to BrathaMatu POS
        </Link>
        <a
          href={publicSiteUrl("/brathamatu-pos")}
          target="_blank"
          rel="noreferrer"
          className="text-sm font-medium text-ws-gold underline-offset-4 hover:underline"
        >
          See POS and stock-taking benefits
        </a>
        <button
          type="button"
          aria-label="Dismiss upgrade recommendation"
          className="rounded-full px-3 py-1.5 text-sm text-ws-muted hover:bg-ws-raised hover:text-ws-text"
          onClick={() => {
            localStorage.setItem(storageKey, "true");
            setDismissed(true);
          }}
        >
          Dismiss
        </button>
      </div>
    </aside>
  );
}

/* ------------------------------------------------------------------ */

const COLLAPSE_KEY = "brathamatu.sidebar.collapsed";

export function AppShell({
  children,
  immersive = false,
}: {
  children: ReactNode;
  immersive?: boolean;
}) {
  const {
    data: sessionUser,
    isLoading: sessionLoading,
    isError: sessionError,
    error: sessionErrorValue,
  } = useCurrentUser();
  const {
    user,
    sections,
    isPlatform,
    isWorker,
    isAgent,
    currentTenant,
    hasStocktakingModule,
    hasPosModule,
  } = useNavigation();
  const logout = useLogout();
  const switchTenant = useSwitchTenant();
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const notifications = useNotifications();
  const unread = notifications.data?.unread_count ?? 0;
  // Must stay above the early returns below — hooks cannot be conditional.
  const sidebarBadges = useMemo(
    () => (unread > 0 ? { "/notifications": unread } : undefined),
    [unread],
  );

  const workspaceTheme = useApplyWorkspaceTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const previousUnreadCount = useRef<number | null>(null);

  useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "true");
  }, []);
  useEffect(() => {
    if (!window.brathamatuDesktop || !notifications.data) return;
    const previousCount = previousUnreadCount.current;
    previousUnreadCount.current = unread;
    if (previousCount === null || unread <= previousCount) return;

    void window.brathamatuDesktop
      .notify({
        title: "BrathaMatu",
        body: `You have ${unread - previousCount} new notification${unread - previousCount === 1 ? "" : "s"}.`,
      })
      .catch((error: unknown) => {
        console.error("Could not display a desktop notification:", error);
      });
  }, [notifications.data, unread]);
  useEffect(() => setMobileOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A stored token is not proof of a session: when /me rejects it (expired or
  // revoked) or the session disappears mid-visit, send the user back to
  // sign-in instead of rendering the workspace chrome around an empty session —
  // the "rogue dashboard" flash.
  const sessionRejected =
    (sessionError &&
      (!(sessionErrorValue instanceof ApiError) || sessionErrorValue.status === 401)) ||
    (!sessionLoading && !sessionUser);
  useEffect(() => {
    if (sessionRejected) {
      void router.navigate({ to: "/login", replace: true });
    }
  }, [sessionRejected, router]);

  if (sessionLoading || !sessionUser) {
    return (
      <div className="ws min-h-screen">
        <PageLoader label="Loading your workspace…" />
      </div>
    );
  }

  if ((pathname === "/pos" || pathname.startsWith("/pos/")) && currentTenant && !hasPosModule) {
    return <PosWorkspaceLocked tenantName={currentTenant.name} />;
  }

  if (currentTenant && !hasStocktakingModule && isStocktakingModulePath(pathname)) {
    return <StocktakingModuleLocked tenantName={currentTenant.name} />;
  }

  const roleNames = Array.from(
    new Set(
      (user?.roles ?? [])
        .filter((role) => role.scope !== "workforce" || isWorker)
        .map((role) => role.name),
    ),
  ).slice(0, 3);
  const canManageSettings = Boolean(currentTenant && user?.permissions.includes("tenant.update"));
  const canAccessSupport = Boolean(
    user?.permissions.some(
      (permission) => permission === "support.request" || permission === "support.view",
    ),
  );
  const active = findActive(sections, pathname);
  const pageTitle = active?.item.label ?? (pathname === "/app" ? "Dashboard" : "Workspace");

  function toggleCollapsed() {
    setCollapsed((value) => {
      localStorage.setItem(COLLAPSE_KEY, String(!value));
      return !value;
    });
  }

  function signOut() {
    logout.mutate(undefined, {
      onSettled: () => router.navigate({ to: "/login" }),
    });
  }

  if (immersive) {
    return (
      <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
        <AppShellNavigationMenuContext.Provider
          value={{ isOpen: mobileOpen, open: () => setMobileOpen(true) }}
        >
          <div className="h-screen supports-[height:100dvh]:h-dvh">
            {children}
            <DialogContent
              id="app-navigation-drawer"
              className="ws-chrome !left-0 !top-0 !flex !h-[100dvh] !w-[min(320px,85vw)] !max-w-none !translate-x-0 !translate-y-0 !gap-0 !rounded-none !border-0 !bg-ws-sunken !p-0 text-ws-text shadow-ws-pop"
            >
              <DialogHeader className="sr-only">
                <DialogTitle>Main navigation</DialogTitle>
                <DialogDescription>Navigate to business, POS, and account pages.</DialogDescription>
              </DialogHeader>
              <Sidebar
                sections={sections}
                pathname={pathname}
                collapsed={false}
                mobile
                badges={sidebarBadges}
                onNavigate={() => setMobileOpen(false)}
              />
            </DialogContent>
          </div>
        </AppShellNavigationMenuContext.Provider>
      </Dialog>
    );
  }

  return (
    <AppShellNavigationMenuContext.Provider
      value={{ isOpen: mobileOpen, open: () => setMobileOpen(true) }}
    >
      <div className="ws flex min-h-screen">
        {/* Desktop sidebar */}
        <aside
          className={`ws-chrome sticky top-0 hidden h-screen shrink-0 border-r border-ws-line bg-ws-sunken/80 transition-[width] duration-300 lg:block ${
            collapsed ? "w-[76px]" : "w-[264px]"
          }`}
        >
          <Sidebar
            sections={sections}
            pathname={pathname}
            collapsed={collapsed}
            badges={sidebarBadges}
            onToggle={toggleCollapsed}
          />
        </aside>

        {/* Mobile drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-ws-bg/70 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside
              id="app-navigation-drawer"
              className="ws-chrome drawer-in absolute inset-y-0 left-0 w-[284px] max-w-[85vw] border-r border-ws-line bg-ws-sunken shadow-ws-pop"
            >
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close menu"
                className="absolute right-3 top-4 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-ws-muted hover:bg-ws-raised"
              >
                <X className="h-4 w-4" />
              </button>
              <Sidebar
                sections={sections}
                pathname={pathname}
                collapsed={false}
                mobile
                badges={sidebarBadges}
                onNavigate={() => setMobileOpen(false)}
              />
            </aside>
          </div>
        )}

        <div className="relative flex min-w-0 flex-1 flex-col">
          {/* Premium photographic backdrop — faint enough that cards and text
              stay fully readable; module images reflect the tenant's plan. */}
          <div
            className={`pointer-events-none absolute inset-0 overflow-hidden ${
              workspaceTheme === "original" ? "" : "hidden"
            }`}
            aria-hidden="true"
          >
            {hasPosModule && (
              <img
                src={posBackdropImage}
                alt=""
                className="absolute -right-40 top-40 hidden h-[46rem] w-auto max-w-none rounded-[4rem] object-cover opacity-[0.2] blur-[1px] lg:block"
              />
            )}
            {hasStocktakingModule && (
              <img
                src={stocktakingBackdropImage}
                alt=""
                className="absolute -left-40 top-[28rem] hidden h-[46rem] w-auto max-w-none rounded-[4rem] object-cover opacity-[0.2] blur-[1px] lg:block"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-ws-bg/45 via-ws-bg/60 to-ws-bg/80" />
          </div>
          <header
            className={
              workspaceTheme === "original"
                ? "ws-chrome sticky top-0 z-40 border-b border-ws-line bg-ws-bg/80 backdrop-blur-2xl"
                : "ws-topbar sticky top-0 z-40 border-b-[3px] border-ws-edge"
            }
          >
            <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-ws-line-strong text-ws-muted hover:text-ws-text lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div key={pathname} className="page-enter min-w-0 flex-1">
                <nav
                  aria-label="Breadcrumb"
                  className="hidden items-center gap-1.5 text-[11px] text-ws-faint sm:flex"
                >
                  <span>
                    {isPlatform
                      ? "BrathaMatu operations"
                      : currentTenant
                        ? currentTenant.name
                        : "Workspace"}
                  </span>
                  {active && (
                    <>
                      <span aria-hidden>/</span>
                      <span>{active.section.label}</span>
                    </>
                  )}
                </nav>
                <p className="truncate text-[15px] font-semibold text-ws-text">{pageTitle}</p>
              </div>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="hidden h-10 w-64 items-center gap-2.5 rounded-full border border-ws-line-strong bg-ws-surface px-4 text-sm text-ws-faint transition-colors hover:border-ws-info/40 hover:text-ws-muted md:flex"
              >
                <Search className="h-4 w-4" />
                <span className="flex-1 text-left">Search here…</span>
                <kbd className="rounded-md border border-ws-line-strong px-1.5 text-[10px]">
                  Ctrl K
                </kbd>
              </button>

              {currentTenant && (
                <div className="hidden w-36 md:block lg:w-44 xl:w-52">
                  <BranchSwitcher />
                </div>
              )}

              {((user?.tenants.length ?? 0) > 1 ||
                ((user?.tenants.length ?? 0) > 0 && !currentTenant)) && (
                <label className="hidden items-center xl:flex">
                  <span className="sr-only">Active business</span>
                  <select
                    aria-label="Active business"
                    className="h-10 max-w-52 truncate rounded-full border border-ws-line-strong !bg-ws-surface px-4 text-sm text-ws-text outline-none hover:border-ws-info/40 focus:border-ws-info/60"
                    value={currentTenant?.id ?? ""}
                    onChange={(event) => {
                      switchTenant.mutate(event.target.value);
                      router.navigate({ to: "/app" });
                    }}
                  >
                    {user?.tenants.map((tenant) => (
                      <option key={tenant.id} value={tenant.id}>
                        {tenant.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {currentTenant && (
                <span className="hidden 2xl:inline-flex">
                  <Badge
                    tone={currentTenant.operating_mode === "brathamatu_pos" ? "green" : "gray"}
                  >
                    {formatOperatingMode(currentTenant.operating_mode)}
                  </Badge>
                </span>
              )}

              <HeaderConnectionStatus />

              <div className="flex items-center gap-1.5 rounded-full border border-ws-line-strong bg-ws-surface p-1">
                {hasPosModule && !isPlatform && (
                  <Link
                    to="/pos/terminal"
                    aria-label="Point of sale"
                    title="Point of sale"
                    className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-ws-muted transition hover:bg-ws-raised hover:text-ws-text"
                  >
                    <Store className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden text-xs font-semibold xl:inline">POS</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  aria-label="Search pages"
                  className="flex h-8 w-8 items-center justify-center rounded-full text-ws-muted hover:bg-ws-raised hover:text-ws-text md:hidden"
                >
                  <Search className="h-4 w-4" />
                </button>
                <Link
                  to="/notifications"
                  aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full transition hover:bg-ws-raised ${
                    unread > 0 ? "text-red-500" : "text-ws-muted hover:text-ws-text"
                  }`}
                >
                  <Bell className="h-4 w-4" />
                  {unread > 0 && (
                    <span className="badge-pulse absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow-ws-glow">
                      {unread > 99 ? "99+" : unread}
                    </span>
                  )}
                </Link>
                <ModuleGuide />
                {canAccessSupport && (
                  <Link
                    to="/support"
                    aria-label="Help and support"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-ws-muted hover:bg-ws-raised hover:text-ws-text"
                  >
                    <CircleHelp className="h-4 w-4" />
                  </Link>
                )}
              </div>

              {user && (
                <ProfileMenu
                  name={user.name}
                  email={user.email}
                  roles={roleNames}
                  canManageSettings={canManageSettings}
                  canAccessSupport={canAccessSupport}
                  onSignOut={signOut}
                  signingOut={logout.isPending}
                />
              )}
            </div>
          </header>

          {currentTenant && !hasStocktakingModule && (
            <StocktakeUpgradeBanner
              key={`stocktake-${currentTenant.id}`}
              tenantId={currentTenant.id}
              canManage={canManageSettings}
            />
          )}

          {canManageSettings && currentTenant && !hasPosModule && (
            <PosUpgradeBanner key={currentTenant.id} tenantId={currentTenant.id} />
          )}

          <main className="relative flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <div
              key={pathname}
              className="page-enter mx-auto w-full max-w-[1440px]"
            >
              {children}
            </div>
            <footer className="mx-auto mt-10 w-full max-w-[1440px] border-t border-ws-line pt-4 text-center text-[11px] tracking-wide text-ws-faint">
              Powered by BrathaMatu Technologies
            </footer>
          </main>
        </div>

        {searchOpen && <CommandSearch sections={sections} onClose={() => setSearchOpen(false)} />}

        {canManageSettings && currentTenant && pathname !== "/business/onboarding" && (
          <SetupAssistant key={currentTenant.id} tenantId={currentTenant.id} />
        )}
      </div>
    </AppShellNavigationMenuContext.Provider>
  );
}
