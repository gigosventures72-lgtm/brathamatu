import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  CreditCard,
  HandCoins,
  Receipt,
  ShoppingBag,
  Smartphone,
  Tags,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "../../components/ui";
import {
  DonutLegend,
  GlowDonut,
  RankedBars,
  ShareRows,
  Sparkline,
  TrendBars,
} from "../../components/charts";
import type { PosSummary } from "../../lib/api/pos";
import { formatMoney } from "../../lib/formatting";
import { Panel, PanelLink } from "./widgets";

function money(value: number): string {
  return formatMoney(value, "KES");
}

function DetailRow({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-[13px]">
      <span className="font-semibold text-ws-muted">
        {label}
        {hint && <span className="ml-2 text-[11px] font-semibold text-ws-faint">{hint}</span>}
      </span>
      <span className="font-bold tabular-nums text-ws-text">{value}</span>
    </div>
  );
}

function PendingTile({
  to,
  label,
  count,
  hint,
  Icon,
}: {
  to: string;
  label: string;
  count: number;
  hint?: string;
  Icon: LucideIcon;
}) {
  return (
    <Link
      to={to}
      className="ws-card group flex items-center gap-3 px-4 py-3.5 transition-transform duration-200 hover:-translate-y-0.5"
    >
      <span
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
          count > 0 ? "bg-ws-gold text-ws-gold-ink" : "bg-ws-raised text-ws-text"
        }`}
        aria-hidden
      >
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-2xl font-bold leading-none text-ws-text tabular-nums">
          {count.toLocaleString("en-KE")}
        </span>
        <span className="mt-1 block truncate text-xs font-semibold text-ws-muted">{label}</span>
        {hint && <span className="block truncate text-[11px] font-semibold text-ws-faint">{hint}</span>}
      </span>
      <ArrowUpRight className="h-4 w-4 shrink-0 text-ws-faint group-hover:text-ws-gold" aria-hidden />
    </Link>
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
  const weekTotal = trendPoints.reduce((sum, point) => sum + point.value, 0);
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
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.9fr)_minmax(0,1fr)]">
        {/* Left: today's headline and where the money came from */}
        <div className="flex min-w-0 flex-col gap-4">
          <Link
            to="/pos/sales"
            className="ws-hero group block overflow-hidden transition-transform duration-200 hover:-translate-y-0.5"
          >
            <div className="px-5 pt-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-ws-muted">Sales today</p>
                  {isLoading || !today ? (
                    <div className="mt-2 h-9 w-40 rounded-lg bg-ws-raised" />
                  ) : (
                    <p className="mt-1.5 truncate font-display text-[2rem] font-bold leading-none tracking-tight text-ws-text tabular-nums">
                      {money(today.sales_total)}
                    </p>
                  )}
                </div>
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ws-gold text-ws-gold-ink"
                  aria-hidden
                >
                  <Receipt className="h-5 w-5" />
                </span>
              </div>
              <div className="mt-4 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-xl font-bold leading-none text-ws-text tabular-nums">
                    {isLoading || !today ? "—" : money(takingsTotal)}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-ws-muted">Money in today</p>
                </div>
                <span className="shrink-0 rounded-full border-2 border-ws-gold px-3 py-1 text-xs font-bold text-ws-text tabular-nums">
                  {today
                    ? `${today.transaction_count} sale${today.transaction_count === 1 ? "" : "s"}`
                    : "—"}
                </span>
              </div>
            </div>
            <div className="mt-2 px-1">
              <Sparkline points={trendPoints} height={72} />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-ws-line px-5 py-3 text-xs font-bold">
              <span className="text-ws-muted">Last 7 days</span>
              <span className="text-ws-gold tabular-nums">
                {isLoading ? "—" : money(weekTotal)}
              </span>
            </div>
          </Link>

          <Panel
            title="Today's takings"
            description="Money received by payment method"
            actions={<PanelLink to="/pos/daily-summary">Daily summary</PanelLink>}
            className="flex-1"
          >
            {isLoading || !today ? (
              <div className="space-y-3">
                {Array.from({ length: 6 }).map((_, index) => (
                  <Skeleton key={index} className="h-6 w-full" />
                ))}
              </div>
            ) : (
              <>
                <ShareRows
                  format="money"
                  items={[
                    { label: "Cash sales", value: today.cash_sales, icon: <Banknote /> },
                    { label: "M-Pesa sales", value: today.mpesa_sales, icon: <Smartphone /> },
                    { label: "Card sales", value: today.card_sales, icon: <CreditCard /> },
                    {
                      label: "Credit sales",
                      hint: "new debt",
                      value: today.credit_sales,
                      icon: <HandCoins />,
                    },
                    {
                      label: "Credit collections",
                      hint: "debt recovered",
                      value: collectionsTotal,
                      icon: <Undo2 />,
                    },
                  ]}
                />
                <div className="mt-4 divide-y divide-ws-line border-t border-ws-line">
                  <DetailRow
                    label="Returns & refunds"
                    value={money(today.returns_total)}
                    hint={
                      today.cash_refunds > 0 ? `${money(today.cash_refunds)} cash back` : undefined
                    }
                  />
                  <DetailRow
                    label="Discounts given"
                    value={money(today.discounts_total ?? 0)}
                    hint={`${today.discounted_sales ?? 0} discounted sale${
                      (today.discounted_sales ?? 0) === 1 ? "" : "s"
                    }`}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-ws-raised px-4 py-3">
                  <span className="text-sm font-bold text-ws-text">Net takings</span>
                  <span className="font-display text-lg font-bold tabular-nums text-ws-text">
                    {money(takingsTotal)}
                  </span>
                </div>
              </>
            )}
          </Panel>
        </div>

        {/* Centre: the week in bars, then today's payment mix */}
        <div className="flex min-w-0 flex-col gap-4">
          <Panel
            title="Sales — last 7 days"
            description="Daily sales totals across all terminals"
            actions={
              <div className="flex items-center gap-3">
                <span className="font-display text-lg font-bold text-ws-text tabular-nums">
                  {isLoading ? "—" : money(weekTotal)}
                </span>
                <PanelLink to="/pos/daily-summary">Daily summary</PanelLink>
              </div>
            }
          >
            {isLoading ? (
              <Skeleton className="h-[250px] w-full" />
            ) : (
              <TrendBars points={trendPoints} format="money" height={250} />
            )}
          </Panel>

          <Panel
            title="Today's payment mix"
            description="Sales value by mode of payment"
            className="flex-1"
          >
            {isLoading || !today ? (
              <Skeleton className="h-[200px] w-full" />
            ) : paymentMix.length === 0 ? (
              <p className="py-10 text-center text-sm font-semibold text-ws-faint">
                No sales recorded yet today.
              </p>
            ) : (
              <div className="grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
                <GlowDonut data={paymentMix} format="money" centerLabel="Today" size={176} />
                <DonutLegend data={paymentMix} format="money" />
              </div>
            )}
          </Panel>
        </div>

        {/* Right: best sellers and who owes money */}
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Top products today" description="Best sellers by revenue">
            {isLoading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Skeleton key={index} className="h-8 w-full" />
                ))}
              </div>
            ) : topProducts.length === 0 ? (
              <p className="py-10 text-center text-sm font-semibold text-ws-faint">
                No products sold yet today.
              </p>
            ) : (
              <RankedBars items={topProducts} format="money" />
            )}
          </Panel>

          <Panel
            title="Customers with debts"
            description={
              receivables
                ? `${receivables.debtor_count} owing · ${money(receivables.total_outstanding)} total`
                : "Outstanding credit balances"
            }
            actions={<PanelLink to="/pos/customers?tab=debts">Debts</PanelLink>}
            className="flex-1"
          >
            {isLoading || !receivables ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Skeleton key={index} className="h-9 w-full" />
                ))}
              </div>
            ) : receivables.top_debtors.length === 0 ? (
              <p className="py-6 text-center text-sm font-semibold text-ws-faint">
                No customers currently owe anything.
              </p>
            ) : (
              <ul className="divide-y divide-ws-line">
                {receivables.top_debtors.map((debtor) => {
                  const inner = (
                    <>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-bold text-ws-text group-hover:text-ws-gold">
                          {debtor.name}
                        </span>
                        <span className="block truncate text-xs font-semibold text-ws-faint">
                          {debtor.phone ?? debtor.email ?? "—"}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-bold tabular-nums text-ws-text">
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
                        <div className="flex items-center justify-between gap-3 py-2.5">
                          {inner}
                        </div>
                      )}
                    </li>
                  );
                })}
                {receivables.customers_in_credit > 0 && (
                  <li className="pt-2 text-xs font-semibold text-ws-faint">
                    {receivables.customers_in_credit} customer
                    {receivables.customers_in_credit === 1 ? "" : "s"} in credit (overpaid)
                  </li>
                )}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* Pending actions: one solid tile per queue */}
      <section aria-label="Pending actions" className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {isLoading || !pending ? (
          Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="ws-card p-4">
              <Skeleton className="h-11 w-full" />
            </div>
          ))
        ) : (
          <>
            <PendingTile
              to="/pos/purchases"
              label="Purchase orders awaiting receipt"
              count={pending.purchase_orders}
              hint={
                pending.purchase_orders > 0
                  ? `${money(pending.purchase_orders_total)} on order`
                  : undefined
              }
              Icon={ShoppingBag}
            />
            <PendingTile
              to="/pos/back-office"
              label="Discount requests awaiting approval"
              count={pending.discount_requests}
              Icon={Tags}
            />
            <PendingTile
              to="/pos/cash-differences"
              label="Cash differences pending review"
              count={pending.cash_differences}
              Icon={AlertTriangle}
            />
            <PendingTile
              to="/pos/shifts"
              label="Shifts currently open"
              count={pending.open_shifts}
              Icon={CalendarClock}
            />
          </>
        )}
      </section>
    </div>
  );
}
