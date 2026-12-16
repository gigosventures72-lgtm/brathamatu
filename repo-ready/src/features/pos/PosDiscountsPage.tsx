import { Link } from "@tanstack/react-router";
import { Badge, Card, EmptyState, PageHeader, Table } from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { usePosSales } from "../../lib/pos/hooks";
import { PosDiscountsPanel } from "./PosDiscountsPanel";

function DiscountsGivenTable({ tenantId }: { tenantId: string | undefined }) {
  const sales = usePosSales(tenantId, { discount: "with", per_page: 25 });
  const rows = sales.data?.sales ?? [];
  const stats = sales.data?.stats;

  return (
    <Card
      title="Discounts given"
      description="Every sale where a discount was applied — manual, approved or loyalty."
      actions={
        <Link
          to="/pos/sales"
          search={{ discount: "with" }}
          className="text-sm font-medium text-ws-gold hover:underline"
        >
          View all in sales history →
        </Link>
      }
    >
      {stats && (
        <p className="mb-3 text-sm text-ws-muted">
          {formatMoney(stats.discount_total)} discounted across {stats.discounted_count} sale
          {stats.discounted_count === 1 ? "" : "s"} matching the current filters.
        </p>
      )}
      {sales.isLoading ? (
        <p className="text-sm text-ws-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          title="No discounts given yet"
          description="Sales with discounts will appear here."
        />
      ) : (
        <Table headers={["Reference", "Date", "Cashier", "Customer", "Discount", "Total", "Status"]}>
          {rows.map((sale) => (
            <tr key={sale.id} className="hover:bg-ws-raised/50">
              <td className="px-4 py-3 font-medium text-ws-text">{sale.reference}</td>
              <td className="px-4 py-3 text-ws-muted">
                {sale.created_at ? formatDateTime(sale.created_at) : "—"}
              </td>
              <td className="px-4 py-3 text-ws-muted">{sale.user ?? "—"}</td>
              <td className="px-4 py-3 text-ws-muted">{sale.customer ?? "—"}</td>
              <td className="px-4 py-3 font-medium text-emerald-700">
                -{formatMoney(sale.discount_amount + (sale.loyalty_discount_amount ?? 0), sale.currency)}
              </td>
              <td className="px-4 py-3 text-ws-text">
                {formatMoney(sale.total_amount, sale.currency)}
              </td>
              <td className="px-4 py-3">
                <Badge tone={sale.status === "voided" ? "red" : "green"}>
                  {sale.status.replaceAll("_", " ")}
                </Badge>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {(sales.data?.pagination.last_page ?? 1) > 1 && (
        <p className="mt-3 text-xs text-ws-faint">
          Showing the {rows.length} most recent of {sales.data?.pagination.total} discounted sales.
        </p>
      )}
    </Card>
  );
}

export function PosDiscountsPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Point of sale"
        title="Discounts"
        description="Manage discount policies and approvals, and review every discount given across your sales."
      />
      <DiscountsGivenTable tenantId={tenantId} />
      <PosDiscountsPanel tenantId={tenantId} />
    </div>
  );
}
