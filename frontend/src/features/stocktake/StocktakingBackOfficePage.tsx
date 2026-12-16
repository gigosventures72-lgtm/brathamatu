import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FilePlus2,
  PackageSearch,
  Settings,
  UserCheck,
} from "lucide-react";
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  IconTile,
  PageHeader,
  PageLoader,
  StatCard,
} from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { TENANT_STOCKTAKE_VIEW_PERMISSIONS } from "../../lib/auth/permissions";
import { useTenantStocktakeJobs } from "../../lib/stocktake/hooks";

// Mirrors the permission gates used by each workspace page and the former
// sidebar entries, so the directory only ever shows reachable tools.
const OPS_VIEW_PERMISSIONS = [
  "stocktake.request.create",
  "stocktake.quote.view",
  "stocktake.results.review",
  "finance.invoice.view",
  "report.view",
];

const COUNT_VIEW_PERMISSIONS = [
  "stocktake.count.view",
  "stocktake.count.recount.request",
  "stocktake.results.review",
  "report.view",
];

const REVIEW_PERMISSIONS = [
  "stocktake.results.review",
  "stocktake.results.accept",
  "stocktake.dispute.create",
  "stocktake.count.recount.request",
];

const SCHEDULE_PERMISSIONS = ["stocktake.schedule.manage", "stocktake.request.create"];

const CONFIG_PERMISSIONS = [
  "stocktake.schedule.manage",
  "stocktake.request.create",
  "tenant.update",
];

const POS_STOCKTAKE_PERMISSIONS = ["pos.manage", "stocktake.request.create"];

interface ToolLink {
  to: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  anyPermission?: string[];
}

const TOOL_LINKS: ToolLink[] = [
  {
    to: "/business/stocktaking",
    icon: <ClipboardCheck />,
    title: "Stock-taking jobs",
    description: "Every request — deposits, quotes, balances and job status.",
    anyPermission: TENANT_STOCKTAKE_VIEW_PERMISSIONS,
  },
  {
    to: "/business/stocktaking/new",
    icon: <FilePlus2 />,
    title: "New stocktake request",
    description: "Request a count — choose scope, method and priority.",
    anyPermission: ["stocktake.request.create"],
  },
  {
    to: "/business/stocktaking/assignments",
    icon: <UserCheck />,
    title: "Assignments",
    description: "Worker assignment, acceptance and field progress per job.",
    anyPermission: OPS_VIEW_PERMISSIONS,
  },
  {
    to: "/business/stocktaking/counts",
    icon: <PackageSearch />,
    title: "Physical counts",
    description: "Submitted counts, quality review and recount requests.",
    anyPermission: COUNT_VIEW_PERMISSIONS,
  },
  {
    to: "/business/stocktaking/reviews",
    icon: <ClipboardList />,
    title: "Reviews & approvals",
    description: "Tenant review of results, corrections, disputes and acceptance.",
    anyPermission: REVIEW_PERMISSIONS,
  },
  {
    to: "/business/schedules",
    icon: <CalendarClock />,
    title: "Schedules",
    description: "Recurring stock-take schedules that generate jobs automatically.",
    anyPermission: SCHEDULE_PERMISSIONS,
  },
  {
    to: "/business/stocktaking/configuration",
    icon: <Settings />,
    title: "Configuration",
    description: "Schedules, catalogue readiness, devices and module access.",
    anyPermission: CONFIG_PERMISSIONS,
  },
  {
    to: "/pos/stocktake",
    icon: <ClipboardCheck />,
    title: "Commission stock-take",
    description: "Till-integrated stock counts scoped to the POS catalogue.",
    anyPermission: POS_STOCKTAKE_PERMISSIONS,
  },
];

// Highest-frequency workspaces pinned to the top of the quick-access rail.
const QUICK_LINK_DESTINATIONS = [
  "/business/stocktaking",
  "/business/stocktaking/new",
  "/business/stocktaking/assignments",
  "/business/stocktaking/counts",
  "/business/stocktaking/reviews",
  "/business/schedules",
  "/business/stocktaking/configuration",
  "/pos/stocktake",
];

const BACK_OFFICE_TITLE = "Stocktaking Back Office";
const BACK_OFFICE_SUBTITLE =
  "Run the whole stock-taking operation — jobs pipeline, assignments, counts, reviews and configuration in one place.";

export function StocktakingBackOfficePage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const hasPosModule =
    user?.current_tenant?.operating_mode === "brathamatu_pos" ||
    (user?.current_tenant?.requested_modules.includes("pos") ?? false);

  const canViewJobs = TENANT_STOCKTAKE_VIEW_PERMISSIONS.some((permission) =>
    permissions.includes(permission),
  );
  const jobsQuery = useTenantStocktakeJobs(canViewJobs ? tenantId : undefined);

  if (isLoading) return <PageLoader label="Loading back office…" />;
  if (!tenantId) {
    return (
      <Alert kind="error">Select a business before opening the stocktaking back office.</Alert>
    );
  }

  const visibleTools = TOOL_LINKS.filter((tool) => {
    if (tool.to === "/pos/stocktake" && !hasPosModule) return false;
    return (
      !tool.anyPermission ||
      tool.anyPermission.some((permission) => permissions.includes(permission))
    );
  });
  const quickOrder = new Map(QUICK_LINK_DESTINATIONS.map((to, index) => [to, index]));
  const quickLinks = [...visibleTools].sort(
    (a, b) => (quickOrder.get(a.to) ?? 999) - (quickOrder.get(b.to) ?? 999),
  );

  const buckets = jobsQuery.data?.buckets;
  const pipeline = [
    {
      label: "New requests",
      value: buckets?.new_requests ?? 0,
      hint: "Submitted, awaiting review",
      to: "/business/stocktaking?status=submitted,under_review,needs_tenant_information",
    },
    {
      label: "Quotes pending",
      value: buckets?.quotes_pending ?? 0,
      hint: "Awaiting your acceptance",
      to: "/business/stocktaking?status=awaiting_quote_acceptance,quote_issued",
    },
    {
      label: "Ready to execute",
      value: buckets?.ready_to_execute ?? 0,
      hint: "Approved and payable",
      to: "/business/stocktaking?status=approved_for_execution,awaiting_balance_payment",
    },
    {
      label: "Active jobs",
      value: buckets?.active_jobs ?? buckets?.active ?? 0,
      hint: "Scheduled or counting now",
      to: "/business/stocktaking?status=approved_for_execution,awaiting_assignment,assigned,awaiting_worker_acceptance,scheduled,in_progress,paused,count_submitted,quality_review,recount_required",
    },
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Stocktaking"
        title={BACK_OFFICE_TITLE}
        description={BACK_OFFICE_SUBTITLE}
        actions={
          permissions.includes("stocktake.request.create") ? (
            <Link
              to="/business/stocktaking/new"
              className="inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              New stocktake request
            </Link>
          ) : undefined
        }
      />

      {canViewJobs && (
        <section className="space-y-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ws-text">Pipeline at a glance</h2>
            <p className="mt-0.5 text-xs text-ws-muted">
              Live job counts across the stock-taking workflow.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {pipeline.map((item) => (
              <StatCard
                key={item.label}
                label={item.label}
                value={jobsQuery.data ? item.value.toLocaleString() : "—"}
                hint={item.hint}
                icon={<ClipboardCheck />}
                loading={jobsQuery.isLoading}
                to={item.to}
              />
            ))}
          </div>
        </section>
      )}

      {canViewJobs &&
        (buckets?.under_review ?? 0) + (buckets?.quotes_pending ?? 0) > 0 && (
          <section className="grid gap-4 lg:grid-cols-2">
            {(buckets?.under_review ?? 0) > 0 && (
              <Card
                title="Jobs under platform review"
                description="BrathaMatu is reviewing counts or preparing your quote."
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-ws-muted">
                    {(buckets?.under_review ?? 0).toLocaleString()} job
                    {(buckets?.under_review ?? 0) === 1 ? "" : "s"} in review or quoting.
                  </p>
                  <Badge tone="amber">{buckets?.under_review}</Badge>
                </div>
                <Link
                  to="/business/stocktaking"
                  search={{ status: "submitted,under_review,needs_tenant_information,quote_issued" }}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ws-info hover:underline"
                >
                  View pipeline
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Card>
            )}
            {(buckets?.quotes_pending ?? 0) > 0 && (
              <Card
                title="Quotes awaiting your decision"
                description="Review the quote and accept or decline before the balance falls due."
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-ws-muted">
                    {(buckets?.quotes_pending ?? 0).toLocaleString()} quote
                    {(buckets?.quotes_pending ?? 0) === 1 ? "" : "s"} waiting on you.
                  </p>
                  <Badge tone="blue">{buckets?.quotes_pending}</Badge>
                </div>
                <Link
                  to="/business/stocktaking"
                  search={{ status: "awaiting_quote_acceptance,quote_issued" }}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ws-info hover:underline"
                >
                  Review quotes
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Card>
            )}
          </section>
        )}

      {quickLinks.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ws-text">Quick access</h2>
            <p className="mt-0.5 text-xs text-ws-muted">
              Every stocktaking workspace you can access, one tap away — most-used first.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickLinks.map((tool) => (
              <Link
                key={tool.to}
                to={tool.to}
                className="ws-card group inline-flex items-center gap-2 rounded-full py-2 pl-2.5 pr-4 text-sm font-medium text-ws-text transition-all duration-300 hover:-translate-y-0.5 hover:shadow-ws-pop"
              >
                <IconTile>{tool.icon}</IconTile>
                {tool.title}
                <ChevronRight
                  className="h-3.5 w-3.5 text-ws-muted transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ws-text">All stocktaking tools</h2>
          <p className="mt-0.5 text-xs text-ws-muted">
            Every stock-taking workspace, filtered to what your role can access.
          </p>
        </div>
        {visibleTools.length === 0 ? (
          <EmptyState
            title="No stocktaking tools available"
            description="Your role does not include stocktaking permissions. Contact an administrator if you need access."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleTools.map((tool) => (
              <Link
                key={tool.to}
                to={tool.to}
                className="ws-card group flex items-start gap-3 rounded-2xl p-4 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-ws-pop"
              >
                <IconTile>{tool.icon}</IconTile>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="block truncate text-sm font-semibold text-ws-text">
                      {tool.title}
                    </span>
                    <ChevronRight
                      className="h-4 w-4 shrink-0 text-ws-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ws-info"
                      aria-hidden="true"
                    />
                  </span>
                  <span className="mt-1 line-clamp-2 block text-xs text-ws-muted">
                    {tool.description}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
