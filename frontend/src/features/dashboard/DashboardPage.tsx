import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ClipboardCheck,
  Coins,
  CreditCard,
  LifeBuoy,
  MailPlus,
  MapPin,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Store,
  Tags,
  Truck,
  User,
  Users,
} from "lucide-react";
import { Alert, Badge, EmptyState, PageHeader, PageLoader, StatCard } from "../../components/ui";
import {
  useCurrentUser,
  useDashboard,
  useTenantOnboarding,
  useUpdateTenantOnboarding,
} from "../../lib/auth/hooks";
import { TENANT_STOCKTAKE_VIEW_PERMISSIONS } from "../../lib/auth/permissions";
import { useAnalytics } from "../../lib/reporting/hooks";
import { useTenantStocktakeJobs } from "../../lib/stocktake/hooks";
import { isPosCashier } from "../../lib/pos/contactPrivacy";
import { usePosSummary } from "../../lib/pos/hooks";
import { useInventorySummary } from "../../lib/inventory/hooks";
import { useMarketplaceSellerStatus, useSellerListings } from "../../lib/marketplace/hooks";
import { useWorkforceAssignments } from "../../lib/workforce/hooks";
import {
  formatDate,
  formatMoney,
  formatOperatingMode,
  formatStatusLabel,
} from "../../lib/formatting";
import { useState, type ReactNode } from "react";
import { StatusBadge } from "../stocktake/shared";
import { PlatformDashboard } from "./PlatformDashboard";
import { PosTradingOverview } from "./PosTradingOverview";
import {
  AnalyticsSection,
  AttentionCenter,
  JobStatusPanel,
  Panel,
  PanelLink,
  QuickActions,
  QuickBar,
  RecentJobsTable,
  type AttentionItem,
  type QuickAction,
} from "./widgets";

function ChecklistItem({ done, title, detail }: { done: boolean; title: string; detail?: string }) {
  return (
    <li className="flex gap-3">
      <span
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold ${
          done
            ? "border-ws-gold bg-ws-gold text-ws-gold-ink"
            : "border-ws-line-strong bg-ws-raised text-ws-faint"
        }`}
        aria-hidden
      >
        {done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : "•"}
      </span>
      <div>
        <p className={`text-sm font-medium ${done ? "text-ws-text" : "text-ws-muted"}`}>{title}</p>
        {detail && <p className="text-xs text-ws-faint">{detail}</p>}
      </div>
    </li>
  );
}

const primaryLink =
  "inline-flex items-center rounded-full border-b-[3px] border-ws-gold-deep bg-ws-gold px-4 py-2 text-sm font-bold text-ws-gold-ink hover:brightness-105";

const setupStepIcons: Record<string, ReactNode> = {
  "business-profile": <Store />,
  branches: <Building2 />,
  locations: <MapPin />,
  catalogue: <Tags />,
  "stocktake-readiness": <ClipboardCheck />,
  operations: <Settings />,
  "pos-first-sale": <Receipt />,
};

export function DashboardPage() {
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);
  const { data: user, isLoading } = useCurrentUser();
  const { data: dashboard } = useDashboard();
  const workspace = dashboard?.workspace ?? "onboarding";
  const tenant = dashboard?.tenant ?? null;
  const permissions = new Set(user?.permissions ?? []);
  const can = (permission: string) => permissions.has(permission);
  const canAny = (...required: string[]) => required.some(can);
  const canViewTenant = workspace === "tenant" && can("tenant.view");
  const canManageSetup = workspace === "tenant" && can("tenant.update");
  const requestedModules = tenant?.requested_modules ?? ["stocktaking"];
  const hasStocktakingModule = requestedModules.includes("stocktaking");
  const isPosTenant = tenant?.operating_mode === "brathamatu_pos";
  // POS access follows the operating-mode entitlement, so stocktake-first
  // tenants who upgraded still count as POS customers here.
  const hasPosModule = requestedModules.includes("pos") || isPosTenant;
  const posModuleFirst = requestedModules[0] === "pos";
  const canViewStocktake =
    workspace === "tenant" && hasStocktakingModule && TENANT_STOCKTAKE_VIEW_PERMISSIONS.some(can);
  const canViewPos = hasPosModule && canAny("pos.sales.create", "pos.manage");
  const canViewBranches = can("branch.view");
  const canViewCatalogue = can("catalogue.view") && !isPosCashier(user);
  const canManageTeam = can("tenant.users.manage");
  const guidedSetupSteps = [
    "business-profile",
    "branches",
    "locations",
    "catalogue",
    ...(hasStocktakingModule ? ["stocktake-readiness"] : []),
    ...(hasPosModule ? ["operations", "pos-first-sale"] : []),
  ];
  const setup = useTenantOnboarding(canViewTenant ? tenant?.id : null);
  const updateSetup = useUpdateTenantOnboarding(canManageSetup ? tenant?.id : undefined);
  const stocktakeJobs = useTenantStocktakeJobs(canViewStocktake ? tenant?.id : null, {});
  const analytics = useAnalytics(workspace === "tenant" && can("report.view") ? tenant?.id : null);
  const assignments = useWorkforceAssignments(workspace === "workforce" && can("assignment.view"));
  const posSummary = usePosSummary(canViewPos ? tenant?.id : null);
  const canViewInventory = can("inventory.view");
  const inventorySummary = useInventorySummary(canViewInventory ? tenant?.id : null);
  const marketplaceStatus = useMarketplaceSellerStatus(canViewTenant ? tenant?.id : null);
  const marketplaceActive = marketplaceStatus.data?.active ?? false;
  const sellerListings = useSellerListings(marketplaceActive ? tenant?.id : null, undefined, 1);
  const jobCount = stocktakeJobs.data?.pagination.total ?? 0;
  const setupSteps = setup.data
    ? guidedSetupSteps.flatMap((id) => setup.data.steps.filter((item) => item.id === id))
    : [];
  const completedSetupSteps = setupSteps.filter((step) => step.status === "completed").length;
  const nextSetupStep = setupSteps.find((step) => step.status === "pending") ?? null;
  const pendingRequiredSetupSteps = setupSteps.filter(
    (step) => step.required && step.status === "pending",
  );
  const stepPending = (id: string) =>
    setupSteps.some((step) => step.id === id && step.status !== "completed");
  const posSetupPending = hasPosModule && stepPending("operations");
  const stocktakeSetupPending = hasStocktakingModule && stepPending("stocktake-readiness");
  const pendingModuleLabels = [
    posSetupPending ? "POS" : null,
    stocktakeSetupPending ? "stock-taking" : null,
  ].filter(Boolean);
  const posIsNewModule = hasPosModule && !posModuleFirst;
  const stocktakeIsNewModule = hasStocktakingModule && posModuleFirst;
  const setupGuideTitle =
    pendingModuleLabels.length > 0
      ? `Finish your ${pendingModuleLabels.join(" and ")} setup`
      : "Complete your setup";
  const setupGuideDescription = posIsNewModule
    ? "BrathaMatu POS is now active on your workspace. Complete these steps to create your terminals and open the till — your stock-taking module stays exactly as it was."
    : stocktakeIsNewModule && stocktakeSetupPending
      ? "Stock-taking is now active as its own module alongside Point of sale. Complete these steps, then request your first stock-take — commission stock-takes can also run from the POS terminal."
      : stocktakeIsNewModule && posSetupPending
        ? "Stock-taking is now active alongside Point of sale. Complete these steps to finish your POS setup, then request your first stock-take — both modules stay independent."
        : "Follow these steps to prepare the modules and activities selected for your business.";
  // The guide resurfaces whenever a required step is still pending — including
  // after a module upgrade adds new required steps to a finished workspace.
  const showSetupGuide =
    canManageSetup &&
    tenant &&
    setup.data &&
    (!setup.data.finished_at || pendingRequiredSetupSteps.length > 0);

  function openSetupStep(step: (typeof setupSteps)[number]) {
    updateSetup.mutate(
      { step: step.id, action: "continue" },
      {
        onSuccess: () => window.location.assign(step.href),
      },
    );
  }

  if (isLoading) return <PageLoader label="Loading your workspace…" />;
  if (!user) return null;

  const tenantActions: QuickAction[] = [
    ...(canManageSetup
      ? [
          {
            to: "/business/onboarding",
            label: "Business setup",
            description: "Profile, branches and readiness",
            icon: <Settings />,
          },
        ]
      : []),
    ...(canViewCatalogue
      ? [
          {
            to: "/business/catalogue",
            label: "Catalogue",
            description: "Products, units and barcodes",
            icon: <Tags />,
          },
        ]
      : []),
    ...(can("inventory.view")
      ? [
          {
            to: "/business/inventory",
            label: "Inventory",
            description: "Stock levels and movements",
            icon: <Package />,
          },
        ]
      : []),
    ...(canViewStocktake
      ? [
          {
            to: "/business/stocktaking",
            label: "Stock-taking requests",
            description: "Quotes, deposits and results",
            icon: <ClipboardCheck />,
          },
        ]
      : []),
    ...(marketplaceStatus.data && (marketplaceActive || marketplaceStatus.data.enrollment)
      ? [
          {
            to: "/business/marketplace",
            label: "Marketplace",
            description: "Listings, orders and delivery setup",
            icon: <Store />,
          },
        ]
      : []),
    ...(canManageTeam
      ? [
          {
            to: "/business/team",
            label: "Team members",
            description: "Invite and manage access",
            icon: <Users />,
          },
        ]
      : []),
    ...(hasStocktakingModule && canAny("stocktake.schedule.manage", "stocktake.request.create")
      ? [
          {
            to: "/business/schedules",
            label: "Schedules",
            description: "Recurring stock-takes",
            icon: <CalendarClock />,
          },
        ]
      : []),
    ...(can("tenant.update")
      ? [
          {
            to: "/settings",
            label: "Organisation settings",
            description: "Operating mode and details",
            icon: <Store />,
          },
        ]
      : []),
    ...(can("support.request")
      ? [
          {
            to: "/support",
            label: "Contact support",
            description: "Raise and track requests",
            icon: <LifeBuoy />,
          },
        ]
      : []),
    ...(can("report.view")
      ? [
          {
            to: "/business/reports",
            label: "Reports & analytics",
            description: "Generate and export reports",
            icon: <BarChart3 />,
          },
        ]
      : []),
    ...(isPosTenant && can("pos.sales.create")
      ? [
          {
            to: "/pos/terminal",
            label: "POS terminal",
            description: "Process a sale",
            icon: <Store />,
          },
        ]
      : []),
    ...(isPosTenant && canAny("pos.sales.create", "pos.manage", "pos.refund.create")
      ? [
          {
            to: "/pos/back-office",
            label: "POS back office",
            description: "Shifts, returns and discount approvals",
            icon: <CreditCard />,
          },
        ]
      : []),
    ...(isPosTenant && canAny("pos.sales.create", "pos.manage")
      ? [
          {
            to: "/pos/customers",
            label: "Customers",
            description: "Directory, contact details and loyalty references",
            icon: <Users />,
          },
        ]
      : []),
    ...(isPosTenant && can("pos.manage")
      ? [
          {
            to: "/pos/suppliers",
            label: "Suppliers",
            description: "Supplier records and purchase contacts",
            icon: <Truck />,
          },
          {
            to: "/pos/purchases",
            label: "Purchases",
            description: "Purchase records, totals and receiving history",
            icon: <ShoppingBag />,
          },
        ]
      : []),
    ...(isPosTenant && canAny("pos.manage", "inventory.movement.create")
      ? [
          {
            to: "/pos/transfers",
            label: "Stock transfers",
            description: "Branch-to-branch transfers and receipts",
            icon: <ArrowLeftRight />,
          },
        ]
      : []),
  ];

  const assignmentList = assignments.data ?? [];
  const offered = assignmentList.filter((item) => item.status === "offered").length;
  const accepted = assignmentList.filter((item) => item.status === "accepted").length;
  const stocktakeSection = canViewStocktake ? (
    <div key="stocktake" className="grid gap-4 xl:grid-cols-[1fr_1.4fr]">
      <JobStatusPanel
        statusCounts={stocktakeJobs.data?.statusCounts ?? {}}
        total={jobCount}
        loading={stocktakeJobs.isLoading}
        to="/business/stocktaking"
      />
      <RecentJobsTable
        jobs={(stocktakeJobs.data?.jobs ?? []).slice(0, 5)}
        loading={stocktakeJobs.isLoading}
        viewAllTo="/business/stocktaking"
        jobLink={(job) => ({
          to: "/business/stocktaking/$jobId",
          params: { jobId: job.id },
        })}
      />
    </div>
  ) : null;
  const posSection = canViewPos ? (
    <PosTradingOverview
      key="pos"
      data={posSummary.data}
      isLoading={posSummary.isLoading}
      isError={posSummary.isError}
    />
  ) : null;
  // Lead with the module the tenant originally registered for.
  const primarySections = posModuleFirst
    ? [posSection, stocktakeSection]
    : [stocktakeSection, posSection];

  // Unified attention feed. POS pending approvals are intentionally excluded —
  // the trading overview's "Pending actions" panel already lists them.
  const attentionItems: AttentionItem[] = [];
  if (canViewStocktake) {
    const counts = stocktakeJobs.data?.statusCounts ?? {};
    const deposits = (counts.awaiting_deposit ?? 0) + (counts.deposit_pending_verification ?? 0);
    const quotes = (counts.awaiting_quote_acceptance ?? 0) + (counts.awaiting_balance_payment ?? 0);
    const needsInfo = counts.needs_tenant_information ?? 0;
    if (deposits > 0) {
      attentionItems.push({
        key: "stocktake-deposits",
        label: "Stock-taking deposits to pay",
        detail: "Quotes are released once the deposit is verified",
        count: deposits,
        to: "/business/stocktaking?status=awaiting_deposit,deposit_pending_verification",
        icon: <Coins />,
        tone: "warning",
      });
    }
    if (quotes > 0) {
      attentionItems.push({
        key: "stocktake-quotes",
        label: "Quotes awaiting your response",
        detail: "Accept a quote or pay the remaining balance",
        count: quotes,
        to: "/business/stocktaking?status=awaiting_quote_acceptance,awaiting_balance_payment",
        icon: <ClipboardCheck />,
        tone: "warning",
      });
    }
    if (needsInfo > 0) {
      attentionItems.push({
        key: "stocktake-info",
        label: "Stock-taking needs your input",
        detail: "The platform requested more information on your requests",
        count: needsInfo,
        to: "/business/stocktaking?status=needs_tenant_information",
        icon: <AlertTriangle />,
        tone: "danger",
      });
    }
  }
  if (marketplaceActive) {
    const openOrders = marketplaceStatus.data?.open_orders_count ?? 0;
    const listingsPending =
      (sellerListings.data?.counts?.pending_review ?? 0) +
      (sellerListings.data?.counts?.pending_payment ?? 0);
    if (openOrders > 0) {
      attentionItems.push({
        key: "marketplace-orders",
        label: "Marketplace orders to fulfil",
        detail: "Buyers are waiting on order updates and delivery",
        count: openOrders,
        to: "/business/marketplace",
        icon: <ShoppingBag />,
        tone: "warning",
      });
    }
    if (listingsPending > 0) {
      attentionItems.push({
        key: "marketplace-listings",
        label: "Listings awaiting review or payment",
        detail: "Listings go live once approved and paid for",
        count: listingsPending,
        to: "/business/marketplace",
        icon: <Tags />,
      });
    }
  }
  if (canViewInventory) {
    const stats = inventorySummary.data?.stats;
    if ((stats?.expired_batches ?? 0) > 0) {
      attentionItems.push({
        key: "inventory-expired",
        label: "Expired stock batches",
        detail: "Write off or quarantine expired batches",
        count: stats?.expired_batches ?? 0,
        to: "/business/inventory?tab=alerts",
        icon: <Package />,
        tone: "danger",
      });
    }
    if ((stats?.expiring_batches ?? 0) > 0) {
      attentionItems.push({
        key: "inventory-expiring",
        label: "Batches expiring soon",
        detail: "Plan markdowns or transfers before expiry",
        count: stats?.expiring_batches ?? 0,
        to: "/business/inventory?tab=alerts",
        icon: <CalendarClock />,
        tone: "warning",
      });
    }
  }

  const stocktakeStat = canViewStocktake ? (
    <StatCard
      key="stocktaking"
      label="Stock-taking jobs"
      value={stocktakeJobs.isLoading ? "—" : jobCount.toLocaleString("en-KE")}
      hint={
        stocktakeJobs.data
          ? `${stocktakeJobs.data.buckets.awaiting_deposit} awaiting deposit`
          : undefined
      }
      icon={<ClipboardCheck />}
      accent
      loading={stocktakeJobs.isLoading}
      to="/business/stocktaking"
    />
  ) : null;
  // Trading figures (sales today, open shifts, till access) live in the POS
  // trading overview and header action — the stat row keeps module and
  // workspace counts only, so each number appears once.
  const tenantStats: ReactNode[] = [
    ...(stocktakeStat ? [stocktakeStat] : []),
    ...(marketplaceActive
      ? [
          <StatCard
            key="marketplace"
            label="Marketplace orders"
            value={(marketplaceStatus.data?.open_orders_count ?? 0).toLocaleString("en-KE")}
            hint={`${marketplaceStatus.data?.listings_count ?? 0} live listings`}
            icon={<Store />}
            to="/business/marketplace"
          />,
        ]
      : []),
    <StatCard
      key="discounts-today"
      label="Discounts given today"
      value={formatMoney(dashboard?.stats.discounts_given_today ?? 0, "KES")}
      hint={`${dashboard?.stats.discounted_sales_today ?? 0} discounted sale${
        (dashboard?.stats.discounted_sales_today ?? 0) === 1 ? "" : "s"
      } today`}
      icon={<Coins />}
      to={hasPosModule ? "/pos/sales" : "/business/reports"}
    />,
  ];
  if (canViewCatalogue) {
    tenantStats.push(
      <StatCard
        key="catalogue"
        label="Catalogue products"
        value={dashboard?.stats.catalogue_products.toLocaleString("en-KE") ?? "—"}
        hint={canViewBranches ? `${dashboard?.stats.branches ?? 0} branches configured` : undefined}
        icon={<Tags />}
        to="/business/catalogue"
      />,
    );
  }
  if (canManageTeam) {
    tenantStats.push(
      <StatCard
        key="team"
        label="Team members"
        value={dashboard?.stats.tenant_members.toLocaleString("en-KE") ?? "—"}
        hint={`${dashboard?.stats.pending_invitations ?? 0} pending invitations`}
        icon={<Users />}
        to="/business/team"
      />,
    );
  }
  if (canViewTenant && tenant) {
    tenantStats.push(
      <StatCard
        key="operating-mode"
        label="Operating mode"
        value={
          <span className="text-lg">{formatOperatingMode(tenant?.operating_mode ?? "manual")}</span>
        }
        hint={
          tenant?.status === "active" ? "Tenant approved" : formatStatusLabel(tenant?.status ?? "")
        }
        icon={<Store />}
        to="/settings"
      />,
    );
  }

  const tenantDashboardDescription = [
    hasStocktakingModule ? "stock-taking readiness" : null,
    isPosTenant ? "POS sales" : hasPosModule ? "POS setup" : null,
    "team overview",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          workspace === "platform"
            ? "BrathaMatu operations"
            : workspace === "tenant"
              ? (tenant?.name ?? "Your business")
              : workspace === "workforce"
                ? "Workforce"
                : "Getting started"
        }
        title={`Welcome, ${user.name.split(" ")[0]}`}
        description={
          workspace === "platform"
            ? "BrathaMatu platform operations — tenant pipeline, audits and marketplace oversight."
            : workspace === "tenant"
              ? `${tenant?.name ?? "Your business"} — ${tenantDashboardDescription}.`
              : workspace === "workforce"
                ? "Your stock-taking workforce workspace."
                : "Finish setting up your organisation to commission stock-taking work."
        }
        actions={
          workspace === "onboarding" ? (
            <Link to="/onboarding" className={primaryLink}>
              Create organisation
            </Link>
          ) : workspace === "tenant" && hasStocktakingModule && can("stocktake.request.create") ? (
            <Link to="/business/stocktaking/new" className={primaryLink}>
              New stock-take request
            </Link>
          ) : workspace === "tenant" && canViewPos ? (
            <Link to="/pos/terminal" className={primaryLink}>
              Open POS terminal
            </Link>
          ) : undefined
        }
      />

      {!dashboard?.onboarding.email_verified && (
        <Alert kind="info">
          Your email is not verified yet.{" "}
          <Link to="/verify" className="font-medium underline">
            Verify it now
          </Link>{" "}
          to unlock payment and job approval flows in later phases.
        </Alert>
      )}

      {canViewTenant && tenant && setup.isError && (
        <Alert kind="error">
          Your setup guide could not be loaded. Refresh the page to try again.
        </Alert>
      )}

      {workspace === "tenant" && tenantActions.length > 0 && <QuickBar actions={tenantActions} />}

      {showSetupGuide && (
        <section className="ws-card overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 sm:px-5">
            <button
              type="button"
              onClick={() => setSetupGuideOpen((open) => !open)}
              aria-expanded={setupGuideOpen}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ws-gold-soft text-ws-gold"
                aria-hidden
              >
                <ClipboardCheck className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ws-text">
                  {setupGuideTitle}
                </span>
                <span className="block truncate text-xs text-ws-muted">
                  {completedSetupSteps} of {guidedSetupSteps.length} steps complete
                  {nextSetupStep ? ` · next: ${nextSetupStep.title}` : ""}
                </span>
              </span>
              <span className="hidden w-44 shrink-0 gap-1 md:flex" aria-hidden>
                {setupSteps.map((step) => (
                  <span
                    key={step.id}
                    className={`h-1 flex-1 rounded-full transition-colors ${
                      step.status === "completed" ? "bg-ws-gold" : "bg-ws-raised"
                    }`}
                  />
                ))}
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-ws-muted transition-transform ${
                  setupGuideOpen ? "rotate-180" : ""
                }`}
                aria-hidden
              />
            </button>
            {nextSetupStep && (
              <button
                type="button"
                disabled={updateSetup.isPending}
                onClick={() => openSetupStep(nextSetupStep)}
                className={primaryLink}
              >
                Continue
              </button>
            )}
          </div>

          {setupGuideOpen && (
            <div className="border-t border-ws-line px-4 pb-5 pt-4 sm:px-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0 flex-1 text-xs text-ws-muted">{setupGuideDescription}</p>
                <Link
                  to="/business/onboarding"
                  className="shrink-0 text-sm font-medium text-ws-gold underline-offset-4 hover:underline"
                >
                  Open full setup guide
                </Link>
              </div>
              <div
                className="mb-4 flex gap-1.5"
                role="progressbar"
                aria-label="Setup progress"
                aria-valuemin={0}
                aria-valuemax={guidedSetupSteps.length}
                aria-valuenow={completedSetupSteps}
              >
                {setupSteps.map((step) => (
                  <span
                    key={step.id}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${
                      step.status === "completed" ? "bg-ws-gold" : "bg-ws-raised"
                    }`}
                  />
                ))}
              </div>
              <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {setupSteps.map((step) => {
                  const done = step.status === "completed";
                  const isNext = step.id === nextSetupStep?.id;
                  return (
                    <li key={step.id}>
                      <button
                        type="button"
                        disabled={updateSetup.isPending}
                        onClick={() => openSetupStep(step)}
                        className={`flex h-full w-full items-start gap-3 rounded-xl border p-3 text-left transition-all hover:-translate-y-0.5 disabled:opacity-60 ${
                          isNext
                            ? "border-ws-info bg-ws-info-soft"
                            : "border-ws-line bg-ws-sunken hover:border-ws-gold hover:bg-ws-raised"
                        }`}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl [&_svg]:h-4 [&_svg]:w-4 ${
                            done
                              ? "bg-ws-gold-soft text-ws-gold"
                              : isNext
                                ? "bg-ws-info-soft text-ws-info"
                                : "bg-ws-raised text-ws-faint"
                          }`}
                          aria-hidden
                        >
                          {done ? (
                            <Check className="h-4 w-4" strokeWidth={3} />
                          ) : (
                            (setupStepIcons[step.id] ?? <ClipboardCheck />)
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-medium text-ws-text">{step.title}</span>
                            {isNext && (
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-ws-info">
                                Up next
                              </span>
                            )}
                          </span>
                          <span className="mt-1 block text-xs text-ws-faint">
                            {done
                              ? "Complete · review"
                              : isNext
                                ? "Continue this step"
                                : `${step.required ? "Required" : "Optional"} · not started`}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              {updateSetup.isError && (
                <div className="mt-4">
                  <Alert kind="error">Your setup step could not be opened. Please try again.</Alert>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {workspace === "onboarding" && (
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <Panel
            title="Start your stock-taking account"
            description="Four steps to your first verified count"
          >
            <ol className="grid gap-3 sm:grid-cols-2">
              {[
                "Create your organisation profile and operating mode.",
                "Add branches, warehouses and stock locations.",
                "Upload your catalogue and confirm it is accurate.",
                "Request a stock take or set up a recurring schedule.",
              ].map((text, index) => (
                <li
                  key={text}
                  className="flex gap-3 rounded-xl border border-ws-line bg-ws-sunken p-3 text-sm font-medium text-ws-muted"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ws-gold-soft text-xs font-semibold text-ws-gold">
                    {index + 1}
                  </span>
                  {text}
                </li>
              ))}
            </ol>
            <div className="mt-5">
              <Link to="/onboarding" className={primaryLink}>
                Create organisation
              </Link>
            </div>
          </Panel>
          <Panel title="Not a business account?">
            <p className="text-sm text-ws-muted">
              Stock takers apply through the workforce programme. Once your profile is verified,
              BrathaMatu sends assignment offers to your workspace.
            </p>
            <div className="mt-4">
              <PanelLink to="/workforce/profile">Open workforce profile</PanelLink>
            </div>
          </Panel>
        </div>
      )}

      {workspace === "platform" && <PlatformDashboard />}

      {workspace === "tenant" && tenant && (
        <>
          {tenantStats.length > 0 && (
            <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">{tenantStats}</div>
          )}

          <AttentionCenter
            items={attentionItems}
            loading={
              stocktakeJobs.isLoading || inventorySummary.isLoading || marketplaceStatus.isLoading
            }
          />

          {primarySections}

          {can("report.view") && (
            <section aria-labelledby="business-analytics" className="space-y-4">
              <h2
                id="business-analytics"
                className="font-display text-lg font-bold tracking-tight text-ws-text"
              >
                Business analytics
              </h2>
              <AnalyticsSection query={analytics} reportsTo="/business/reports" />
            </section>
          )}

          {canViewTenant && (
            <Panel
              title={hasStocktakingModule ? "Stock-taking readiness" : "Business readiness"}
              actions={
                <Badge tone={dashboard?.onboarding.email_verified ? "green" : "amber"}>
                  {dashboard?.onboarding.email_verified
                    ? "Account verified"
                    : "Verification needed"}
                </Badge>
              }
            >
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <ChecklistItem
                  done
                  title="Organisation created"
                  detail={`${tenant.name} · ${tenant.status}`}
                />
                <ChecklistItem
                  done={dashboard?.onboarding.email_verified ?? false}
                  title="Email verified"
                />
                {canViewBranches && (
                  <ChecklistItem
                    done={(dashboard?.stats.branches ?? 0) > 0}
                    title="Branches and locations"
                    detail={
                      (dashboard?.stats.branches ?? 0) > 0
                        ? `${dashboard?.stats.branches} branches configured`
                        : "Add at least one counting site"
                    }
                  />
                )}
                {canViewCatalogue && (
                  <ChecklistItem
                    done={dashboard?.onboarding.catalogue_ready ?? false}
                    title="Catalogue products"
                    detail={
                      dashboard?.onboarding.catalogue_ready
                        ? `${dashboard?.stats.catalogue_products ?? 0} active products available`
                        : "Add or import active products; declarations are request-specific"
                    }
                  />
                )}
                {canViewStocktake && (
                  <ChecklistItem
                    done={jobCount > 0}
                    title="First stock-taking request"
                    detail={
                      jobCount > 0
                        ? `${jobCount} request${jobCount === 1 ? "" : "s"} created — track quotes and deposits`
                        : "Create a request to receive a provisional estimate and deposit"
                    }
                  />
                )}
              </ul>
              <div className="mt-5 border-t border-ws-line pt-4">
                <p className="mb-2 text-xs text-ws-faint">Your role here</p>
                {dashboard?.tenant_roles.length ? (
                  <div className="flex flex-wrap gap-2">
                    {dashboard.tenant_roles.map((role) => (
                      <Badge key={role} tone="green">
                        {role.replaceAll("-", " ")}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="No tenant role assigned"
                    description="Ask a business owner to assign your access."
                  />
                )}
              </div>
            </Panel>
          )}
        </>
      )}

      {workspace === "workforce" && (
        <>
          <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="Assignment offers"
              value={can("assignment.view") ? offered : "—"}
              hint={
                can("assignment.view")
                  ? "Waiting for your response"
                  : "Available after verification"
              }
              icon={<MailPlus />}
              accent
              loading={assignments.isLoading}
              to="/workforce/assignments"
            />
            <StatCard
              label="Accepted assignments"
              value={can("assignment.view") ? accepted : "—"}
              hint="Jobs you have committed to"
              icon={<Briefcase />}
              loading={assignments.isLoading}
              to="/workforce/assignments"
            />
            <StatCard
              label="Workforce roles"
              value={
                <span className="text-lg capitalize">
                  {dashboard?.worker_roles.map((role) => role.replaceAll("-", " ")).join(", ") ||
                    "—"}
                </span>
              }
              icon={<User />}
              to="/workforce/profile"
            />
            <StatCard
              label="Email verification"
              value={
                <span className="text-lg">
                  {dashboard?.onboarding.email_verified ? "Verified" : "Pending"}
                </span>
              }
              icon={<Check />}
              to="/profile"
            />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
            <Panel
              title="My assignments"
              description="Offers and accepted stock-taking jobs"
              actions={
                can("assignment.view") ? (
                  <PanelLink to="/workforce/assignments">View all</PanelLink>
                ) : undefined
              }
            >
              {!can("assignment.view") ? (
                <EmptyState
                  title="Assignments unlock after verification"
                  description="Assignment offers and earnings appear after your workforce profile is verified and required training is complete."
                />
              ) : assignmentList.length === 0 ? (
                <EmptyState title="No assignments yet" description="New offers will appear here." />
              ) : (
                <ul className="divide-y divide-ws-line">
                  {assignmentList.slice(0, 6).map((assignment) => (
                    <li
                      key={assignment.id}
                      className="flex items-center justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ws-text">
                          {assignment.job?.title ?? "Stock-taking job"}
                        </p>
                        <p className="truncate text-xs text-ws-faint">
                          {[
                            assignment.job?.reference,
                            assignment.job?.tenant,
                            assignment.job?.deadline_at
                              ? `Due ${formatDate(assignment.job.deadline_at)}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <StatusBadge status={assignment.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <QuickActions
              title="Shortcuts"
              actions={[
                {
                  to: "/workforce/profile",
                  label: "Workforce profile",
                  description: "Skills, areas and availability",
                  icon: <User />,
                },
                ...(can("assignment.view")
                  ? [
                      {
                        to: "/workforce/assignments",
                        label: "Assignment offers",
                        description: "Accept or decline jobs",
                        icon: <Briefcase />,
                      },
                    ]
                  : []),
                ...(can("earnings.view")
                  ? [
                      {
                        to: "/workforce/earnings",
                        label: "Earnings",
                        description: "Payouts and statements",
                        icon: <Coins />,
                      },
                    ]
                  : []),
                {
                  to: "/support",
                  label: "Support",
                  description: "Get help with a job",
                  icon: <LifeBuoy />,
                },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
