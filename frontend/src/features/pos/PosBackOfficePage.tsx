import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  BarChart3,
  ChevronRight,
  ClipboardList,
  FileText,
  Gift,
  MonitorSmartphone,
  Receipt,
  Settings,
  ShieldAlert,
  Store,
  Timer,
  Truck,
  Undo2,
  Users,
  Wallet,
} from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../../components/ui/accordion";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  IconTile,
  PageHeader,
  StatCard,
  Table,
} from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import {
  useApprovePosCashDifference,
  usePosCashDifferences,
  usePosFraudIncidents,
  usePosReturns,
  usePosSummary,
} from "../../lib/pos/hooks";
import { PosShiftsPanel } from "./PosShiftsPanel";
import { ProcessReturnForm } from "./posQuickActions";

type PanelId = "shift" | "return";

const BACK_OFFICE_TITLE = "POS Back Office";
const BACK_OFFICE_SUBTITLE =
  "Run the till operation — trading snapshot, cash checks, shifts, returns and every POS tool in one place.";

interface ToolLink {
  to: string;
  icon: ReactNode;
  title: string;
  description: string;
  permission?: string;
  anyPermission?: string[];
}

const TOOL_LINKS: ToolLink[] = [
  {
    to: "/pos/terminal",
    icon: <Store />,
    title: "Sell at the till",
    description: "Open the point of sale terminal to serve customers.",
    permission: "pos.sales.create",
  },
  {
    to: "/pos/sales",
    icon: <Receipt />,
    title: "Sales history",
    description: "Review every sale, voids, second-price lines and payments.",
    anyPermission: ["pos.sales.create", "pos.manage", "report.view"],
  },
  {
    to: "/pos/discounts",
    icon: <Gift />,
    title: "Discounts",
    description: "Discount policies, approvals and discounts given.",
    anyPermission: [
      "pos.discount.create",
      "pos.discount.approve",
      "pos.manage",
      "pos.sales.create",
      "report.view",
    ],
  },
  {
    to: "/pos/credit",
    icon: <Wallet />,
    title: "Credit & collections",
    description: "Customer credit accounts, balances and collections.",
    anyPermission: ["pos.sales.create", "pos.manage", "report.view"],
  },
  {
    to: "/pos/customers",
    icon: <Users />,
    title: "Customers",
    description: "Customer directory, profiles and statements.",
  },
  {
    to: "/pos/loyalty",
    icon: <Gift />,
    title: "Loyalty",
    description: "Points programme, earn rules and adjustments.",
  },
  {
    to: "/pos/suppliers",
    icon: <Truck />,
    title: "Suppliers",
    description: "Supplier directory and profiles.",
    permission: "pos.manage",
  },
  {
    to: "/pos/purchases",
    icon: <ClipboardList />,
    title: "Purchases",
    description: "Record stock purchases and receive deliveries.",
    permission: "pos.manage",
  },
  {
    to: "/pos/transfers",
    icon: <ArrowLeftRight />,
    title: "Stock transfers",
    description: "Move stock between branches and warehouses.",
    permission: "pos.manage",
  },
  {
    to: "/pos/shifts",
    icon: <Timer />,
    title: "Shifts",
    description: "Open and closed till shifts with cash reconciliation.",
    anyPermission: ["pos.shift.open", "pos.shift.close", "pos.manage"],
  },
  {
    to: "/pos/daily-summary",
    icon: <BarChart3 />,
    title: "Daily summary",
    description: "End-of-day trading totals per terminal.",
  },
  {
    to: "/pos/cash-differences",
    icon: <Wallet />,
    title: "Cash differences",
    description: "Review, approve, reject and redeem till variances.",
    permission: "pos.manage",
  },
  {
    to: "/pos/fraud",
    icon: <ShieldAlert />,
    title: "Suspicious activity",
    description: "Fraud and anomaly alerts raised at the tills.",
    permission: "pos.manage",
  },
  {
    to: "/pos/documents",
    icon: <FileText />,
    title: "Documents",
    description: "Invoices, quotes and printable documents.",
  },
  {
    to: "/pos/stocktake",
    icon: <ClipboardList />,
    title: "POS stocktake",
    description: "Stock counts scoped to the POS catalogue.",
    anyPermission: ["pos.manage", "stocktake.request.create"],
  },
  {
    to: "/pos/terminals",
    icon: <MonitorSmartphone />,
    title: "Terminals",
    description: "Till devices, branches and terminal profiles.",
    permission: "pos.manage",
  },
  {
    to: "/pos/devices",
    icon: <Settings />,
    title: "Devices & printing",
    description: "Scanners, receipt printers and device settings.",
    permission: "pos.manage",
  },
  {
    to: "/pos/configuration",
    icon: <Settings />,
    title: "POS configuration",
    description: "Till behaviour, receipts and operational settings.",
    permission: "pos.manage",
  },
];

// Highest-frequency workspaces pinned to the top of the quick-access rail;
// every remaining visible tool follows in directory order.
const QUICK_LINK_DESTINATIONS = [
  "/pos/terminal",
  "/pos/sales",
  "/pos/credit",
  "/pos/discounts",
  "/pos/customers",
  "/pos/loyalty",
  "/pos/documents",
  "/pos/daily-summary",
  "/pos/shifts",
  "/pos/cash-differences",
  "/pos/fraud",
  "/pos/stocktake",
  "/pos/transfers",
  "/pos/purchases",
  "/pos/suppliers",
  "/pos/terminals",
  "/pos/devices",
  "/pos/configuration",
];

export function PosBackOfficePage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canManage = permissions.includes("pos.manage");
  const canReturn = permissions.includes("pos.refund.create") || permissions.includes("pos.manage");
  const canViewShifts =
    permissions.includes("pos.shift.open") ||
    permissions.includes("pos.shift.close") ||
    canManage;
  const canSeeTrading =
    permissions.includes("pos.sales.create") ||
    canManage ||
    permissions.includes("report.view") ||
    canViewShifts;

  const [openPanel, setOpenPanel] = useState<PanelId | "">("");
  const [notice, setNotice] = useState<string | null>(null);

  const summary = usePosSummary(canSeeTrading ? tenantId : undefined);
  const pendingDifferences = usePosCashDifferences(
    canManage ? (tenantId ?? null) : null,
    { status: "pending", per_page: 5 },
  );
  const fraudIncidents = usePosFraudIncidents(
    canManage ? (tenantId ?? null) : null,
    { status: "open", per_page: 5 },
    canManage,
  );
  const approveDifference = useApprovePosCashDifference(tenantId);

  function handleSuccess(message: string) {
    setNotice(message);
    setOpenPanel("");
  }

  const differenceRows = pendingDifferences.data?.differences ?? [];
  const incidentRows = fraudIncidents.data?.incidents ?? [];
  const pendingDifferenceCount = pendingDifferences.data?.pagination?.total ?? 0;
  const openIncidentCount = fraudIncidents.data?.pagination?.total ?? 0;

  const panels: Array<{
    id: PanelId;
    icon: ReactNode;
    title: string;
    description: string;
    visible: boolean;
    content: ReactNode;
  }> = [
    {
      id: "shift",
      icon: <Timer />,
      title: "Shifts",
      description: "Open and close shifts, reconcile takings and review cash variance.",
      visible: canViewShifts,
      content: <PosShiftsPanel tenantId={tenantId} />,
    },
    {
      id: "return",
      icon: <Undo2 />,
      title: "Process return",
      description: "Return items from a completed sale and issue a refund.",
      visible: canReturn,
      content: (
        <div className="space-y-6">
          <ProcessReturnForm
            tenantId={tenantId}
            onSuccess={handleSuccess}
            onCancel={() => setOpenPanel("")}
          />
          <RecentReturns tenantId={canReturn ? tenantId : undefined} />
        </div>
      ),
    },
  ];

  const visiblePanels = panels.filter((panel) => panel.visible);
  const visibleTools = TOOL_LINKS.filter(
    (tool) =>
      (!tool.permission || permissions.includes(tool.permission)) &&
      (!tool.anyPermission ||
        tool.anyPermission.some((permission) => permissions.includes(permission))),
  );
  const quickOrder = new Map(QUICK_LINK_DESTINATIONS.map((to, index) => [to, index]));
  const quickLinks = [...visibleTools].sort(
    (a, b) => (quickOrder.get(a.to) ?? 999) - (quickOrder.get(b.to) ?? 999),
  );

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Point of sale"
        title={BACK_OFFICE_TITLE}
        description={BACK_OFFICE_SUBTITLE}
      />

      {notice && (
        <Alert kind="success">
          <span className="flex items-center justify-between gap-3">
            {notice}
            <button
              type="button"
              className="text-xs font-medium underline-offset-2 hover:underline"
              onClick={() => setNotice(null)}
            >
              Dismiss
            </button>
          </span>
        </Alert>
      )}

      {canSeeTrading && (
        <section className="space-y-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ws-text">Today at a glance</h2>
            <p className="mt-0.5 text-xs text-ws-muted">
              Live trading totals and receivables across every till and channel.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              label="Today's sales"
              value={
                summary.data ? formatMoney(summary.data.today.sales_total) : "—"
              }
              hint="Completed sales today"
              icon={<Receipt />}
              loading={summary.isLoading}
              to="/pos/daily-summary"
            />
            <StatCard
              label="Transactions"
              value={
                summary.data ? summary.data.today.transaction_count.toLocaleString() : "—"
              }
              hint="Sales recorded today"
              icon={<ClipboardList />}
              loading={summary.isLoading}
              to="/pos/sales"
            />
            <StatCard
              label="Credit sales"
              value={summary.data ? formatMoney(summary.data.today.credit_sales) : "—"}
              hint="Sold on credit or part-paid today"
              icon={<Wallet />}
              loading={summary.isLoading}
              to="/pos/credit"
            />
            <StatCard
              label="Credit outstanding"
              value={
                summary.data ? formatMoney(summary.data.receivables.total_outstanding) : "—"
              }
              hint={
                summary.data
                  ? `${summary.data.receivables.debtor_count} customer${
                      summary.data.receivables.debtor_count === 1 ? "" : "s"
                    } in debt`
                  : "Balances owed by customers"
              }
              icon={<Users />}
              loading={summary.isLoading}
              to="/pos/credit"
            />
            <StatCard
              label="Returns today"
              value={summary.data ? formatMoney(summary.data.today.returns_total) : "—"}
              hint="Refunded sales today"
              icon={<Undo2 />}
              loading={summary.isLoading}
              to="/pos/sales"
            />
            <StatCard
              label="Discounts given"
              value={summary.data ? formatMoney(summary.data.today.discounts_total) : "—"}
              hint={
                summary.data
                  ? `Across ${summary.data.today.discounted_sales} sale${
                      summary.data.today.discounted_sales === 1 ? "" : "s"
                    }`
                  : "Total discounted today"
              }
              icon={<Gift />}
              loading={summary.isLoading}
              to="/pos/discounts"
            />
            <StatCard
              label="Open shifts"
              value={summary.data ? summary.data.pending.open_shifts.toLocaleString() : "—"}
              hint="Tills currently trading"
              icon={<Timer />}
              loading={summary.isLoading}
              to="/pos/shifts"
            />
            <StatCard
              label="Cash reviews"
              value={canManage ? (pendingDifferences.data?.pagination?.total ?? 0) : "—"}
              hint="Pending over/short approvals"
              icon={<Wallet />}
              loading={canManage && pendingDifferences.isLoading}
              to={canManage ? "/pos/cash-differences" : undefined}
            />
          </div>
        </section>
      )}

      {canManage && (pendingDifferenceCount > 0 || openIncidentCount > 0) && (
        <section className="grid gap-4 lg:grid-cols-2">
          {pendingDifferenceCount > 0 && (
            <Card
              title="Cash differences awaiting review"
              description="Approve verified variances or investigate shortages."
            >
              <ul className="divide-y divide-ws-line">
                {differenceRows.map((difference) => (
                  <li key={difference.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ws-text">
                        {difference.user_name ?? "Cashier"} · {difference.terminal_name ?? "Till"}
                      </p>
                      <p className="text-xs text-ws-muted">
                        {difference.type === "shortage" ? "Shortage" : "Overage"} of{" "}
                        {formatMoney(difference.amount, "KES")}
                        {difference.reason ? ` — ${difference.reason}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge tone={difference.type === "shortage" ? "red" : "green"}>
                        {difference.type}
                      </Badge>
                      <Button
                        variant="secondary"
                        loading={
                          approveDifference.isPending &&
                          approveDifference.variables === difference.id
                        }
                        onClick={() => approveDifference.mutate(difference.id)}
                      >
                        Approve
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {pendingDifferenceCount > differenceRows.length && (
                <Link
                  to="/pos/cash-differences"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ws-info hover:underline"
                >
                  View all {pendingDifferenceCount} pending
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </Card>
          )}

          {openIncidentCount > 0 && (
            <Card
              title="Suspicious activity"
              description="Open fraud and anomaly alerts from the tills."
            >
              <ul className="divide-y divide-ws-line">
                {incidentRows.map((incident) => (
                  <li key={incident.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ws-text">{incident.title}</p>
                      <p className="text-xs text-ws-muted">
                        {incident.actor?.name ?? "Unknown"}
                        {incident.terminal?.name ? ` · ${incident.terminal.name}` : ""}
                        {incident.last_seen_at ? ` · ${formatDateTime(incident.last_seen_at)}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        tone={
                          incident.severity === "critical" || incident.severity === "high"
                            ? "red"
                            : incident.severity === "medium"
                              ? "amber"
                              : "gray"
                        }
                      >
                        {incident.severity}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
              <Link
                to="/pos/fraud"
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ws-info hover:underline"
              >
                Review all {openIncidentCount} open alerts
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
              Every workspace you can access, one tap away — most-used first.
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
          <h2 className="text-[15px] font-semibold text-ws-text">Back office tools</h2>
          <p className="mt-0.5 text-xs text-ws-muted">
            Expand Shifts or Process return to work inside the back office.
          </p>
        </div>

        {visiblePanels.length === 0 ? (
          <EmptyState
            title="No back office tools available"
            description="Your role does not include POS operational permissions. Contact a manager if you need access."
          />
        ) : (
          <Accordion
            type="single"
            collapsible
            value={openPanel}
            onValueChange={(value) => setOpenPanel(value as PanelId | "")}
            className="space-y-3"
          >
            {visiblePanels.map((panel) => (
              <AccordionItem
                key={panel.id}
                value={panel.id}
                className="ws-card overflow-hidden rounded-2xl border-b-0"
              >
                <AccordionTrigger className="px-5 py-4 hover:no-underline">
                  <span className="flex min-w-0 items-center gap-3 text-left">
                    <IconTile>{panel.icon}</IconTile>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-ws-text">
                        {panel.title}
                      </span>
                      <span className="mt-0.5 block truncate text-xs font-normal text-ws-muted">
                        {panel.description}
                      </span>
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="px-5 pb-5">{panel.content}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ws-text">All POS tools</h2>
          <p className="mt-0.5 text-xs text-ws-muted">
            Every point-of-sale workspace, filtered to what your role can access.
          </p>
        </div>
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
      </section>
    </div>
  );
}

function RecentReturns({ tenantId }: { tenantId: string | undefined }) {
  const returns = usePosReturns(tenantId);
  const recent = (returns.data?.returns ?? []).slice(0, 8);

  return (
    <div className="border-t border-ws-line pt-5">
      <Card title="Recent returns" description="Latest processed returns for this business.">
        {returns.isLoading ? (
          <p className="text-sm text-ws-muted">Loading returns…</p>
        ) : recent.length === 0 ? (
          <EmptyState title="No returns yet" description="Processed returns will appear here." />
        ) : (
          <Table headers={["Reference", "Sale", "Refund", "Status", "Returned"]}>
            {recent.map((row) => (
              <tr key={row.id} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">{row.reference}</td>
                <td className="px-4 py-3 text-ws-muted">{row.sale_reference ?? "—"}</td>
                <td className="px-4 py-3 text-ws-text">
                  {formatMoney(row.total_amount, row.currency)}
                </td>
                <td className="px-4 py-3">
                  <Badge tone="green">{row.status}</Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">{formatDateTime(row.returned_at ?? "")}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
