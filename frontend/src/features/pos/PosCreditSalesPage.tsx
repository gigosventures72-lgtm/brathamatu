import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { HandCoins, Plus, Search, Trash2, UserPlus } from "lucide-react";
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
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import type { PosCustomer, PosProduct, PosSale } from "../../lib/api/pos";
import {
  useCreatePosExternalSale,
  usePosCustomers,
  usePosProducts,
  usePosSales,
  useRecordPosCustomerPayment,
  useRecordPosSalePayment,
} from "../../lib/pos/hooks";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function paymentStatusTone(status: string | null | undefined): "green" | "amber" | "red" | "gray" {
  if (status === "paid") return "green";
  if (status === "partial") return "amber";
  if (status === "unpaid") return "red";
  return "gray";
}

interface CartLine {
  key: string;
  variant_id: string;
  name: string;
  sku: string | null;
  unit: string;
  quantity: number;
  unit_price: number;
}

type PaymentMode = "credit" | "part" | "paid";

const CHANNEL_SUGGESTIONS = ["WhatsApp", "Phone call", "Online store", "Market / field", "Other"];

export function PosCreditSalesPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canSell = permissions.includes("pos.sales.create") || permissions.includes("pos.manage");

  const [saleDialogOpen, setSaleDialogOpen] = useState(false);
  const [collectSale, setCollectSale] = useState<PosSale | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);

  const salesQuery = usePosSales(canSell ? tenantId : undefined);
  const customersQuery = usePosCustomers(canSell ? tenantId : undefined);

  const openCreditSales = useMemo(() => {
    return (salesQuery.data ?? []).filter(
      (sale) =>
        (sale.balance_due ?? 0) > 0.004 &&
        (sale.status === "completed" || sale.status === "partially_returned"),
    );
  }, [salesQuery.data]);

  const customersWithBalance = useMemo(() => {
    return (customersQuery.data ?? [])
      .filter((customer) => (customer.credit_balance ?? 0) > 0.004)
      .sort((a, b) => (b.credit_balance ?? 0) - (a.credit_balance ?? 0));
  }, [customersQuery.data]);

  const stats = useMemo(() => {
    const customers = customersQuery.data ?? [];
    return {
      outstanding: customers.reduce((sum, c) => sum + (c.credit_balance ?? 0), 0),
      customersOnCredit: customers.filter((c) => (c.credit_balance ?? 0) > 0.004).length,
      openSales: openCreditSales.length,
    };
  }, [customersQuery.data, openCreditSales.length]);

  if (isLoading) return <PageLoader label="Loading…" />;

  if (!canSell) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Credit sales"
          description="Sell on credit and collect outstanding balances."
        />
        <EmptyState
          title="No access"
          description="You do not have permission to manage credit sales. Ask a manager for access."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Point of sale"
        title="Credit sales"
        description="Record sales on credit or from other sales channels, then collect outstanding balances."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setPaymentOpen(true)}>
              <HandCoins className="h-4 w-4" /> Record payment
            </Button>
            <Button onClick={() => setSaleDialogOpen(true)}>
              <Plus className="h-4 w-4" /> New credit sale
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Outstanding credit"
          value={formatMoney(stats.outstanding)}
          icon={<HandCoins />}
          loading={customersQuery.isLoading}
        />
        <StatCard
          label="Customers on credit"
          value={stats.customersOnCredit}
          icon={<UserPlus />}
          loading={customersQuery.isLoading}
        />
        <StatCard
          label="Open credit sales"
          value={stats.openSales}
          icon={<HandCoins />}
          loading={salesQuery.isLoading}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card
            title="Outstanding credit sales"
            description="Sales with an unpaid or partially paid balance."
          >
            {salesQuery.isLoading ? (
              <PageLoader label="Loading sales…" />
            ) : salesQuery.isError ? (
              <Alert kind="error">
                {salesQuery.error instanceof ApiError
                  ? salesQuery.error.message
                  : "Could not load sales."}
              </Alert>
            ) : openCreditSales.length === 0 ? (
              <EmptyState
                title="No outstanding balances"
                description="Credit sales and part-paid sales will appear here until fully collected."
              />
            ) : (
              <Table headers={["Reference", "Date", "Customer", "Channel", "Total", "Balance", ""]}>
                {openCreditSales.map((sale) => (
                  <tr key={sale.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3">
                      <div className="font-medium">{sale.reference}</div>
                      {sale.external_reference && (
                        <div className="text-xs text-ws-faint">Ref {sale.external_reference}</div>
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
                      <Button variant="secondary" onClick={() => setCollectSale(sale)}>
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
          <Card title="Customer balances" description="Who owes what, against their credit limit.">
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

      <NewCreditSaleDialog
        tenantId={tenantId}
        open={saleDialogOpen}
        onOpenChange={setSaleDialogOpen}
      />
      <CollectPaymentDialog
        tenantId={tenantId}
        sale={collectSale}
        onClose={() => setCollectSale(null)}
      />
      {paymentOpen && (
        <RecordCustomerPaymentDialog
          tenantId={tenantId}
          customers={customersQuery.data ?? []}
          currency="KES"
          onClose={() => setPaymentOpen(false)}
        />
      )}
    </div>
  );
}

export function NewCreditSaleDialog({
  tenantId,
  open,
  onOpenChange,
  defaultCustomerId,
}: {
  tenantId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCustomerId?: string;
}) {
  const createSale = useCreatePosExternalSale(tenantId);
  const customersQuery = usePosCustomers(tenantId, undefined);

  const [customerId, setCustomerId] = useState(defaultCustomerId ?? "");
  const [channel, setChannel] = useState("");
  const [externalReference, setExternalReference] = useState("");
  const [soldAt, setSoldAt] = useState("");
  const [creditDueDate, setCreditDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [taxAmount, setTaxAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("credit");
  const [paidMethod, setPaidMethod] = useState<"cash" | "mpesa" | "card">("cash");
  const [paidAmount, setPaidAmount] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const productsQuery = usePosProducts(
    open ? tenantId : undefined,
    { search: debouncedSearch || undefined, perPage: 20 },
    open && debouncedSearch.trim().length > 0,
  );

  const customers = customersQuery.data ?? [];

  const subtotal = useMemo(
    () => lines.reduce((sum, line) => sum + line.quantity * line.unit_price, 0),
    [lines],
  );
  const tax = useMemo(() => {
    const parsed = Number(taxAmount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [taxAmount]);
  const total = Math.round((subtotal + tax) * 100) / 100;

  const paid = useMemo(() => {
    const parsed = Number(paidAmount);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
  }, [paidAmount]);
  const creditPortion =
    paymentMode === "credit"
      ? total
      : paymentMode === "part"
        ? Math.round((total - paid) * 100) / 100
        : 0;

  const selectedCustomer = customers.find((customer) => customer.id === customerId);

  function addVariant(product: PosProduct, variantId: string) {
    const variant = product.variants.find((item) => item.id === variantId);
    if (!variant) return;
    const price = variant.selling_price ?? 0;
    setLines((current) => {
      const existing = current.find((line) => line.variant_id === variant.id);
      if (existing) {
        return current.map((line) =>
          line.variant_id === variant.id ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [
        ...current,
        {
          key: `${variant.id}-${Date.now()}`,
          variant_id: variant.id,
          name: product.name + (variant.name ? ` — ${variant.name}` : ""),
          sku: variant.sku || product.sku || null,
          unit: variant.base_unit ?? "pcs",
          quantity: 1,
          unit_price: price,
        },
      ];
    });
  }

  function updateLine(key: string, patch: Partial<CartLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function reset() {
    setCustomerId(defaultCustomerId ?? "");
    setChannel("");
    setExternalReference("");
    setSoldAt("");
    setCreditDueDate("");
    setNotes("");
    setTaxAmount("");
    setPaymentMode("credit");
    setPaidMethod("cash");
    setPaidAmount("");
    setCashTendered("");
    setLines([]);
    setSearch("");
    setDebouncedSearch("");
    setError(null);
  }

  function submit() {
    setError(null);
    if (lines.length === 0) {
      setError("Add at least one item.");
      return;
    }
    if (total <= 0) {
      setError("The sale total must be greater than zero.");
      return;
    }
    if (lines.some((line) => line.unit_price <= 0)) {
      setError("Every item needs a selling price greater than zero.");
      return;
    }
    if (creditPortion > 0 && !customerId) {
      setError("Select a customer to sell on credit.");
      return;
    }
    if (paymentMode === "part" && (paid <= 0 || paid >= total)) {
      setError("The paid amount must be more than zero and less than the total.");
      return;
    }

    const items = lines.map((line) => ({
      variant_id: line.variant_id,
      quantity: line.quantity,
      unit_price: line.unit_price,
    }));

    let payload: Parameters<typeof createSale.mutate>[0];
    if (paymentMode === "credit") {
      payload = { payment_method: "credit", customer_id: customerId || undefined, items };
    } else if (paymentMode === "part") {
      payload = {
        payment_method: "mixed",
        customer_id: customerId || undefined,
        payments: [
          { method: paidMethod, amount: paid },
          { method: "credit" as const, amount: creditPortion },
        ],
        items,
      };
    } else {
      payload = {
        payment_method: paidMethod,
        customer_id: customerId || undefined,
        items,
      };
      if (paidMethod === "cash") {
        const tendered = Number(cashTendered);
        payload.cash_tendered = Number.isFinite(tendered) && tendered >= total ? tendered : total;
      }
    }

    payload = {
      ...payload,
      channel: channel.trim() || undefined,
      external_reference: externalReference.trim() || undefined,
      sold_at: soldAt ? new Date(`${soldAt}T12:00:00`).toISOString() : undefined,
      credit_due_date: creditDueDate || undefined,
      tax_amount: tax > 0 ? tax : undefined,
      notes: notes.trim() || undefined,
    };

    createSale.mutate(payload, {
      onSuccess: () => {
        reset();
        onOpenChange(false);
      },
      onError: (err) => setError(errorText(err, "Could not record the sale.")),
    });
  }

  const productResults = productsQuery.data?.products ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New credit sale</DialogTitle>
          <DialogDescription>
            Record a sale from another channel — on credit, part-paid, or paid in full.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert kind="error">{error}</Alert>}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Select
            label="Customer"
            value={customerId}
            onChange={(event) => setCustomerId(event.target.value)}
            required={creditPortion > 0}
            hint={
              creditPortion > 0 ? "Required when any part of the sale is on credit." : undefined
            }
          >
            <option value="">Walk-in / no customer</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}
                {(customer.credit_balance ?? 0) > 0
                  ? ` · owes ${formatMoney(customer.credit_balance ?? 0)}`
                  : ""}
              </option>
            ))}
          </Select>
          <Select
            label="Sales channel"
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
          >
            <option value="">Select a channel…</option>
            {CHANNEL_SUGGESTIONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          <Field
            label="External reference"
            name="external_reference"
            value={externalReference}
            onChange={(event) => setExternalReference(event.target.value)}
            placeholder="Order #, invoice no., chat ref…"
          />
          <Field
            label="Sale date"
            name="sold_at"
            type="date"
            value={soldAt}
            onChange={(event) => setSoldAt(event.target.value)}
            hint="Defaults to now if left blank."
          />
          {creditPortion > 0 && (
            <Field
              label="Payment due date"
              name="credit_due_date"
              type="date"
              value={creditDueDate}
              onChange={(event) => setCreditDueDate(event.target.value)}
              hint="Optional — defaults to 30 days after the sale for overdue tracking."
            />
          )}
        </div>

        <div>
          <label className="ws-field-label mb-1.5 block text-[13px] font-medium text-ws-muted">
            Products
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-faint" />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setDebouncedSearch(event.target.value);
              }}
              placeholder="Search products to add…"
              aria-label="Search products"
              className="w-full rounded-xl border border-ws-line-strong bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
            />
          </div>
          {debouncedSearch.trim().length > 0 && (
            <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-ws-line">
              {productsQuery.isLoading ? (
                <p className="px-4 py-3 text-sm text-ws-muted">Searching…</p>
              ) : productResults.length === 0 ? (
                <p className="px-4 py-3 text-sm text-ws-muted">No products match.</p>
              ) : (
                productResults.map((product) => (
                  <div key={product.id} className="border-b border-ws-line last:border-0">
                    {product.variants.map((variant) => (
                      <button
                        key={variant.id}
                        type="button"
                        onClick={() => addVariant(product, variant.id)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-ws-raised/60"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-ws-text">
                            {product.name}
                            {variant.name ? ` — ${variant.name}` : ""}
                          </span>
                          <span className="block truncate text-xs text-ws-faint">
                            {[variant.sku || product.sku, variant.base_unit]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span className="shrink-0 font-medium text-ws-text">
                          {variant.selling_price !== null
                            ? formatMoney(variant.selling_price)
                            : "no price"}
                        </span>
                      </button>
                    ))}
                  </div>
                ))
              )}
            </div>
          )}

          {lines.length > 0 && (
            <div className="mt-3">
              <Table headers={["Item", "Qty", "Unit price", "Total", ""]}>
                {lines.map((line) => (
                  <tr key={line.key}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{line.name}</div>
                      {line.sku && <div className="text-xs text-ws-faint">{line.sku}</div>}
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0.001}
                        step="any"
                        value={line.quantity}
                        onChange={(event) =>
                          updateLine(line.key, {
                            quantity: Math.max(0.001, Number(event.target.value) || 0.001),
                          })
                        }
                        className="w-20 rounded-lg border border-ws-line-strong bg-ws-sunken px-2 py-1 text-sm"
                        aria-label={`Quantity for ${line.name}`}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={line.unit_price}
                        onChange={(event) =>
                          updateLine(line.key, {
                            unit_price: Math.max(0, Number(event.target.value) || 0),
                          })
                        }
                        className="w-28 rounded-lg border border-ws-line-strong bg-ws-sunken px-2 py-1 text-sm"
                        aria-label={`Unit price for ${line.name}`}
                      />
                    </td>
                    <td className="px-4 py-2 font-medium">
                      {formatMoney(line.quantity * line.unit_price)}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setLines((current) => current.filter((item) => item.key !== line.key))
                        }
                        aria-label={`Remove ${line.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-ws-line p-4">
            <p className="text-sm font-semibold text-ws-text">Payment</p>
            <Select
              label="Payment method"
              value={paymentMode}
              onChange={(event) => setPaymentMode(event.target.value as PaymentMode)}
            >
              <option value="credit">Credit — customer pays later</option>
              <option value="part">Part paid now, rest on credit</option>
              <option value="paid">Paid in full now</option>
            </Select>

            {(paymentMode === "part" || paymentMode === "paid") && (
              <Select
                label="Paid via"
                value={paidMethod}
                onChange={(event) => setPaidMethod(event.target.value as "cash" | "mpesa" | "card")}
              >
                <option value="cash">Cash</option>
                <option value="mpesa">M-Pesa</option>
                <option value="card">Card</option>
              </Select>
            )}

            {paymentMode === "part" && (
              <Field
                label="Amount paid now"
                name="paid_amount"
                type="number"
                min={0}
                step="any"
                value={paidAmount}
                onChange={(event) => setPaidAmount(event.target.value)}
                placeholder={total > 0 ? total.toFixed(2) : "0.00"}
                hint={`Remaining on credit: ${formatMoney(Math.max(0, creditPortion))}`}
              />
            )}

            {paymentMode === "paid" && paidMethod === "cash" && (
              <Field
                label="Cash tendered"
                name="cash_tendered"
                type="number"
                min={0}
                step="any"
                value={cashTendered}
                onChange={(event) => setCashTendered(event.target.value)}
                hint="Defaults to the exact total."
              />
            )}
          </div>

          <div className="space-y-4 rounded-xl border border-ws-line p-4">
            <p className="text-sm font-semibold text-ws-text">Summary</p>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-ws-muted">Items</dt>
                <dd>{lines.length}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ws-muted">Subtotal</dt>
                <dd>{formatMoney(subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ws-muted">Tax</dt>
                <dd>{formatMoney(tax)}</dd>
              </div>
              <div className="flex justify-between border-t border-ws-line pt-2 font-semibold">
                <dt>Total</dt>
                <dd>{formatMoney(total)}</dd>
              </div>
              {creditPortion > 0 && (
                <div className="flex justify-between text-ws-danger">
                  <dt>On credit</dt>
                  <dd className="font-medium">{formatMoney(creditPortion)}</dd>
                </div>
              )}
              {selectedCustomer && (selectedCustomer.credit_balance ?? 0) > 0 && (
                <p className="pt-1 text-xs text-ws-faint">
                  {selectedCustomer.name} already owes{" "}
                  {formatMoney(selectedCustomer.credit_balance ?? 0)}
                  {selectedCustomer.credit_limit != null
                    ? ` (limit ${formatMoney(selectedCustomer.credit_limit)})`
                    : ""}
                  .
                </p>
              )}
            </dl>
            <Field
              label="Tax amount"
              name="tax_amount"
              type="number"
              min={0}
              step="any"
              value={taxAmount}
              onChange={(event) => setTaxAmount(event.target.value)}
              placeholder="0.00"
            />
            <Field
              label="Notes"
              name="notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional note…"
            />
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={createSale.isPending} disabled={lines.length === 0}>
            Record sale
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function CollectPaymentDialog({
  tenantId,
  sale,
  onClose,
}: {
  tenantId: string | undefined;
  sale: PosSale | null;
  onClose: () => void;
}) {
  const recordPayment = useRecordPosSalePayment(tenantId);
  const [method, setMethod] = useState<"cash" | "mpesa" | "card">("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);

  const balance = sale?.balance_due ?? 0;

  function submit() {
    if (!sale) return;
    setError(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    recordPayment.mutate(
      {
        saleId: sale.id,
        input: {
          method,
          amount: Math.round(value * 100) / 100,
          reference: reference.trim() || undefined,
          phone: method === "mpesa" ? phone.trim() || undefined : undefined,
        },
      },
      {
        onSuccess: () => {
          setAmount("");
          setReference("");
          setPhone("");
          setError(null);
          onClose();
        },
        onError: (err) => setError(errorText(err, "Could not record the payment.")),
      },
    );
  }

  return (
    <Dialog
      open={sale !== null}
      onOpenChange={(next) => {
        if (!next) {
          setAmount("");
          setReference("");
          setPhone("");
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Collect payment</DialogTitle>
          <DialogDescription>
            {sale ? `${sale.reference} · ${sale.customer ?? "Walk-in"}` : ""}
          </DialogDescription>
        </DialogHeader>

        {error && <Alert kind="error">{error}</Alert>}

        {sale && (
          <div className="space-y-4">
            <dl className="grid grid-cols-3 gap-3 rounded-xl bg-ws-sunken/60 p-3 text-sm">
              <div>
                <dt className="text-xs text-ws-faint">Total</dt>
                <dd className="font-medium">{formatMoney(sale.total_amount, sale.currency)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ws-faint">Paid</dt>
                <dd className="font-medium">{formatMoney(sale.amount_paid ?? 0, sale.currency)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ws-faint">Balance</dt>
                <dd className="font-semibold text-ws-danger">
                  {formatMoney(balance, sale.currency)}
                </dd>
              </div>
            </dl>

            <Select
              label="Method"
              value={method}
              onChange={(event) => setMethod(event.target.value as "cash" | "mpesa" | "card")}
            >
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="card">Card</option>
            </Select>
            <Field
              label="Amount"
              name="amount"
              type="number"
              min={0}
              step="any"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={balance.toFixed(2)}
              hint="Amounts above the balance become credit on the customer's account."
            />
            {method === "mpesa" && (
              <Field
                label="M-Pesa phone"
                name="phone"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="07XX XXX XXX"
              />
            )}
            <Field
              label="Reference"
              name="reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="Receipt / transaction ref (optional)"
            />
            {method === "cash" && (
              <p className="text-xs text-ws-faint">
                Cash collections are recorded against your currently open shift.
              </p>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={submit} loading={recordPayment.isPending}>
                Record payment
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RecordCustomerPaymentDialog({
  tenantId,
  customer,
  customers,
  currency = "KES",
  onClose,
}: {
  tenantId: string | undefined;
  /** Fixed customer (profile page). Omit to let the user pick one. */
  customer?: PosCustomer | null;
  /** Customer options shown when no fixed customer is provided. */
  customers?: PosCustomer[];
  currency?: string;
  onClose: () => void;
}) {
  const recordPayment = useRecordPosCustomerPayment(tenantId);
  const [selectedId, setSelectedId] = useState(customer?.id ?? "");
  const [method, setMethod] = useState<"cash" | "mpesa" | "card">("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const activeCustomer =
    customer ?? (customers ?? []).find((item) => item.id === selectedId) ?? null;

  function submit() {
    if (!activeCustomer) {
      setError("Select a customer first.");
      return;
    }
    setError(null);
    setResult(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    recordPayment.mutate(
      {
        customerId: activeCustomer.id,
        input: {
          method,
          amount: Math.round(value * 100) / 100,
          reference: reference.trim() || undefined,
          phone: method === "mpesa" ? phone.trim() || undefined : undefined,
        },
      },
      {
        onSuccess: (data) => {
          const parts = [`Balance: ${formatMoney(data.balance, currency)}`];
          if (data.allocated.length > 0) {
            parts.push(
              `${data.allocated.length} invoice${data.allocated.length === 1 ? "" : "s"} settled`,
            );
          }
          if (data.unallocated > 0.004) {
            parts.push(`${formatMoney(data.unallocated, currency)} kept as account credit`);
          }
          setResult(parts.join(" · "));
          setAmount("");
          setReference("");
          setPhone("");
        },
        onError: (err) => setError(errorText(err, "Could not record the payment.")),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            Record payment{activeCustomer ? ` — ${activeCustomer.name}` : ""}
          </DialogTitle>
          <DialogDescription>
            Applies to the oldest unpaid invoices first; any surplus stays on the account.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert kind="error">{error}</Alert>}
        {result && <Alert kind="success">{result}</Alert>}

        {!customer && (
          <Select
            label="Customer"
            value={selectedId}
            onChange={(event) => {
              setSelectedId(event.target.value);
              setResult(null);
            }}
          >
            <option value="">Select a customer…</option>
            {(customers ?? []).map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
                {(item.credit_balance ?? 0) > 0.004
                  ? ` — owes ${formatMoney(item.credit_balance ?? 0, currency)}`
                  : ""}
              </option>
            ))}
          </Select>
        )}

        <Select
          label="Method"
          value={method}
          onChange={(event) => setMethod(event.target.value as "cash" | "mpesa" | "card")}
        >
          <option value="cash">Cash</option>
          <option value="mpesa">M-Pesa</option>
          <option value="card">Card</option>
        </Select>
        <Field
          label="Amount"
          name="customer_payment_amount"
          type="number"
          min={0}
          step="any"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0.00"
        />
        {method === "mpesa" && (
          <Field
            label="M-Pesa phone"
            name="customer_payment_phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="07XX XXX XXX"
          />
        )}
        <Field
          label="Reference"
          name="customer_payment_reference"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder="Receipt / transaction ref (optional)"
        />
        {method === "cash" && (
          <p className="text-xs text-ws-faint">
            Cash collections are recorded against your currently open shift.
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {result ? "Done" : "Cancel"}
          </Button>
          <Button onClick={submit} loading={recordPayment.isPending} disabled={!activeCustomer}>
            Record payment
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
