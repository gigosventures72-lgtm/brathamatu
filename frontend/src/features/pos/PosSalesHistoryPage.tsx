import { useEffect, useMemo, useState } from "react";
import { Ban, HandCoins, Plus, UserPlus } from "lucide-react";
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
  usePosSales,
  usePosTerminals,
  useVoidPosSale,
} from "../../lib/pos/hooks";
import {
  CollectPaymentDialog,
  NewCreditSaleDialog,
  RecordCustomerPaymentDialog,
} from "./PosCreditDialogs";
import { SaleReceiptActions } from "./PosCustomerProfilePage";

const PAGE_SIZE = 15;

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

function paymentStatusTone(status: string | null | undefined): "green" | "amber" | "red" | "gray" {
  if (status === "paid") return "green";
  if (status === "partial") return "amber";
  if (status === "unpaid") return "red";
  return "gray";
}

export function PosSalesHistoryPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const searchParams = useRouteSearch();
  const param = (key: string) =>
    typeof searchParams[key] === "string" ? (searchParams[key] as string) : "";

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(() => param("status"));
  const [terminalId, setTerminalId] = useState("");
  const [source, setSource] = useState("");
  const [paymentStatus, setPaymentStatus] = useState(() => param("balance"));
  const [paymentMethod, setPaymentMethod] = useState(() => param("method"));
  const [cashier, setCashier] = useState("");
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
  useEffect(() => {
    setStatus(urlStatus);
    setPaymentStatus(urlBalance);
    setPaymentMethod(urlMethod);
    setPage(1);
  }, [urlStatus, urlBalance, urlMethod]);

  const canVoid = user?.permissions.includes("pos.manage") ?? false;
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
    from: from || undefined,
    to: to || undefined,
  });
  const terminalsQuery = usePosTerminals(tenantId);
  const returnsQuery = usePosReturns(tenantId);
  const customersQuery = usePosCustomers(canSell ? tenantId : undefined);
  const detailQuery = usePosSale(tenantId, selectedSaleId);

  const sales = useMemo(() => salesQuery.data ?? [], [salesQuery.data]);

  const cashiers = useMemo(
    () =>
      [
        ...new Set(sales.map((sale) => sale.user).filter((name): name is string => Boolean(name))),
      ].sort(),
    [sales],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const methods = paymentMethod ? paymentMethod.split(",") : [];
    return sales.filter((sale) => {
      if (methods.length > 0 && !methods.includes(sale.payment_method ?? "")) return false;
      if (cashier && sale.user !== cashier) return false;
      if (!term) return true;
      return [
        sale.reference,
        sale.receipt_number,
        sale.user,
        sale.customer,
        sale.channel,
        sale.external_reference,
      ]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(term));
    });
  }, [sales, search, paymentMethod, cashier]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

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
    setFrom("");
    setTo("");
    setPage(1);
  }

  const openCreditSales = useMemo(() => {
    return sales.filter(
      (sale) =>
        (sale.balance_due ?? 0) > 0.004 &&
        (sale.status === "completed" || sale.status === "partially_returned"),
    );
  }, [sales]);

  const customersWithBalance = useMemo(() => {
    return (customersQuery.data ?? [])
      .filter((customer) => (customer.credit_balance ?? 0) > 0.004)
      .sort((a, b) => (b.credit_balance ?? 0) - (a.credit_balance ?? 0));
  }, [customersQuery.data]);

  const creditStats = useMemo(() => {
    const customers = customersQuery.data ?? [];
    return {
      outstanding: customers.reduce((sum, c) => sum + (c.credit_balance ?? 0), 0),
      customersOnCredit: customers.filter((c) => (c.credit_balance ?? 0) > 0.004).length,
    };
  }, [customersQuery.data]);

  const salesStats = useMemo(() => {
    const billable = sales.filter((sale) => sale.status !== "voided");
    return {
      total: billable.reduce((sum, sale) => sum + (sale.total_amount ?? 0), 0),
      count: billable.length,
      creditTotal: billable
        .filter((sale) => sale.payment_method === "credit" || sale.payment_method === "mixed")
        .reduce((sum, sale) => sum + (sale.total_amount ?? 0), 0),
      returned: sales.filter((sale) => sale.status === "returned").length,
    };
  }, [sales]);

  const detail = detailQuery.data ?? null;
  const money = (value: number | null | undefined) =>
    value === null || value === undefined ? "—" : formatMoney(value, detail?.currency ?? "KES");
  const linkedReturns = useMemo(
    () =>
      selectedSaleId
        ? (returnsQuery.data ?? []).filter(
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

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-6">
        <StatCard
          label="Sales value"
          value={formatMoney(salesStats.total)}
          hint={`${salesStats.count} transactions`}
          loading={salesQuery.isLoading}
          to="/pos/sales"
        />
        <StatCard
          label="On credit / part-paid"
          value={formatMoney(salesStats.creditTotal)}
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
          to="/pos/credit-customers"
          footer={
            <Link to="/pos/credit-customers" className="font-medium text-ws-gold hover:underline">
              View debtors →
            </Link>
          }
        />
        <StatCard
          label="Customers on credit"
          value={creditStats.customersOnCredit}
          icon={<UserPlus />}
          loading={customersQuery.isLoading}
          to="/pos/credit-customers"
          footer={
            <Link to="/pos/credit-customers" className="font-medium text-ws-gold hover:underline">
              View debtors →
            </Link>
          }
        />
        <StatCard
          label="Open credit sales"
          value={openCreditSales.length}
          icon={<HandCoins />}
          loading={salesQuery.isLoading}
          to="/pos/sales#outstanding-credit"
        />
        <StatCard
          label="Returned sales"
          value={salesStats.returned}
          loading={salesQuery.isLoading}
          to="/pos/sales?status=returned"
        />
      </div>

      <Card
        title={`Transactions (${filtered.length})`}
        actions={
          <Button variant="secondary" onClick={clearFilters}>
            Clear filters
          </Button>
        }
      >
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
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
            label="Cashier"
            value={cashier}
            onChange={(e) => {
              setCashier(e.target.value);
              resetPage();
            }}
          >
            <option value="">All cashiers</option>
            {cashiers.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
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
        ) : pageRows.length === 0 ? (
          <EmptyState
            title="No sales found"
            description="Adjust the filters or record a sale from the POS terminal."
          />
        ) : (
          <>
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
                "Total",
              ]}
            >
              {pageRows.map((sale) => (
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
                  <td className="px-4 py-3">{paymentLabel(sale.payment_method)}</td>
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
                  <td className="px-4 py-3 font-medium">
                    {formatMoney(sale.total_amount, sale.currency)}
                  </td>
                </tr>
              ))}
            </Table>
            {pageCount > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {currentPage} of {pageCount} · {filtered.length} transactions
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={currentPage >= pageCount}
                    onClick={() => setPage(currentPage + 1)}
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
                  to="/pos/credit-customers"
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
                          {customer.phone ?? customer.email ?? "—"}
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
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Sale {detail?.reference ?? ""}</DialogTitle>
            <DialogDescription>
              {detail?.created_at ? formatDateTime(detail.created_at) : ""}
            </DialogDescription>
          </DialogHeader>
          {detailQuery.isLoading ? (
            <PageLoader label="Loading sale…" />
          ) : detailQuery.isError || !detail ? (
            <Alert kind="error">This sale could not be loaded.</Alert>
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
                <div>
                  <p className="text-xs text-ws-faint">Terminal / channel</p>
                  <p>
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
                <div>
                  <p className="text-xs text-ws-faint">Cashier</p>
                  <p>{detail.user ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-ws-faint">Customer</p>
                  <p>{detail.customer ?? "—"}</p>
                </div>
                <div>
                  <p className="text-xs text-ws-faint">Status</p>
                  <Badge tone={statusTone(detail.status)}>
                    {detail.status.replaceAll("_", " ")}
                  </Badge>
                </div>
                {detail.activity_name && (
                  <div>
                    <p className="text-xs text-ws-faint">Activity</p>
                    <p>{detail.activity_name}</p>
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
                <h3 className="mb-2 text-sm font-semibold text-ws-text">Items</h3>
                <Table headers={["Product", "Qty", "Unit price", "Discount", "Tax", "Total"]}>
                  {detail.items.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <ProductImage
                            imageUrl={item.image_url}
                            name={item.product_name}
                            className="h-8 w-8 shrink-0 rounded-md object-cover"
                          />
                          <div>
                            <div>{item.product_name}</div>
                            <div className="text-xs text-ws-faint">
                              {[item.sku, item.barcode].filter(Boolean).join(" · ") || item.unit}
                              {item.options.length > 0 && ` · ${item.options.join(", ")}`}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="px-4 py-2">{money(item.unit_price)}</td>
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
                        <li key={payment.id} className="flex justify-between">
                          <span>
                            {paymentLabel(payment.method)}
                            {payment.collection_type === "credit_collection"
                              ? " · credit collection"
                              : ""}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                          </span>
                          <span>{money(payment.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-ws-text">Totals</h3>
                  <dl className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-ws-muted">Subtotal</dt>
                      <dd>{money(detail.subtotal)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ws-muted">Discount</dt>
                      <dd>-{money(detail.discount_amount)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ws-muted">Tax</dt>
                      <dd>{money(detail.tax_amount)}</dd>
                    </div>
                    <div className="flex justify-between font-semibold">
                      <dt>Total</dt>
                      <dd>{money(detail.total_amount)}</dd>
                    </div>
                    {(detail.amount_paid ?? 0) > 0 && (
                      <div className="flex justify-between">
                        <dt className="text-ws-muted">Paid</dt>
                        <dd>{money(detail.amount_paid)}</dd>
                      </div>
                    )}
                    {(detail.balance_due ?? 0) > 0.004 && (
                      <div className="flex justify-between font-medium text-ws-danger">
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
                      <li key={ret.id} className="flex justify-between">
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
          customers={customersQuery.data ?? []}
          currency="KES"
          onClose={() => setRecordPaymentOpen(false)}
        />
      )}
    </div>
  );
}
