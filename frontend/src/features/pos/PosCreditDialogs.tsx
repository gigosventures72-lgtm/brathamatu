import { useEffect, useMemo, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import { Alert, Button, Field, Select, Table } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatMoney } from "../../lib/formatting";
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";
import { atOrBelowCostPrice, variantCostPrice } from "../../lib/pricing";
import type { PosCustomer, PosProduct, PosSale } from "../../lib/api/pos";
import {
  useCreatePosExternalSale,
  usePosCustomers,
  usePosProducts,
  useRecordPosCustomerPayment,
  useRecordPosSalePayment,
} from "../../lib/pos/hooks";
import {
  MpesaChannelSelect,
  useMpesaChannelInfo,
  type MpesaChannel,
} from "./MpesaChannelSelect";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/**
 * Searchable customer picker backed by the paginated customers endpoint —
 * safe for tenants with tens of thousands of customer records.
 */
function CustomerCombobox({
  tenantId,
  customer,
  onSelect,
  label,
  hint,
  required,
  placeholder = "Search by name, phone, email or customer number…",
}: {
  tenantId: string | undefined;
  customer: PosCustomer | null;
  onSelect: (customer: PosCustomer | null) => void;
  label: string;
  hint?: string;
  required?: boolean;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const { data: user } = useCurrentUser();
  const displayPhone = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskPhoneNumber(value) || null : (value ?? null);
  const displayEmail = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskEmail(value) || null : (value ?? null);
  const search = usePosCustomers(tenantId, {
    search: debounced || undefined,
    per_page: 20,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const results = search.data?.customers ?? [];

  return (
    <div className="space-y-1.5">
      <label className="block text-[13px] font-medium text-ws-muted">
        {label}
        {required ? <span className="text-ws-danger"> *</span> : null}
      </label>
      {customer ? (
        <div className="flex items-center justify-between rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm">
          <span className="font-medium text-ws-text">
            {customer.name}
            {(customer.credit_balance ?? 0) > 0.004 ? (
              <span className="ml-2 text-xs font-normal text-ws-danger">
                owes {formatMoney(customer.credit_balance ?? 0)}
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => {
              onSelect(null);
              setQuery("");
            }}
            className="text-xs text-ws-muted underline hover:text-ws-text"
          >
            Clear
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            placeholder={placeholder}
            className="w-full rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none"
          />
          {open && (
            <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-ws-line-strong bg-ws-surface shadow-lg">
              {results.length === 0 ? (
                <p className="px-3 py-2 text-sm text-ws-faint">
                  {search.isLoading ? "Searching…" : "No matching customers"}
                </p>
              ) : (
                results.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onSelect(item);
                      setQuery("");
                      setOpen(false);
                    }}
                    className="block w-full px-3 py-2 text-left text-sm text-ws-text hover:bg-ws-raised"
                  >
                    <span className="font-medium">{item.name}</span>
                    <span className="ml-2 text-xs text-ws-faint">
                      {[item.customer_number, displayPhone(item.phone), displayEmail(item.email)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {(item.credit_balance ?? 0) > 0.004 ? (
                      <span className="ml-2 text-xs text-ws-danger">
                        owes {formatMoney(item.credit_balance ?? 0)}
                      </span>
                    ) : null}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
      {hint ? <p className="text-xs text-ws-faint">{hint}</p> : null}
    </div>
  );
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

export function NewCreditSaleDialog({
  tenantId,
  open,
  onOpenChange,
  defaultCustomer,
}: {
  tenantId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultCustomer?: PosCustomer | null;
}) {
  const createSale = useCreatePosExternalSale(tenantId);

  const [customer, setCustomer] = useState<PosCustomer | null>(defaultCustomer ?? null);
  const customerId = customer?.id ?? "";
  const [channel, setChannel] = useState("");
  const [externalReference, setExternalReference] = useState("");
  const [soldAt, setSoldAt] = useState("");
  const [creditDueDate, setCreditDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [taxAmount, setTaxAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("credit");
  const [paidMethod, setPaidMethod] = useState<"cash" | "mpesa" | "card">("cash");
  const [paidMpesaChannel, setPaidMpesaChannel] = useState<MpesaChannel>("stk");
  const [paidMpesaReference, setPaidMpesaReference] = useState("");
  const [paidAmount, setPaidAmount] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const mpesaInfo = useMpesaChannelInfo(tenantId);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const localDateString = (offsetDays: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offsetDays);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  };
  const todayString = localDateString(0);
  const minDueDate = localDateString(1);

  const productsQuery = usePosProducts(
    open ? tenantId : undefined,
    { search: debouncedSearch || undefined, perPage: 20 },
    open && debouncedSearch.trim().length > 0,
  );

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

  const selectedCustomer = customer;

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
    setSearch("");
    setDebouncedSearch("");
  }

  function updateLine(key: string, patch: Partial<CartLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function reset() {
    setCustomer(defaultCustomer ?? null);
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
    if (creditDueDate && creditDueDate <= todayString) {
      setError("Payment due date must be a future date.");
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
          {
            method: paidMethod,
            amount: paid,
            ...(paidMethod === "mpesa"
              ? {
                  mpesa_channel: paidMpesaChannel,
                  reference: paidMpesaReference.trim() || undefined,
                }
              : {}),
          },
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
      if (paidMethod === "mpesa") {
        payload.mpesa_channel = paidMpesaChannel;
        payload.mpesa_reference =
          paidMpesaChannel !== "stk" ? paidMpesaReference.trim() || undefined : undefined;
      }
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
          <CustomerCombobox
            tenantId={tenantId}
            customer={customer}
            onSelect={setCustomer}
            label="Customer"
            required={creditPortion > 0}
            hint={
              creditPortion > 0 ? "Required when any part of the sale is on credit." : undefined
            }
          />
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
              min={minDueDate}
              value={creditDueDate}
              onChange={(event) => setCreditDueDate(event.target.value)}
              hint="Must be a future date — defaults to 30 days after the sale for overdue tracking."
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
                    {product.variants.map((variant) => {
                      const belowCost = atOrBelowCostPrice(
                        variant.selling_price,
                        variantCostPrice(variant.attributes, product.cost_price),
                      );
                      return (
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
                          <span
                            className={`shrink-0 font-medium ${belowCost ? "text-ws-danger" : "text-ws-text"}`}
                            title={belowCost ? "Selling price is at or below cost" : undefined}
                          >
                            {variant.selling_price !== null
                              ? formatMoney(variant.selling_price)
                              : "no price"}
                          </span>
                        </button>
                      );
                    })}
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

            {(paymentMode === "part" || paymentMode === "paid") && paidMethod === "mpesa" && (
              <>
                <MpesaChannelSelect
                  value={paidMpesaChannel}
                  onChange={setPaidMpesaChannel}
                  info={mpesaInfo}
                  name="paid_mpesa_channel"
                  stkHint="Recorded as an STK payment — no prompt is sent from this screen."
                />
                {paidMpesaChannel !== "stk" && (
                  <Field
                    label="M-Pesa confirmation code"
                    name="paid_mpesa_reference"
                    value={paidMpesaReference}
                    onChange={(event) => setPaidMpesaReference(event.target.value)}
                    placeholder="e.g. QGH7X2KM4P"
                  />
                )}
              </>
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
  const [mpesaChannel, setMpesaChannel] = useState<MpesaChannel>("stk");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mpesaInfo = useMpesaChannelInfo(tenantId);

  const balance = sale?.balance_due ?? 0;

  function submit() {
    if (!sale) return;
    setError(null);
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a payment amount greater than zero.");
      return;
    }
    if (method === "mpesa" && mpesaChannel === "stk" && phone.trim() === "") {
      setError("Enter the customer's M-Pesa phone number to send the STK push.");
      return;
    }
    recordPayment.mutate(
      {
        saleId: sale.id,
        input: {
          method,
          amount: Math.round(value * 100) / 100,
          reference: reference.trim() || undefined,
          phone: method === "mpesa" && mpesaChannel === "stk" ? phone.trim() || undefined : undefined,
          mpesa_channel: method === "mpesa" ? mpesaChannel : undefined,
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
              <MpesaChannelSelect
                value={mpesaChannel}
                onChange={setMpesaChannel}
                info={mpesaInfo}
                name="collect_mpesa_channel"
              />
            )}
            {method === "mpesa" && mpesaChannel === "stk" && (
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
  currency = "KES",
  onClose,
}: {
  tenantId: string | undefined;
  /** Fixed customer (profile page). Omit to let the user pick one. */
  customer?: PosCustomer | null;
  currency?: string;
  onClose: () => void;
}) {
  const recordPayment = useRecordPosCustomerPayment(tenantId);
  const [pickedCustomer, setPickedCustomer] = useState<PosCustomer | null>(null);
  const [method, setMethod] = useState<"cash" | "mpesa" | "card" | "mixed">("cash");
  const [mpesaChannel, setMpesaChannel] = useState<MpesaChannel>("stk");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [phone, setPhone] = useState("");
  const [split, setSplit] = useState<
    Array<{
      method: "cash" | "mpesa" | "card";
      amount: string;
      reference: string;
      phone: string;
      mpesa_channel: MpesaChannel;
    }>
  >([
    { method: "cash", amount: "", reference: "", phone: "", mpesa_channel: "stk" },
    { method: "mpesa", amount: "", reference: "", phone: "", mpesa_channel: "stk" },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const mpesaInfo = useMpesaChannelInfo(tenantId);

  const activeCustomer = customer ?? pickedCustomer;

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
    if (method === "mpesa" && mpesaChannel === "stk" && phone.trim() === "") {
      setError("Enter the customer's M-Pesa phone number to send the STK push.");
      return;
    }
    if (
      method === "mixed" &&
      split.some((row) => row.method === "mpesa" && row.mpesa_channel === "stk" && !row.phone.trim())
    ) {
      setError("Enter the M-Pesa phone number for every STK tender.");
      return;
    }

    let input:
      | {
          method: "cash" | "mpesa" | "card";
          amount: number;
          reference?: string;
          phone?: string;
          mpesa_channel?: MpesaChannel;
        }
      | {
          payments: Array<{
            method: "cash" | "mpesa" | "card";
            amount: number;
            reference?: string;
            phone?: string;
            mpesa_channel?: MpesaChannel;
          }>;
        };
    if (method === "mixed") {
      const tenders = split.map((row) => ({
        method: row.method,
        amount: Math.round(Number(row.amount || 0) * 100) / 100,
        reference: row.reference.trim() || undefined,
        phone:
          row.method === "mpesa" && row.mpesa_channel === "stk"
            ? row.phone.trim() || undefined
            : undefined,
        mpesa_channel: row.method === "mpesa" ? row.mpesa_channel : undefined,
      }));
      if (tenders.some((tender) => !Number.isFinite(tender.amount) || tender.amount <= 0)) {
        setError("Enter an amount greater than zero for every split tender.");
        return;
      }
      if (new Set(tenders.map((tender) => tender.method)).size !== tenders.length) {
        setError("Each split tender must use a different payment method.");
        return;
      }
      const splitTotal = tenders.reduce((sum, tender) => sum + tender.amount, 0);
      if (Math.abs(splitTotal - value) > 0.005) {
        setError(
          `Split tenders total ${formatMoney(splitTotal, currency)} — they must equal the payment amount ${formatMoney(value, currency)}.`,
        );
        return;
      }
      input = { payments: tenders };
    } else {
      input = {
        method,
        amount: Math.round(value * 100) / 100,
        reference: reference.trim() || undefined,
        phone:
          method === "mpesa" && mpesaChannel === "stk" ? phone.trim() || undefined : undefined,
        mpesa_channel: method === "mpesa" ? mpesaChannel : undefined,
      };
    }

    recordPayment.mutate(
      {
        customerId: activeCustomer.id,
        input,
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
          if (data.mpesa?.message) {
            parts.push(data.mpesa.message);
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
          <CustomerCombobox
            tenantId={tenantId}
            customer={pickedCustomer}
            onSelect={(item) => {
              setPickedCustomer(item);
              setResult(null);
            }}
            label="Customer"
            required
          />
        )}

        <Select
          label="Method"
          value={method}
          onChange={(event) => setMethod(event.target.value as typeof method)}
        >
          <option value="cash">Cash</option>
          <option value="mpesa">M-Pesa</option>
          <option value="card">Card</option>
          <option value="mixed">Mixed (split tender)</option>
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
        {method === "mixed" ? (
          <div className="space-y-3 rounded-xl border border-ws-line p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-ws-muted">
                Split tender
              </p>
              <Button
                variant="secondary"
                disabled={split.length >= 3}
                onClick={() =>
                  setSplit((current) => [
                    ...current,
                    { method: "card", amount: "", reference: "", phone: "", mpesa_channel: "stk" },
                  ])
                }
              >
                Add method
              </Button>
            </div>
            {split.map((row, index) => (
              <div
                key={index}
                className="grid grid-cols-1 items-end gap-2 rounded-lg border border-ws-line p-2 sm:grid-cols-2"
              >
                <Select
                  label={`Method ${index + 1}`}
                  name={`split_method_${index}`}
                  value={row.method}
                  onChange={(event) =>
                    setSplit((current) =>
                      current.map((item, position) =>
                        position === index
                          ? {
                              ...item,
                              method: event.target.value as typeof row.method,
                              phone: event.target.value === "mpesa" ? item.phone : "",
                            }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="cash">Cash</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="card">Card</option>
                </Select>
                <Field
                  label={`Amount ${index + 1}`}
                  name={`split_amount_${index}`}
                  type="number"
                  min={0}
                  step="any"
                  value={row.amount}
                  onChange={(event) =>
                    setSplit((current) =>
                      current.map((item, position) =>
                        position === index ? { ...item, amount: event.target.value } : item,
                      ),
                    )
                  }
                />
                <Field
                  label={`Reference ${index + 1}`}
                  name={`split_reference_${index}`}
                  value={row.reference}
                  onChange={(event) =>
                    setSplit((current) =>
                      current.map((item, position) =>
                        position === index ? { ...item, reference: event.target.value } : item,
                      ),
                    )
                  }
                  placeholder="Optional"
                />
                {row.method === "mpesa" && (
                  <MpesaChannelSelect
                    label={`M-Pesa channel ${index + 1}`}
                    name={`split_mpesa_channel_${index}`}
                    value={row.mpesa_channel}
                    info={mpesaInfo}
                    onChange={(channel) =>
                      setSplit((current) =>
                        current.map((item, position) =>
                          position === index ? { ...item, mpesa_channel: channel } : item,
                        ),
                      )
                    }
                  />
                )}
                {row.method === "mpesa" && row.mpesa_channel === "stk" && (
                  <Field
                    label={`M-Pesa phone ${index + 1}`}
                    name={`split_phone_${index}`}
                    value={row.phone}
                    onChange={(event) =>
                      setSplit((current) =>
                        current.map((item, position) =>
                          position === index ? { ...item, phone: event.target.value } : item,
                        ),
                      )
                    }
                    placeholder="07XX XXX XXX"
                  />
                )}
                <Button
                  variant="ghost"
                  disabled={split.length <= 2}
                  onClick={() =>
                    setSplit((current) => current.filter((_, position) => position !== index))
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <p className="text-xs text-ws-faint">
              Split total:{" "}
              {formatMoney(
                split.reduce((sum, row) => sum + (Number(row.amount) || 0), 0),
                currency,
              )}{" "}
              of {formatMoney(Number(amount) || 0, currency)}.
            </p>
          </div>
        ) : (
          <>
            {method === "mpesa" && (
              <MpesaChannelSelect
                value={mpesaChannel}
                onChange={setMpesaChannel}
                info={mpesaInfo}
                name="customer_payment_mpesa_channel"
              />
            )}
            {method === "mpesa" && mpesaChannel === "stk" && (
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
          </>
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
