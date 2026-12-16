import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { ApiError } from "../../lib/api/client";
import { Alert, Badge, Card, EmptyState, PageLoader, StatCard, Table } from "../../components/ui";
import type { PortalOverview } from "../../lib/api/portal";
import type { PosSale } from "../../lib/api/pos";
import { formatDate, formatDateTime, formatMoney } from "../../lib/formatting";
import { usePortalOverview } from "../../lib/portal/hooks";
import { useCurrentUser } from "../../lib/auth/hooks";
import { PortalLayout } from "./PortalLayout";
import {
  ArrowRight,
  ClipboardList,
  FileText,
  PackageSearch,
  ShoppingBag,
  Truck,
} from "lucide-react";

export function PortalDashboardPage() {
  return (
    <PortalLayout>
      <DashboardContent />
    </PortalLayout>
  );
}

function DashboardContent() {
  const { data: user } = useCurrentUser();
  const overview = usePortalOverview(user?.current_tenant?.id ?? null);
  const data = overview.data;

  if (overview.isLoading) return <PageLoader label="Loading your dashboard…" />;
  if (overview.isError || !data) {
    return (
      <Alert kind="error">
        {overview.error instanceof ApiError
          ? overview.error.message
          : "Your portal account is not linked yet."}
      </Alert>
    );
  }

  return data.type === "customer" ? (
    <CustomerDashboard data={data} />
  ) : (
    <SupplierDashboard data={data} />
  );
}

function CustomerDashboard({ data }: { data: Extract<PortalOverview, { type: "customer" }> }) {
  const stats = data.stats;
  const recentSales = useMemo(() => data.sales.slice(0, 8), [data.sales]);
  const recentPayments = useMemo(() => data.payments.slice(0, 8), [data.payments]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">
            Hello, {data.customer.name}
          </h1>
          <p className="mt-1 text-sm text-ws-muted">
            Your account with {data.tenant.name} — balances, purchases and orders in one place.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/portal/shop"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <PackageSearch className="h-4 w-4" /> Shop products
          </Link>
          <Link
            to="/portal/statement"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <FileText className="h-4 w-4" /> Statement
          </Link>
        </div>
      </div>

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Amount owed"
          value={formatMoney(stats.balance)}
          accent={stats.balance > 0}
          hint={stats.balance > 0 ? "Please settle at your convenience" : "You're all paid up"}
          to="/portal/statement"
        />
        <StatCard
          label="Credit limit"
          value={stats.credit_limit !== null ? formatMoney(stats.credit_limit) : "No limit"}
          to="/portal/statement"
        />
        <StatCard
          label="Lifetime purchases"
          value={formatMoney(stats.lifetime_total)}
          to="/portal/orders"
        />
        <StatCard
          label="Amount collected"
          value={formatMoney(stats.amount_collected)}
          to="/portal/statement"
        />
      </div>
      {(stats.overdue_balance > 0 || stats.overdue_sales > 0) && (
        <Alert kind="warning">
          You have {formatMoney(stats.overdue_balance)} overdue across {stats.overdue_sales}{" "}
          {stats.overdue_sales === 1 ? "invoice" : "invoices"}. Please settle at your earliest
          convenience.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Recent purchases" icon={<ShoppingBag />}>
          {recentSales.length === 0 ? (
            <EmptyState
              title="No purchases yet"
              description="Purchases you make at the till or through the shop will appear here."
            />
          ) : (
            <Table headers={["Date", "Reference", "Total", "Balance", "Status"]}>
              {recentSales.map((sale) => (
                <SaleRow key={sale.id} sale={sale} />
              ))}
            </Table>
          )}
        </Card>

        <Card title="Recent payments" icon={<ClipboardList />}>
          {recentPayments.length === 0 ? (
            <EmptyState
              title="No payments yet"
              description="Payments you make towards your account will appear here."
            />
          ) : (
            <Table headers={["Date", "Method", "Amount", "Status"]}>
              {recentPayments.map((payment) => (
                <tr key={payment.id} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 text-ws-muted">
                    {payment.created_at ? formatDateTime(payment.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-ws-text capitalize">{payment.method}</span>
                    {payment.collection_type === "credit_collection" && (
                      <span className="ml-2">
                        <Badge tone="blue">credit collection</Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-ws-text">
                    {formatMoney(payment.amount)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={payment.status === "completed" ? "green" : "gray"}>
                      {payment.status ?? "recorded"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}

function SaleRow({ sale }: { sale: PosSale }) {
  return (
    <tr className="hover:bg-ws-raised/50">
      <td className="px-4 py-3 text-ws-muted">
        {sale.created_at ? formatDateTime(sale.created_at) : "—"}
      </td>
      <td className="px-4 py-3 font-medium text-ws-text">{sale.reference}</td>
      <td className="px-4 py-3 text-ws-muted">{formatMoney(sale.total_amount)}</td>
      <td className="px-4 py-3">
        {(sale.balance_due ?? 0) > 0 ? (
          <span className="font-medium text-ws-danger">{formatMoney(sale.balance_due ?? 0)}</span>
        ) : (
          <span className="text-ws-faint">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        <Badge tone={sale.payment_status === "paid" ? "green" : "amber"}>
          {sale.payment_status ?? "recorded"}
        </Badge>
      </td>
    </tr>
  );
}

function SupplierDashboard({ data }: { data: Extract<PortalOverview, { type: "supplier" }> }) {
  const recent = useMemo(() => data.purchases.slice(0, 8), [data.purchases]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">{data.supplier.name}</h1>
          <p className="mt-1 text-sm text-ws-muted">
            Purchase orders and deliveries from {data.tenant.name}.
          </p>
        </div>
        <Link
          to="/portal/orders"
          className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
        >
          <Truck className="h-4 w-4" /> View all orders <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total orders"
          value={String(data.stats.total_purchases)}
          to="/portal/orders"
        />
        <StatCard label="Open orders" value={String(data.stats.open_orders)} to="/portal/orders" />
        <StatCard
          label="Lifetime value"
          value={formatMoney(data.stats.lifetime_total)}
          to="/portal/orders"
        />
        <StatCard
          label="Last order"
          value={data.stats.last_order_at ? formatDate(data.stats.last_order_at) : "—"}
          to="/portal/orders"
        />
      </div>

      <Card title="Recent orders" icon={<Truck />}>
        {recent.length === 0 ? (
          <EmptyState
            title="No purchase orders yet"
            description="Orders the shop places with you will appear here."
          />
        ) : (
          <Table headers={["Reference", "Date", "Items", "Total", "Status"]}>
            {recent.map((purchase) => (
              <tr key={purchase.id} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">{purchase.reference}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {purchase.created_at ? formatDateTime(purchase.created_at) : "—"}
                </td>
                <td className="px-4 py-3 text-ws-muted">{purchase.items.length} lines</td>
                <td className="px-4 py-3 font-medium text-ws-text">
                  {formatMoney(purchase.total_amount, purchase.currency)}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      purchase.status === "received"
                        ? "green"
                        : purchase.status === "ordered" || purchase.status === "partial"
                          ? "amber"
                          : "gray"
                    }
                  >
                    {purchase.status}
                  </Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
