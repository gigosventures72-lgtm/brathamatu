import { useEffect, useMemo, useState } from "react";
import { Ban, ChevronRight, HandCoins, Plus, UserPlus } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  Select,
  StatCard,
  Table,
} from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../../components/ui/alert-dialog";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { ProductImage } from "../../components/ProductImage";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import type { PosSale } from "../../lib/api/pos";
import {
  usePosCustomers,
  usePosReturns,
  usePosSale,
  usePosSaleCashiers,
  usePosSales,
  usePosTerminals,
  useVoidPosSale,
} from "../../lib/pos/hooks";
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";
import {
  CollectPaymentDialog,
  NewCreditSaleDialog,
  RecordCustomerPaymentDialog,
} from "./PosCreditDialogs";
import { SaleReceiptActions } from "./PosCustomerProfilePage";
import { MPESA_CHANNEL_LABELS } from "./MpesaChannelSelect";

const PER_PAGE = 50;

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  { value: "completed", label: "Completed" },
  { value: "partially_returned", label: "Partially returned" },
  { value: "returned", label: "Returned" },
  { value: "voided", label: "Voided" },
];

const PAYMENT_OPTIONS = [
  { value: "", label: "All payment methods" },
  { value: "cash", label: "Cash" },
  { value: "mpesa", label: "M-Pesa" },
  { value: "card", label: "Card" },
  { value: "mixed", label: "Mixed" },
  { value: "credit", label: "Credit" },
];

const SOURCE_OPTIONS = [
  { value: "", label: "All sources" },
  { value: "pos", label: "POS terminal" },
  { value: "external", label: "Other channels" },
];

const BALANCE_OPTIONS = [
  { value: "", label: "Any balance" },
  { value: "unpaid", label: "Unpaid" },
  { value: "partial", label: "Part paid" },
  { value: "paid", label: "Fully paid" },
];

function statusTone(status: string): "gray" | "green" | "red" | "amber" {
  if (status === "completed") return "green";
  if (status === "partially_returned") return "amber";
  if (status === "returned") return "red";
  if (status === "voided") return "gray";
  return "gray";
}

function paymentLabel(method: string | null | undefined): string {
  if (!method) return "—";
  return method === "mpesa" ? "M-Pesa" : method.charAt(0).toUpperCase() + method.slice(1);
}

/**
 * Human-readable breakdown of how a sale was paid — one entry per tender,
 * including the M-Pesa channel (STK push / Paybill / Till) and any pending
 * or failed STK status.
 */
function salePaymentSummary(sale: PosSale): string {
  const payments = sale.payments ?? [];
  if (payments.length === 0) {
    return paymentLabel(sale.payment_method);
  }
  return payments
    .map((payment) => {
      let label = paymentLabel(payment.method);
      if (payment.method === "mpesa" && payment.mpesa_channel) {
        label += ` · ${MPESA_CHANNEL_LABELS[payment.mpesa_channel]}`;
      }
      if (payment.status && !["recorded", "confirmed"].includes(payment.status)) {
        label += ` (${payment.status})`;
      }
      return label;
    })
    .join(" + ");
}

function paymentStatusTone(status: string | null | undefined): "green" | "amber" | "red" | "gray" {
  if (status === "paid") return "green";
  if (status === "partial") return "amber";
  if (status === "unpaid") return "red";
  return "gray";
}

export function PosSalesHistoryPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const cashierMasked = isPosCashier(user);
  const displayPhone = (value: string | null | undefined): string =>
    (cashierMasked ? maskPhoneNumber(value) : value) || "—";
  const displayEmail = (value: string | null | undefined): string =>
    (cashierMasked ? maskEmail(value) : value) || "—";
  const searchParams = useRouteSearch();
  const param = (key: string) =>
    typeof searchParams[key] === "string" ? (searchParams[key] as string) : "";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState(() => param("status"));
  const [terminalId, setTerminalId] = useState("");
  const [source, setSource] = useState("");
  const [paymentStatus, setPaymentStatus] = useState(() => param("balance"));
  const [paymentMethod, setPaymentMethod] = useState(() => param("method"));
  const [cashier, setCashier] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [discount, setDiscount] = useState(() => param("discount"));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [collectingSale, setCollectingSale] = useState<PosSale | null>(null);
  const [creditSaleOpen, setCreditSaleOpen] = useState(false);
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [confirmingVoid, setConfirmingVoid] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [voidError, setVoidError] = useState<string | null>(null);

  // Summary-card links carry filter params (?status=, ?balance=, ?method=);
  // apply them whenever the URL changes, including in-page navigation.
  const urlStatus = param("status");
  const urlBalance = param("balance");
  const urlMethod = param("method");
  const urlDiscount = param("discount");
  useEffect(() => {
    setStatus(urlStatus);
    setPaymentStatus(urlBalance);
    setPaymentMethod(urlMethod);
    setDiscount(urlDiscount);
    setPage(1);
  }, [urlStatus, urlBalance, urlMethod, urlDiscount]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const canVoid = user?.permissions.includes("pos.manage") ?? false;
  const canViewProfit =
    user?.permissions.includes("pos.manage") ||
    user?.permissions.includes("report.view") ||
    false;
  const canSell =
    user?.permissions.includes("pos.sales.create") ||
    user?.permissions.includes("pos.manage") ||
    false;
  const canCollect = user?.permissions.includes("pos.sales.create") ?? false;
  const canSellPayments = (sale: PosSale | null) =>
    canCollect &&
    sale !== null &&
    (sale.balance_due ?? 0) > 0.004 &&
    (sale.status === "completed" || sale.status === "partially_returned");
  const voidSale = useVoidPosSale(canVoid ? tenantId : undefined);

  const salesQuery = usePosSales(tenantId, {
    status: status || undefined,
    terminal_id: terminalId || undefined,
    source: source || undefined,
    payment_status: paymentStatus || undefined,
    payment_method: paymentMethod || undefined,
    cashier: mineOnly || cashierMasked ? undefined : cashier || undefined,
    cashier_id: mineOnly || cashierMasked ? user?.id : undefined,
    search: debouncedSearch || undefined,
    discount: discount || undefined,
    page,
    per_page: PER_PAGE,
    from: from || undefined,
    to: to || undefined,
  });
  const creditSalesQuery = usePosSales(tenantId, {
    payment_status: "unpaid,partial",
    cashier_id: cashierMasked ? user?.id : undefined,
    per_page: PER_PAGE,
  });
  const terminalsQuery = usePosTerminals(tenantId);
  const cashiersQuery = usePosSaleCashiers(tenantId);
  const returnsQuery = usePosReturns(tenantId, {
    sale_id: selectedSaleId ?? undefined,
    per_page: 50,
  });
  const customersQuery = usePosCustomers(canSell ? tenantId : undefined, {
    filter: "debtors",
    per_page: 50,
  });
  const detailQuery = usePosSale(tenantId, selectedSaleId);

  const salesPage = salesQuery.data;
  const sales = useMemo(() => salesPage?.sales ?? [], [salesPage]);
  const pagination = salesPage?.pagination ?? {
    current_page: 1,
    per_page: PER_PAGE,
    total: 0,
    last_page: 1,
  };

  const cashiers = cashiersQuery.data ?? [];

  function resetPage() {
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setStatus("");
    setTerminalId("");
    setSource("");
    setPaymentStatus("");
    setPaymentMethod("");
    setCashier("");
    setMineOnly(false);
    setDiscount("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  const openCreditSales = useMemo(
    () => creditSalesQuery.data?.sales ?? [],
    [creditSalesQuery.data],
  );
  const openCreditTotal = creditSalesQuery.data?.pagination.total ?? 0;

  const customersWithBalance = useMemo(() => {
    return customersQuery.data?.customers ?? [];
  }, [customersQuery.data]);

  const creditStats = useMemo(() => {
    const stats = customersQuery.data?.stats ?? {};
    return {
      outstanding: Number(stats.outstanding ?? 0),
      customersOnCredit: Number(stats.debtors ?? 0),
    };
  }, [customersQuery.data]);

  const salesStats = salesPage?.stats ?? {
    total: 0,
    count: 0,
    credit_total: 0,
    returned: 0,
    discount_total: 0,
    discounted_count: 0,
  };

  const detail = detailQuery.data ?? null;
  const money = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : formatMoney(value, detail?.currency ?? "KES");
  const linkedReturns = useMemo(
    () =>
      selectedSaleId
        ? (returnsQuery.data?.returns ?? []).filter(
            (ret) => ret.sale_id === selectedSaleId || ret.sale_reference === detail?.reference,
          )
        : [],
    [returnsQuery.data, selectedSaleId, detail?.reference],
  );

  if (isLoading) return <PageLoader label="Loading…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sales history"
        description="Every transaction recorded at your POS terminals and other sales channels — search, filter, collect credit and inspect receipts."
        actions={
          canSell ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => setRecordPaymentOpen(true)}>
                <HandCoins className="h-4 w-4" /> Record payment
              </Button>
              <Button onClick={() => setCreditSaleOpen(true)}>
                <Plus className="h-4 w-4" /> New credit sale
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-7">
        <StatCard
          label="Sales value"
          value={formatMoney(salesStats.total)}
          hint={`${salesStats.count} transactions`}
          loading={salesQuery.isLoading}
          to="/pos/sales"
        />
        <StatCard
          label="On credit / part-paid"
          value={formatMoney(salesStats.credit_total)}
          hint="Credit & mixed sales"
          loading={salesQuery.isLoading}
          to="/pos/sales?method=credit,mixed"
        />
        <StatCard
          label="Outstanding credit"
          value={formatMoney(creditStats.outstanding)}
          hint={`${creditStats.customersOnCredit} customer${creditStats.customersOnCredit === 1 ? "" : "s"} in debt`}
          icon={<HandCoins />}
          loading={customersQuery.isLoading}
          to="/pos/customers?tab=debts"
          footer={
            <Link to="/pos/customers" search={{ tab: "debts" }} className="font-medium text-ws-gold hover:underline">
              View debtors →
            </Link>
          }
        />
        <StatCard
          label="Customers on credit"
          value={creditStats.customersOnCredit}
          icon={<UserPlus />}
          loading={customersQuery.isLoading}
          to="/pos/customers?tab=debts"
          footer={
            <Link to="/pos/customers" search={{ tab: "debts" }} className="font-medium text-ws-gold hover:underline">
              View debtors →
            </Link>
          }
        />
        <StatCard
          label="Open credit sales"
          value={openCreditTotal}
          icon={<HandCoins />}
          loading={creditSalesQuery.isLoading}
          to="/pos/sales#outstanding-credit"
        />
        <StatCard
          label="Returned sales"
          value={salesStats.returned}
          loading={salesQuery.isLoading}
          to="/pos/sales?status=returned"
        />
        <StatCard
          label="Discounts given"
          value={formatMoney(salesStats.discount_total)}
          hint={`${salesStats.discounted_count} discounted sale${salesStats.discounted_count === 1 ? "" : "s"}`}
          loading={salesQuery.isLoading}
          to="/pos/sales?discount=with"
        />
      </div>

      <Card
        title={`Transactions (${pagination.total})`}
        actions={
          <Button variant="secondary" onClick={clearFilters}>
            Clear filters
          </Button>
        }
      >
        <div className="stagger mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          <div className="col-span-2 md:col-span-1">
          <Field
            label="Search"
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder="Reference, receipt, cashier, customer"
          />
          </div>
          <Select
            label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              resetPage();
            }}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select
            label="Terminal"
            value={terminalId}
            onChange={(e) => {
              setTerminalId(e.target.value);
              resetPage();
            }}
          >
            <option value="">All terminals</option>
            {(terminalsQuery.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
          <Select
            label="Source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              resetPage();
            }}
          >
            {SOURCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select
            label="Balance"
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              resetPage();
            }}
          >
            {BALANCE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select
            label="Sale mode"
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              resetPage();
            }}
          >
            {PAYMENT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            {paymentMethod.includes(",") && (
              <option value={paymentMethod}>Credit &amp; mixed</option>
            )}
          </Select>
          <Select
            label="Discount"
            value={discount}
            onChange={(e) => {
              setDiscount(e.target.value);
              resetPage();
            }}
          >
            <option value="">All sales</option>
            <option value="with">With discount</option>
            <option value="without">No discount</option>
          </Select>
          {!cashierMasked && (
            <Select
              label="Cashier"
              value={mineOnly ? "__mine__" : cashier}
              onChange={(e) => {
                if (e.target.value === "__mine__") {
                  setMineOnly(true);
                  setCashier("");
                } else {
                  setMineOnly(false);
                  setCashier(e.target.value);
                }
                resetPage();
              }}
            >
              <option value="">All cashiers</option>
              {user?.id && <option value="__mine__">My sales</option>}
              {cashiers.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
          )}
          <Field
            label="From"
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              resetPage();
            }}
          />
          <Field
            label="To"
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              resetPage();
            }}
          />
        </div>

        {salesQuery.isLoading ? (
          <PageLoader label="Loading sales…" />
        ) : salesQuery.isError ? (
          <Alert kind="error">
            Sales could not be loaded. Check your permissions and try again.
          </Alert>
        ) : sales.length === 0 ? (
          <EmptyState
            title="No sales found"
            description="Adjust the filters or record a sale from the POS terminal."
          />
        ) : (
          <>
            {/* Card list on phones and small tablets — the wide table needs
                horizontal scrolling, so small screens get tappable cards. */}
            <div className="space-y-3 md:hidden">
              {sales.map((sale) => {
                const discountTotal =
                  sale.discount_amount + (sale.loyalty_discount_amount ?? 0);
                return (
                  <button
                    key={sale.id}
                    type="button"
                    onClick={() => setSelectedSaleId(sale.id)}
                    className="ws-card block w-full p-4 text-left transition hover:border-ws-line-strong"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ws-text">
                          {sale.reference}
                          {sale.receipt_number && (
                            <span className="ml-2 text-xs font-normal text-ws-faint">
                              RCP {sale.receipt_number}
                            </span>
                          )}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-ws-faint">
                          {sale.created_at ? formatDateTime(sale.created_at) : "—"}
                          {sale.terminal_name ? ` · ${sale.terminal_name}` : ""}
                          {sale.source === "external" ? ` · ${sale.channel ?? "External"}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <Badge tone={statusTone(sale.status)}>
                          {sale.status.replaceAll("_", " ")}
                        </Badge>
                        <span className="text-sm font-bold text-ws-text">
                          {formatMoney(sale.total_amount, sale.currency)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ws-muted">
                      <span className="truncate">{salePaymentSummary(sale)}</span>
                      {sale.user && <span className="truncate">· {sale.user}</span>}
                      {sale.customer && (
                        <span className="truncate text-ws-info">· {sale.customer}</span>
                      )}
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      {(sale.balance_due ?? 0) > 0.004 && (
                        <Badge tone="amber">
                          {formatMoney(sale.balance_due ?? 0, sale.currency)} due
                        </Badge>
                      )}
                      {discountTotal > 0.004 && (
                        <span className="text-xs font-medium text-ws-success">
                          −{formatMoney(discountTotal, sale.currency)} discount
                        </span>
                      )}
                      {sale.used_second_price && <Badge tone="blue">2nd price</Badge>}
                      <ChevronRight
                        className="ml-auto h-4 w-4 shrink-0 text-ws-faint"
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="hidden md:block">
            <Table
              headers={[
                "Reference",
                "Date",
                "Terminal / channel",
                "Cashier",
                "Customer",
                "Sale mode",
                "Balance",
                "Status",
                "Discount",
                "Total",
              ]}
            >
              {sales.map((sale) => (
                <tr
                  key={sale.id}
                  onClick={() => setSelectedSaleId(sale.id)}
                  className="cursor-pointer"
                >
                  <td className="px-4 py-3">
                    <div className="font-medium">{sale.reference}</div>
                    {sale.receipt_number && (
                      <div className="text-xs text-ws-faint">Receipt {sale.receipt_number}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {sale.created_at ? formatDateTime(sale.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div>{sale.terminal_name ?? "—"}</div>
                    {sale.source === "external" && (
                      <div className="text-xs text-ws-faint">
                        {sale.channel ?? "External"}
                        {sale.external_reference ? ` · ${sale.external_reference}` : ""}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">{sale.user ?? "—"}</td>
                  <td className="px-4 py-3">{sale.customer ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className="text-sm">{salePaymentSummary(sale)}</span>
                  </td>
                  <td className="px-4 py-3">
                    {(sale.balance_due ?? 0) > 0.004 ? (
                      <Badge tone="amber">
                        {formatMoney(sale.balance_due ?? 0, sale.currency)} due
                      </Badge>
                    ) : (
                      <span className="text-ws-faint">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(sale.status)}>{sale.status.replaceAll("_", " ")}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    {(sale.discount_amount + (sale.loyalty_discount_amount ?? 0)) > 0.004 ? (
                      <span className="font-medium text-emerald-700">
                        -{formatMoney(sale.discount_amount + (sale.loyalty_discount_amount ?? 0), sale.currency)}
                      </span>
                    ) : (
                      <span className="text-ws-faint">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium">
                    {formatMoney(sale.total_amount, sale.currency)}
                    {sale.cost_complete && (
                      <div
                        className={`text-xs font-normal ${
                          (sale.profit_amount ?? 0) >= 0 ? "text-emerald-700" : "text-ws-danger"
                        }`}
                      >
                        {(sale.profit_amount ?? 0) >= 0 ? "Profit" : "Loss"}{" "}
                        {formatMoney(Math.abs(sale.profit_amount ?? 0), sale.currency)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            </div>
            {pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  transactions
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page <= 1}
                    onClick={() => setPage(pagination.current_page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page >= pagination.last_page}
                    onClick={() => setPage(pagination.current_page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8" id="outstanding-credit" style={{ scrollMarginTop: 80 }}>
          <Card
            title="Outstanding credit sales"
            description="Sales with an unpaid or partially paid balance — collect payments here."
          >
            {salesQuery.isLoading ? (
              <PageLoader label="Loading sales…" />
            ) : openCreditSales.length === 0 ? (
              <EmptyState
                title="No outstanding balances"
                description="Credit and part-paid sales will appear here until fully collected."
              />
            ) : (
              <Table headers={["Reference", "Date", "Customer", "Channel", "Total", "Balance", ""]}>
                {openCreditSales.map((sale) => (
                  <tr
                    key={sale.id}
                    onClick={() => setSelectedSaleId(sale.id)}
                    className="cursor-pointer hover:bg-ws-raised/50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{sale.reference}</div>
                      {sale.external_reference && (
                        <div className="text-xs text-ws-faint">Ref {sale.external_reference}</div>
                      )}
                      {sale.receipt_number && (
                        <div className="text-xs text-ws-faint">Receipt {sale.receipt_number}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {sale.created_at ? formatDateTime(sale.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3">{sale.customer ?? "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span>
                          {sale.channel ?? (sale.source === "external" ? "External" : "POS")}
                        </span>
                        {sale.source === "external" && <Badge tone="gray">external</Badge>}
                        {sale.used_second_price && <Badge tone="blue">2nd price</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3">{formatMoney(sale.total_amount, sale.currency)}</td>
                    <td className="px-4 py-3">
                      <Badge tone={paymentStatusTone(sale.payment_status)}>
                        {formatMoney(sale.balance_due ?? 0, sale.currency)} due
                      </Badge>
                      <div className="mt-1 text-xs">
                        {sale.is_overdue ? (
                          <span className="font-medium text-ws-danger">
                            {sale.overdue_days ?? 0}d overdue
                          </span>
                        ) : sale.due_date ? (
                          <span className="text-ws-faint">due {sale.due_date}</span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="secondary"
                        onClick={(event) => {
                          event.stopPropagation();
                          setCollectingSale(sale);
                        }}
                      >
                        Collect
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>

        <div className="lg:col-span-4">
          <Card
            title="Customer balances"
            description="Who owes what, against their credit limit."
            actions={
              customersWithBalance.length > 0 ? (
                <Link
                  to="/pos/customers"
                  search={{ tab: "debts" }}
                  className="text-xs font-medium text-ws-gold hover:underline"
                >
                  View all debtors →
                </Link>
              ) : undefined
            }
          >
            {customersQuery.isLoading ? (
              <PageLoader label="Loading customers…" />
            ) : customersWithBalance.length === 0 ? (
              <EmptyState
                title="No credit outstanding"
                description="Customers with unpaid balances will appear here."
              />
            ) : (
              <ul className="divide-y divide-ws-line">
                {customersWithBalance.map((customer) => {
                  const balance = customer.credit_balance ?? 0;
                  const limit = customer.credit_limit;
                  const overLimit = limit !== null && limit !== undefined && balance > limit;
                  return (
                    <li key={customer.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <Link
                          to="/pos/customers/$customerId"
                          params={{ customerId: customer.id }}
                          className="block truncate text-sm font-medium text-ws-text hover:text-ws-info hover:underline"
                        >
                          {customer.name}
                        </Link>
                        <p className="truncate text-xs text-ws-faint">
                          {customer.phone ? displayPhone(customer.phone) : displayEmail(customer.email)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-ws-danger">
                          {formatMoney(balance)}
                        </p>
                        <p className="text-xs text-ws-faint">
                          {limit !== null && limit !== undefined
                            ? `limit ${formatMoney(limit)}${overLimit ? " · over" : ""}`
                            : "no limit"}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Dialog
        open={selectedSaleId !== null}
        onOpenChange={(open) => !open && setSelectedSaleId(null)}
      >
        <DialogContent className="max-w-4xl">
          <DialogHeader className="sticky top-0 z-10 -mx-6 -mt-6 bg-background px-6 pb-3 pt-6 pr-10">
            <DialogTitle className="flex flex-wrap items-center gap-2">
              <span className="break-all">Sale {detail?.reference ?? ""}</span>
              {detail && (
                <>
                  <Badge tone={statusTone(detail.status)}>
                    {detail.status.replaceAll("_", " ")}
                  </Badge>
                  {detail.payment_status && (
                    <Badge tone={paymentStatusTone(detail.payment_status)}>
                      {detail.payment_status.replaceAll("_", " ")}
                    </Badge>
                  )}
                  {detail.used_second_price && <Badge tone="blue">2nd price used</Badge>}
                </>
              )}
            </DialogTitle>
            <DialogDescription>
              {detail?.created_at ? formatDateTime(detail.created_at) : ""}
              {detail?.branch_name ? ` · ${detail.branch_name}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailQuery.isLoading ? (
            <PageLoader label="Loading sale…" />
          ) : detailQuery.isError || !detail ? (
            <Alert kind="error">This sale could not be loaded.</Alert>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                <div className="min-w-0">
                  <p className="text-xs text-ws-faint">Terminal / channel</p>
                  <p className="break-words">
                    {detail.terminal_name ?? "—"}
                    {detail.source === "external" && (
                      <span className="text-ws-muted">
                        {" "}
                        · {detail.channel ?? "External"}
                        {detail.external_reference ? ` (${detail.external_reference})` : ""}
                      </span>
                    )}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-ws-faint">Cashier</p>
                  <p className="break-words">{detail.user ?? "—"}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-ws-faint">Customer</p>
                  {detail.customer_id ? (
                    <Link
                      to="/pos/customers/$customerId"
                      params={{ customerId: detail.customer_id }}
                      className="break-words text-ws-info hover:underline"
                    >
                      {detail.customer ?? "Customer"}
                    </Link>
                  ) : (
                    <p className="break-words">{detail.customer ?? "—"}</p>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-ws-faint">Paid via</p>
                  <p className="break-words">{salePaymentSummary(detail)}</p>
                </div>
                {detail.activity_name && (
                  <div className="min-w-0">
                    <p className="text-xs text-ws-faint">Activity</p>
                    <p className="break-words">{detail.activity_name}</p>
                  </div>
                )}
                {(detail.receipt || detail.receipt_number) && (
                  <div>
                    <p className="text-xs text-ws-faint">Receipt</p>
                    <SaleReceiptActions
                      sale={detail}
                      tenantId={tenantId}
                      tenantName={user?.current_tenant?.name ?? "BrathaMatu"}
                    />
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold text-ws-text">
                  Items{" "}
                  <span className="text-xs font-normal text-ws-faint">
                    ({detail.items.length} line{detail.items.length === 1 ? "" : "s"})
                  </span>
                </h3>
                <Table
                  headers={[
                    "Product",
                    "Qty",
                    "Unit price",
                    ...(canViewProfit ? ["Cost"] : []),
                    "Discount",
                    "Tax",
                    "Total",
                  ]}
                >
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <ProductImage
                            imageUrl={item.image_url}
                            name={item.product_name}
                            className="h-8 w-8 shrink-0 rounded-md object-cover"
                          />
                          <div className="min-w-0">
                            <div className="truncate font-medium">{item.product_name}</div>
                            <div className="truncate text-xs text-ws-faint">
                              {[item.sku, item.barcode].filter(Boolean).join(" · ") || item.unit}
                              {item.options.length > 0 && ` · ${item.options.join(", ")}`}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-4 py-2">
                        {money(item.unit_price)}
                        {item.price_type === "second" && (
                          <div className="text-xs font-semibold text-indigo-600">2nd price</div>
                        )}
                        {item.price_overridden && (
                          <div className="text-xs text-ws-faint">price edited</div>
                        )}
                      </td>
                      {canViewProfit && (
                        <td className="px-4 py-2">
                          {item.cost_price !== null ? (
                            <div>
                              <div>{money(item.cost_price)}</div>
                              <div className="text-xs text-ws-faint">
                                {money(item.cost_price * item.quantity)} total
                              </div>
                            </div>
                          ) : (
                            <span className="text-ws-faint">—</span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-2">{money(item.discount_amount)}</td>
                      <td className="px-4 py-2">{money(item.tax_amount)}</td>
                      <td className="px-4 py-2 font-medium">{money(item.line_total)}</td>
                    </tr>
                  ))}
                </Table>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ws-text">Payments</h3>
                  {detail.payments.length === 0 ? (
                    <p className="text-sm text-ws-muted">
                      {paymentLabel(detail.payment_method)} · tendered{" "}
                      {detail.cash_tendered !== null ? money(detail.cash_tendered) : "—"}
                      {detail.cash_change !== null && ` · change ${money(detail.cash_change)}`}
                    </p>
                  ) : (
                    <ul className="space-y-1 text-sm">
                      {detail.payments.map((payment) => (
                        <li key={payment.id} className="flex items-start justify-between gap-3">
                          <span className="min-w-0 break-words">
                            {paymentLabel(payment.method)}
                            {payment.method === "mpesa" && payment.mpesa_channel
                              ? ` · ${MPESA_CHANNEL_LABELS[payment.mpesa_channel]}`
                              : ""}
                            {payment.collection_type === "credit_collection"
                              ? " · credit collection"
                              : ""}
                            {payment.status && !["recorded", "confirmed"].includes(payment.status)
                              ? ` · ${payment.status}`
                              : ""}
                            {payment.phone ? ` · ${displayPhone(payment.phone)}` : ""}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                          </span>
                          <span className="shrink-0">{money(payment.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ws-text">Totals</h3>
                  <dl className="space-y-1 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="min-w-0 text-ws-muted">Subtotal</dt>
                      <dd className="shrink-0">{money(detail.subtotal)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="min-w-0 text-ws-muted">Discount</dt>
                      <dd className="shrink-0">-{money(detail.discount_amount)}</dd>
                    </div>
                    {detail.loyalty_discount_amount > 0 && (
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="min-w-0 text-ws-muted">Loyalty discount</dt>
                        <dd className="shrink-0">-{money(detail.loyalty_discount_amount)}</dd>
                      </div>
                    )}
                    {(detail.loyalty_points_redeemed > 0 ||
                      detail.loyalty_points_earned > 0) && (
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-ws-muted">Loyalty points</dt>
                        <dd>
                          {detail.loyalty_points_earned > 0 && `+${detail.loyalty_points_earned} earned`}
                          {detail.loyalty_points_earned > 0 &&
                            detail.loyalty_points_redeemed > 0 &&
                            " · "}
                          {detail.loyalty_points_redeemed > 0 &&
                            `${detail.loyalty_points_redeemed} redeemed`}
                        </dd>
                      </div>
                    )}
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-ws-muted">Tax</dt>
                      <dd>{money(detail.tax_amount)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 font-semibold">
                      <dt>Total</dt>
                      <dd>{money(detail.total_amount)}</dd>
                    </div>
                    {detail.has_cost && (
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-ws-muted">Cost of goods</dt>
                        <dd>{money(detail.cost_total)}</dd>
                      </div>
                    )}
                    {detail.cost_complete ? (
                      <div className="flex items-baseline justify-between gap-3 font-semibold">
                        <dt>{(detail.profit_amount ?? 0) >= 0 ? "Profit" : "Loss"}</dt>
                        <dd
                          className={`text-right ${
                            (detail.profit_amount ?? 0) >= 0
                              ? "text-emerald-700"
                              : "text-ws-danger"
                          }`}
                        >
                          {money(Math.abs(detail.profit_amount ?? 0))}
                          {detail.total_amount > 0 && (
                            <span className="block text-xs font-normal text-ws-faint">
                              {(
                                ((detail.profit_amount ?? 0) / detail.total_amount) *
                                100
                              ).toFixed(1)}
                              % margin
                            </span>
                          )}
                        </dd>
                      </div>
                    ) : (
                      detail.has_cost && (
                        <div className="flex items-baseline justify-between gap-3 text-xs text-ws-faint">
                          <dt>Cost data incomplete</dt>
                          <dd>profit n/a</dd>
                        </div>
                      )
                    )}
                    {(detail.amount_paid ?? 0) > 0 && (
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-ws-muted">Paid</dt>
                        <dd>{money(detail.amount_paid)}</dd>
                      </div>
                    )}
                    {(detail.balance_due ?? 0) > 0.004 && (
                      <div className="flex items-baseline justify-between gap-3 font-medium text-ws-danger">
                        <dt>Balance due</dt>
                        <dd>{money(detail.balance_due)}</dd>
                      </div>
                    )}
                  </dl>
                  {detail.discount_reason && (
                    <p className="mt-2 text-xs text-ws-faint">Discount: {detail.discount_reason}</p>
                  )}
                  {detail.notes && (
                    <p className="mt-2 text-xs text-ws-faint">Notes: {detail.notes}</p>
                  )}
                </div>
              </div>

              {linkedReturns.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ws-text">Linked returns</h3>
                  <ul className="space-y-1 text-sm">
                    {linkedReturns.map((ret) => (
                      <li key={ret.id} className="flex items-baseline justify-between gap-3">
                        <span>
                          {ret.reference} · {ret.status.replaceAll("_", " ")}
                        </span>
                        <span>{money(ret.total_amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {canSellPayments(detail) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ws-gold/40 bg-ws-gold/5 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-ws-text">Collect outstanding balance</p>
                    <p className="text-xs text-ws-muted">
                      {money(detail.balance_due)} still owed on this sale.
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => setCollectingSale(detail)}>
                    Record payment
                  </Button>
                </div>
              )}

              {canVoid && detail.status === "completed" && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ws-line bg-ws-sunken/50 px-4 py-3">
                  <div>
                    <p className="text-sm font-medium text-ws-text">Void this sale</p>
                    <p className="text-xs text-ws-muted">
                      Removes the sale from totals and restores stock to the shelf. This cannot be
                      undone — use a return instead if the customer kept the goods.
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => setConfirmingVoid(true)}>
                    <Ban className="h-4 w-4" /> Void sale
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={confirmingVoid}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmingVoid(false);
            setVoidError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Void sale {detail?.reference}?</AlertDialogTitle>
            <AlertDialogDescription>
              The sale will be marked voided, removed from sales totals and shift reconciliation,
              and every item's stock will be restored. A void receipt is kept for audit. This cannot
              be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {voidError && <Alert kind="error">{voidError}</Alert>}
          <Field
            label="Reason (optional)"
            name="void_reason"
            value={voidReason}
            onChange={(event) => setVoidReason(event.target.value)}
            placeholder="e.g. Entered twice, wrong items, customer left"
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={voidSale.isPending || !selectedSaleId}
              onClick={(event) => {
                event.preventDefault();
                if (!selectedSaleId) return;
                setVoidError(null);
                voidSale.mutate(
                  { saleId: selectedSaleId, reason: voidReason || undefined },
                  {
                    onSuccess: () => {
                      setConfirmingVoid(false);
                      setVoidReason("");
                    },
                    onError: (err) =>
                      setVoidError(
                        err instanceof ApiError ? err.message : "Could not void this sale.",
                      ),
                  },
                );
              }}
            >
              {voidSale.isPending ? "Voiding…" : "Void sale"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CollectPaymentDialog
        tenantId={tenantId}
        sale={collectingSale}
        onClose={() => setCollectingSale(null)}
      />
      {canSell && (
        <NewCreditSaleDialog
          tenantId={tenantId}
          open={creditSaleOpen}
          onOpenChange={setCreditSaleOpen}
        />
      )}
      {canSell && recordPaymentOpen && (
        <RecordCustomerPaymentDialog
          tenantId={tenantId}
          currency="KES"
          onClose={() => setRecordPaymentOpen(false)}
        />
      )}
    </div>
  );
}
