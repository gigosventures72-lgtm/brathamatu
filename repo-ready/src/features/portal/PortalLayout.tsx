import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import {
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageSearch,
  Receipt,
  Truck,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Alert, Button, PageLoader } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser, useLogout } from "../../lib/auth/hooks";
import { usePortalOverview } from "../../lib/portal/hooks";

interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
}

const CUSTOMER_NAV: NavItem[] = [
  { to: "/portal", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { to: "/portal/shop", label: "Shop", icon: <PackageSearch className="h-4 w-4" /> },
  { to: "/portal/statement", label: "Statement", icon: <FileText className="h-4 w-4" /> },
  { to: "/portal/receipts", label: "Receipts", icon: <Receipt className="h-4 w-4" /> },
];

const SUPPLIER_NAV: NavItem[] = [
  { to: "/portal", label: "Dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
  { to: "/portal/orders", label: "Orders", icon: <Truck className="h-4 w-4" /> },
  { to: "/portal/receipts", label: "Receipts", icon: <Receipt className="h-4 w-4" /> },
];

/**
 * Chrome for customer/supplier portal pages — sidebar navigation on desktop,
 * slide-over drawer on mobile. Nav items depend on the portal subject type.
 */
export function PortalLayout({ children }: { children: ReactNode }) {
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const overview = usePortalOverview(tenantId ?? null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const router = useRouter();
  const logout = useLogout();

  function signOut() {
    logout.mutate(undefined, { onSettled: () => router.navigate({ to: "/login" }) });
  }

  if (userLoading || overview.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ws-bg">
        <PageLoader label="Loading your portal…" />
      </div>
    );
  }

  if (overview.isError || !overview.data) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Alert kind="error">
          {overview.error instanceof ApiError
            ? overview.error.message
            : "Your portal account is not linked yet. Ask the business to enable portal access for you."}
        </Alert>
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={signOut} loading={logout.isPending}>
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </div>
    );
  }

  const navItems = overview.data.type === "customer" ? CUSTOMER_NAV : SUPPLIER_NAV;
  const tenantName = overview.data.tenant.name;
  const subjectName =
    overview.data.type === "customer" ? overview.data.customer.name : overview.data.supplier.name;

  const nav = (
    <nav className="flex flex-col gap-1" aria-label="Portal">
      {navItems.map((item) => {
        const active =
          item.to === "/portal" ? pathname === "/portal" : pathname.startsWith(item.to);
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={() => setMobileNavOpen(false)}
            className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
              active
                ? "bg-ws-gold-soft text-ws-gold"
                : "text-ws-muted hover:bg-ws-raised hover:text-ws-text"
            }`}
          >
            {item.icon}
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-ws-bg">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-ws-line bg-ws-bg lg:flex">
        <div className="flex items-center gap-2.5 border-b border-ws-line px-5 py-4">
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ws-gold-soft">
            <span className="absolute inset-x-1.5 top-1.5 h-[2px] rounded-full bg-ws-gold" />
            <span className="absolute inset-x-1.5 top-[11px] h-[2px] rounded-full bg-ws-gold/70" />
            <span className="absolute left-1.5 top-[16px] h-[2px] w-2.5 rounded-full bg-ws-gold/45" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-ws-text">{tenantName}</p>
            <p className="text-[11px] text-ws-faint">
              {overview.data.type === "customer" ? "Customer portal" : "Supplier portal"}
            </p>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">{nav}</div>
        <div className="border-t border-ws-line px-4 py-4">
          <p className="truncate px-1 text-sm font-medium text-ws-text">{subjectName}</p>
          <p className="truncate px-1 text-xs text-ws-faint">{user?.name}</p>
          <Button
            variant="secondary"
            className="mt-3 w-full justify-start"
            onClick={signOut}
            loading={logout.isPending}
          >
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
          <p className="mt-3 px-1 text-[10px] text-ws-faint">Powered by BrathaMatu Technologies</p>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col bg-ws-bg shadow-xl">
            <div className="flex items-center justify-between border-b border-ws-line px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-ws-text">
                  {tenantName}
                </p>
                <p className="text-[11px] text-ws-faint">
                  {overview.data.type === "customer" ? "Customer portal" : "Supplier portal"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="rounded-lg p-2 text-ws-muted hover:bg-ws-raised"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-4">{nav}</div>
            <div className="border-t border-ws-line px-4 py-4">
              <Button
                variant="secondary"
                className="w-full justify-start"
                onClick={signOut}
                loading={logout.isPending}
              >
                <LogOut className="h-4 w-4" /> Sign out
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-ws-line bg-ws-bg/90 px-4 backdrop-blur lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="rounded-lg p-2 text-ws-muted hover:bg-ws-raised"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-ws-text">
                {tenantName}
              </p>
              <p className="truncate text-[11px] text-ws-faint">{subjectName}</p>
            </div>
          </div>
          <span className="rounded-full bg-ws-sunken px-3 py-1 text-xs font-medium text-ws-muted">
            {user?.name}
          </span>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
