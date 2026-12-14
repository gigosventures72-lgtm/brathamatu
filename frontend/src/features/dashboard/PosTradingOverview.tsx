import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CalendarClock,
  HandCoins,
  Receipt,
  ShoppingBag,
  Tags,
  Wallet,
} from "lucide-react";
import { Skeleton, StatCard } from "../../components/ui";
import { DonutLegend, GlowDonut, RankedBars, TrendArea } from "../../components/charts";
import type { PosSummary } from "../../lib/api/pos";
import { formatMoney } from "../../lib/formatting";
import { Panel, PanelLink } from "./widgets";

function money(value: number): string {
  return formatMoney(value, "KES");
}

function BreakdownRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className="text-ws-muted">
        {label}
        {hint && <span className="ml-2 text-xs text-ws-faint">{hint}</span>}
      </span>
      <span className="font-mono tabular-nums text-ws-text">{value}</span>
    </div>
  );
}

export function PosTradingOverview({
  data,
  isLoading,
  isError,
}: {
  data?: PosSummary;
  isLoading: boolean;
  isError: boolean;
}) {
  if (isError) return null;

  const today = data?.today;
  const receivables = data?.receivables;
  const pending = data?.pending;

  const collectionsTotal = today
    ? today.cash_collections + today.mpesa_collections + today.card_collections
    : 0;
  const takingsTotal = today
    ? today.cash_sales +
      today.mpesa_sales +
      today.card_sales +
      today.credit_sales +
      collectionsTotal -
      today.cash_refunds
    : 0;

  const analytics = data?.analytics;
  const trendPoints = (analytics?.trend_7d ?? []).map((day) => ({
    date: day.date,
    value: day.sales_total,
  }));
  const paymentMix = today
    ? [
        { label: "Cash", value: today.cash_sales },
        { label: "M-Pesa", value: today.mpesa_sales },
        { label: "Card", value: today.card_sales },
        { label: "Credit", value: today.credit_sales },
      ].filter((slice) => slice.value > 0)
    : [];
  const topProducts = (analytics?.top_products ?? []).map((product) => ({
    label: `${product.product_name} · ${product.quantity} sold`,
    value: product.total_amount,
  }));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Sales today"
          value={isLoading || !today ? "—" : money(today.sales_total)}
          hint={
            today
              ? `${today.transaction_count} transaction${today.transaction_count === 1 ? "" : "s"}`
              : undefined
          }
          icon={<Receipt />}
          accent
          loading={isLoading}
          to="/pos/sales"
        />
        <StatCard
          label="Money in today"
          value={isLoading || !today ? "—" : money(takingsTotal)}
          hint="Sales + collections − refunds"
          icon={<Wallet />}
          loading={isLoading}
          to="/pos/daily-summary"
        />
        <StatCard
          label="Customers with debts"
          value={isLoading || !receivables ? "—" : receivables.debtor_count.toLocaleString("en-KE")}
          hint={receivables ? `${money(receivables.total_outstanding)} outstanding` : undefined}
          icon={<HandCoins />}
          loading={isLoading}
          to="/pos/customers?tab=debts"
        />
        <StatCard
          label="Pending orders"
          value={isLoading || !pending ? "—" : pending.purchase_orders.toLocaleString("en-KE")}
          hint={
            pending && pending.purchase_orders > 0
              ? `${money(pending.purchase_orders_total)} on order`
              : "Purchase orders awaiting receipt"
          }
          icon={<ShoppingBag />}
          loading={isLoading}
          to="/pos/purchases"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="Today's takings"
          description="Money received by payment method"
          actions={<PanelLink to="/pos/daily-summary">Daily summary</PanelLink>}
        >
          {isLoading || !today ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-4 w-full" />
              ))}
            </div>
          ) : (
            <div className="divide-y divide-ws-line">
              <BreakdownRow label="Cash sales" value={money(today.cash_sales)} />
              <BreakdownRow label="M-Pesa sales" value={money(today.mpesa_sales)} />
              <BreakdownRow label="Card sales" value={money(today.card_sales)} />
              <BreakdownRow
                label="Credit sales"
                value={money(today.credit_sales)}
                hint="new debt"
              />
              <BreakdownRow
                label="Credit collections"
                value={money(collectionsTotal)}
                hint="debt recovered"
              />
              <BreakdownRow
                label="Returns & refunds"
                value={money(today.returns_total)}
                hint={today.cash_refunds > 0 ? `${money(today.cash_refunds)} cash back` : undefined}
              />
              <BreakdownRow
                label="Discounts given"
                value={money(today.discounts_total ?? 0)}
                hint={`${today.discounted_sales ?? 0} discounted sale${
                  (today.discounted_sales ?? 0) === 1 ? "" : "s"
                }`}
              />
              <div className="flex items-center justify-between gap-3 py-2 text-sm font-semibold">
                <span className="text-ws-text">Net takings</span>
                <span className="font-mono tabular-nums text-ws-text">{money(takingsTotal)}</span>
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title="Customers with debts"
          description={
            receivables
              ? `${receivables.debtor_count} owing · ${money(receivables.total_outstanding)} total`
              : "Outstanding credit balances"
          }
          actions={<PanelLink to="/pos/sales">Sales history</PanelLink>}
        >
          {isLoading || !receivables ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-9 w-full" />
              ))}
            </div>
          ) : receivables.top_debtors.length === 0 ? (
            <p className="py-6 text-center text-sm text-ws-faint">
              No customers currently owe anything.
            </p>
          ) : (
            <ul className="divide-y divide-ws-line">
              {receivables.top_debtors.map((debtor) => {
                const inner = (
                  <>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ws-text group-hover:text-ws-info">
                        {debtor.name}
                      </span>
                      <span className="block truncate text-xs text-ws-faint">
                        {debtor.phone ?? debtor.email ?? "—"}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-sm tabular-nums text-ws-text">
                      {money(debtor.balance)}
                    </span>
                  </>
                );
                return (
                  <li key={debtor.id ?? debtor.name}>
                    {debtor.id ? (
                      <Link
                        to="/pos/customers/$customerId"
                        params={{ customerId: debtor.id }}
                        className="group flex items-center justify-between gap-3 py-2.5"
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div className="flex items-center justify-between gap-3 py-2.5">{inner}</div>
                    )}
                  </li>
                );
              })}
              {receivables.customers_in_credit > 0 && (
                <li className="pt-2 text-xs text-ws-faint">
                  {receivables.customers_in_credit} customer
                  {receivables.customers_in_credit === 1 ? "" : "s"} in credit (overpaid)
                </li>
              )}
            </ul>
          )}
        </Panel>

        <Panel
          title="Pending actions"
          description="Items needing attention"
          actions={<PanelLink to="/pos/back-office">Back office</PanelLink>}
        >
          {isLoading || !pending ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-9 w-full" />
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-ws-line">
              <li>
                <Link
                  to="/pos/purchases"
                  className="group flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="flex items-center gap-2.5 text-sm text-ws-muted group-hover:text-ws-info">
                    <ShoppingBag className="h-4 w-4 text-ws-faint" />
                    Purchase orders awaiting receipt
                  </span>
                  <span className="font-mono text-sm tabular-nums text-ws-text">
                    {pending.purchase_orders}
                  </span>
                </Link>
              </li>
              <li>
                <Link
                  to="/pos/back-office"
                  className="group flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="flex items-center gap-2.5 text-sm text-ws-muted group-hover:text-ws-info">
                    <Tags className="h-4 w-4 text-ws-faint" />
                    Discount requests awaiting approval
                  </span>
                  <span className="font-mono text-sm tabular-nums text-ws-text">
                    {pending.discount_requests}
                  </span>
                </Link>
              </li>
              <li>
                <Link
                  to="/pos/cash-differences"
                  className="group flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="flex items-center gap-2.5 text-sm text-ws-muted group-hover:text-ws-info">
                    <AlertTriangle className="h-4 w-4 text-ws-faint" />
                    Cash differences pending review
                  </span>
                  <span className="font-mono text-sm tabular-nums text-ws-text">
                    {pending.cash_differences}
                  </span>
                </Link>
              </li>
              <li>
                <Link
                  to="/pos/shifts"
                  className="group flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="flex items-center gap-2.5 text-sm text-ws-muted group-hover:text-ws-info">
                    <CalendarClock className="h-4 w-4 text-ws-faint" />
                    Shifts currently open
                  </span>
                  <span className="font-mono text-sm tabular-nums text-ws-text">
                    {pending.open_shifts}
                  </span>
                </Link>
              </li>
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="Sales — last 7 days"
          description="Daily sales totals across all terminals"
          actions={<PanelLink to="/pos/daily-summary">Daily summary</PanelLink>}
        >
          {isLoading ? (
            <Skeleton className="h-[260px] w-full" />
          ) : (
            <TrendArea points={trendPoints} format="money" height={240} />
          )}
        </Panel>

        <Panel title="Today's payment mix" description="Sales value by mode of payment">
          {isLoading || !today ? (
            <Skeleton className="h-[240px] w-full" />
          ) : paymentMix.length === 0 ? (
            <p className="py-10 text-center text-sm text-ws-faint">No sales recorded yet today.</p>
          ) : (
            <div className="space-y-4">
              <GlowDonut data={paymentMix} format="money" centerLabel="today" size={180} />
              <DonutLegend data={paymentMix} format="money" />
            </div>
          )}
        </Panel>

        <Panel title="Top products today" description="Best sellers by revenue">
          {isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-8 w-full" />
              ))}
            </div>
          ) : topProducts.length === 0 ? (
            <p className="py-10 text-center text-sm text-ws-faint">No products sold yet today.</p>
          ) : (
            <RankedBars items={topProducts} format="money" />
          )}
        </Panel>
      </div>
    </div>
  );
}
