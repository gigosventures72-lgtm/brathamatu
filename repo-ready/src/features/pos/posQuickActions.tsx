import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Field, Select } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useBranches, useProducts } from "../../lib/auth/hooks";
import type { Product } from "../../lib/api/schemas";
import {
  useCreatePosCustomer,
  useCreatePosPurchase,
  useCreatePosReturn,
  useCreatePosSupplier,
  useCreatePosTransfer,
  usePosSales,
  usePosSuppliers,
  useUpdatePosPurchase,
} from "../../lib/pos/hooks";
import type { PosPurchase } from "../../lib/api/pos";
import { formatMoney } from "../../lib/formatting";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export interface QuickActionProps {
  tenantId: string | undefined;
  /** Called after a successful submission so the parent can collapse/reset. */
  onSuccess?: (message: string) => void;
  /** Called when the user cancels; the parent should collapse the panel. */
  onCancel?: () => void;
}

export function NewCustomerForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const createCustomer = useCreatePosCustomer(tenantId);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [loyaltyId, setLoyaltyId] = useState("");
  const [rewardMember, setRewardMember] = useState(false);
  const [creditLimit, setCreditLimit] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    const limit = Number(creditLimit);
    const creditLimitValue =
      creditLimit.trim() !== "" && Number.isFinite(limit) && limit >= 0 ? limit : undefined;
    createCustomer.mutate(
      {
        name: name.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        loyalty_id: loyaltyId.trim() || undefined,
        reward_member: rewardMember || undefined,
        credit_limit: creditLimitValue,
      },
      {
        onSuccess: () => {
          setName("");
          setPhone("");
          setEmail("");
          setLoyaltyId("");
          setRewardMember(false);
          setCreditLimit("");
          onSuccess?.(`Customer "${name.trim()}" added.`);
        },
        onError: (err) => setError(errorText(err, "Could not create the customer.")),
      },
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <Field
        label="Name"
        name="customer_name"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Enter customer name"
      />
      <Field
        label="Phone"
        name="customer_phone"
        value={phone}
        onChange={(event) => setPhone(event.target.value)}
        placeholder="Enter phone number"
      />
      <Field
        label="Email"
        name="customer_email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="Enter email address"
      />
      <Field
        label="Loyalty / reward ID"
        name="customer_loyalty_id"
        value={loyaltyId}
        onChange={(event) => setLoyaltyId(event.target.value)}
        placeholder="Optional member or card number"
      />
      <label className="flex items-center gap-2 text-sm text-ws-text">
        <input
          type="checkbox"
          checked={rewardMember}
          onChange={(event) => setRewardMember(event.target.checked)}
          className="h-4 w-4 rounded border-ws-line-strong"
        />
        Enrol in the reward scheme
      </label>
      <Field
        label="Credit limit"
        name="customer_credit_limit"
        type="number"
        min={0}
        step="any"
        value={creditLimit}
        onChange={(event) => setCreditLimit(event.target.value)}
        placeholder="Optional — max amount they can owe"
      />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button onClick={submit} loading={createCustomer.isPending} disabled={name.trim() === ""}>
          Add customer
        </Button>
      </div>
    </div>
  );
}

export function NewSupplierForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const createSupplier = useCreatePosSupplier(tenantId);
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    createSupplier.mutate(
      {
        name: name.trim(),
        contact_person: contactPerson.trim() || undefined,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      },
      {
        onSuccess: () => {
          setName("");
          setContactPerson("");
          setPhone("");
          setEmail("");
          onSuccess?.(`Supplier "${name.trim()}" added.`);
        },
        onError: (err) => setError(errorText(err, "Could not create the supplier.")),
      },
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <Field
        label="Name"
        name="supplier_name"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Enter supplier name"
      />
      <Field
        label="Contact person"
        name="supplier_contact"
        value={contactPerson}
        onChange={(event) => setContactPerson(event.target.value)}
        placeholder="Enter contact person"
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Phone"
          name="supplier_phone"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="Enter phone number"
        />
        <Field
          label="Email"
          name="supplier_email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Enter email address"
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button onClick={submit} loading={createSupplier.isPending} disabled={name.trim() === ""}>
          Add supplier
        </Button>
      </div>
    </div>
  );
}

export interface VariantOption {
  variantId: string;
  productName: string;
  variantName: string | null;
  sku: string | null;
  unit: string | null;
  category: string | null;
}

function variantOptions(products: Product[] | undefined): VariantOption[] {
  return (products ?? []).flatMap((product) =>
    product.variants
      .filter((variant) => variant.status === "active")
      .map((variant) => ({
        variantId: variant.id,
        productName: product.name,
        variantName: variant.name,
        sku: variant.sku || product.sku || null,
        unit: variant.base_unit ?? product.base_unit ?? null,
        category: product.category?.name ?? null,
      })),
  );
}

function variantOptionLabel(option: VariantOption): string {
  return option.variantName ? `${option.productName} — ${option.variantName}` : option.productName;
}

/**
 * Searchable catalogue variant picker. Searches the full product catalogue
 * server-side so every product — across all categories and pages — can be
 * found and selected.
 */
function CatalogVariantPicker({
  tenantId,
  selected,
  onSelect,
  name,
}: {
  tenantId: string | undefined;
  selected: VariantOption | null;
  onSelect: (option: VariantOption | null) => void;
  name?: string;
}) {
  const [term, setTerm] = useState("");
  const [debouncedTerm, setDebouncedTerm] = useState("");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedTerm(term.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [term]);

  const products = useProducts(tenantId, {
    status: "active",
    include: "variants",
    search: debouncedTerm || undefined,
  });
  const options = useMemo(() => variantOptions(products.data?.products), [products.data]);

  if (selected) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-ws-line bg-ws-sunken/50 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-ws-text">
            {variantOptionLabel(selected)}
          </p>
          <p className="truncate text-xs text-ws-muted">
            {[selected.sku, selected.unit, selected.category].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button variant="ghost" onClick={() => onSelect(null)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        type="text"
        name={name}
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder="Search product name, SKU or barcode…"
        className="w-full rounded-lg border border-ws-line bg-white px-3 py-2 text-sm text-ws-text placeholder:text-ws-faint focus:border-amber-500 focus:outline-none"
      />
      {open && (
        <ul className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-ws-line bg-white shadow-lg">
          {products.isFetching && <li className="px-3 py-2 text-xs text-ws-muted">Searching…</li>}
          {!products.isFetching && options.length === 0 && (
            <li className="px-3 py-2 text-xs text-ws-muted">
              {debouncedTerm ? "No matching products." : "Type to search the catalogue…"}
            </li>
          )}
          {options.slice(0, 12).map((option) => (
            <li key={option.variantId}>
              <button
                type="button"
                className="flex w-full flex-col px-3 py-2 text-left hover:bg-amber-50"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onSelect(option);
                  setTerm("");
                  setOpen(false);
                }}
              >
                <span className="text-sm font-medium text-ws-text">
                  {variantOptionLabel(option)}
                </span>
                <span className="text-xs text-ws-muted">
                  {[option.sku, option.unit, option.category].filter(Boolean).join(" · ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface PurchaseLine {
  key: number;
  option: VariantOption | null;
  quantity: string;
  unitCost: string;
  batchId?: string | null;
}

function purchaseToLines(purchase: PosPurchase): PurchaseLine[] {
  return purchase.items.map((item, index) => ({
    key: index + 1,
    option: item.variant_id
      ? {
          variantId: item.variant_id,
          productName: item.product_name,
          variantName: null,
          sku: item.sku ?? null,
          unit: item.unit,
          category: null,
        }
      : null,
    quantity: String(item.quantity),
    unitCost: String(item.unit_cost),
    batchId: item.batch_id ?? null,
  }));
}

export function RecordPurchaseForm({
  tenantId,
  onSuccess,
  onCancel,
  purchase,
}: QuickActionProps & { purchase?: PosPurchase | null }) {
  const isEdit = purchase != null;
  const createPurchase = useCreatePosPurchase(tenantId);
  const updatePurchase = useUpdatePosPurchase(tenantId);
  const saving = isEdit ? updatePurchase : createPurchase;
  const branches = useBranches(tenantId);

  const [supplierId, setSupplierId] = useState(purchase?.supplier_id ?? "");
  const [supplierLabel, setSupplierLabel] = useState(purchase?.supplier ?? "");
  const [supplierQuery, setSupplierQuery] = useState("");
  const [debouncedSupplierQuery, setDebouncedSupplierQuery] = useState("");
  const [supplierOpen, setSupplierOpen] = useState(false);
  const supplierSearch = usePosSuppliers(tenantId, {
    search: debouncedSupplierQuery || undefined,
    per_page: 20,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSupplierQuery(supplierQuery.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [supplierQuery]);
  const [branchId, setBranchId] = useState(purchase?.branch_id ?? "");
  const [status, setStatus] = useState<"ordered" | "received" | "cancelled">(
    purchase?.status === "cancelled" ? "cancelled" : purchase ? "ordered" : "received",
  );
  const [taxAmount, setTaxAmount] = useState(purchase ? String(purchase.tax_amount) : "0");
  const [notes, setNotes] = useState(purchase?.notes ?? "");
  const [lines, setLines] = useState<PurchaseLine[]>(() =>
    purchase ? purchaseToLines(purchase) : [{ key: 1, option: null, quantity: "1", unitCost: "0" }],
  );
  const [nextKey, setNextKey] = useState(() => (purchase?.items.length ?? 0) + 1);
  const [error, setError] = useState<string | null>(null);

  const unmatchedCount = isEdit
    ? (purchase?.items ?? []).filter((item) => !item.variant_id).length
    : 0;

  const subtotal = lines.reduce((sum, line) => {
    const quantity = Number(line.quantity);
    const cost = Number(line.unitCost);
    if (!line.option || !Number.isFinite(quantity) || !Number.isFinite(cost)) return sum;
    return sum + quantity * cost;
  }, 0);
  const total = subtotal + (Number(taxAmount) || 0);

  function updateLine(key: number, patch: Partial<PurchaseLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function submit() {
    const items = lines
      .filter((line) => line.option !== null)
      .map((line) => ({
        variant_id: line.option!.variantId,
        batch_id: line.batchId ?? undefined,
        product_name: variantOptionLabel(line.option!),
        sku: line.option!.sku ?? undefined,
        quantity: Number(line.quantity),
        unit: line.option!.unit ?? undefined,
        unit_cost: Number(line.unitCost),
      }));

    if (items.length === 0) {
      setError("Add at least one product to the purchase.");
      return;
    }
    if (items.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0)) {
      setError("Every line needs a quantity greater than zero.");
      return;
    }

    setError(null);
    const input = {
      supplier_id: supplierId || undefined,
      branch_id: branchId || undefined,
      status: isEdit ? (status === "received" ? ("ordered" as const) : status) : status,
      tax_amount: Number(taxAmount) || 0,
      total_amount: total,
      notes: notes.trim() || undefined,
      items,
    };
    const callbacks = {
      onSuccess: () => {
        if (!isEdit) {
          setLines([{ key: nextKey, option: null, quantity: "1", unitCost: "0" }]);
          setNextKey((key) => key + 1);
          setTaxAmount("0");
          setNotes("");
        }
        onSuccess?.(
          isEdit
            ? "Purchase order updated."
            : status === "received"
              ? "Purchase received and stock updated."
              : "Purchase order recorded.",
        );
      },
      onError: (err: unknown) => setError(errorText(err, "Could not save the purchase.")),
    };
    if (isEdit) {
      updatePurchase.mutate({ purchaseId: purchase!.id, input }, callbacks);
    } else {
      createPurchase.mutate(input, callbacks);
    }
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      {unmatchedCount > 0 && (
        <Alert kind="warning">
          {unmatchedCount} item{unmatchedCount === 1 ? "" : "s"} reference
          {unmatchedCount === 1 ? "s" : ""} a product that is no longer in the catalogue —{" "}
          {unmatchedCount === 1 ? "it will" : "they will"} be removed on save unless you pick a
          replacement.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="purchase_supplier_search"
            className="block text-[13px] font-medium text-ws-muted"
          >
            Supplier
          </label>
          <div className="relative">
            {supplierId ? (
              <div className="flex items-center justify-between rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm">
                <span className="font-medium text-ws-text">{supplierLabel || "Selected supplier"}</span>
                <button
                  type="button"
                  onClick={() => {
                    setSupplierId("");
                    setSupplierLabel("");
                    setSupplierQuery("");
                  }}
                  className="text-xs text-ws-muted underline hover:text-ws-text"
                >
                  Clear
                </button>
              </div>
            ) : (
              <>
                <input
                  id="purchase_supplier_search"
                  type="search"
                  value={supplierQuery}
                  onChange={(event) => {
                    setSupplierQuery(event.target.value);
                    setSupplierOpen(true);
                  }}
                  onFocus={() => setSupplierOpen(true)}
                  onBlur={() => window.setTimeout(() => setSupplierOpen(false), 150)}
                  placeholder="Search suppliers by name, phone or email…"
                  className="w-full rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none"
                />
                {supplierOpen && (
                  <div className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-ws-line-strong bg-ws-surface shadow-lg">
                    {(supplierSearch.data?.suppliers ?? []).length === 0 ? (
                      <p className="px-3 py-2 text-sm text-ws-faint">
                        {supplierSearch.isLoading ? "Searching…" : "No matching suppliers"}
                      </p>
                    ) : (
                      (supplierSearch.data?.suppliers ?? []).map((supplier) => (
                        <button
                          key={supplier.id}
                          type="button"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => {
                            setSupplierId(supplier.id);
                            setSupplierLabel(supplier.name);
                            setSupplierQuery("");
                            setSupplierOpen(false);
                          }}
                          className="block w-full px-3 py-2 text-left text-sm text-ws-text hover:bg-ws-raised"
                        >
                          <span className="font-medium">{supplier.name}</span>
                          {(supplier.phone || supplier.contact_person) && (
                            <span className="ml-2 text-xs text-ws-faint">
                              {supplier.phone ?? supplier.contact_person}
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <p className="text-xs text-ws-faint">
            Optional — leave empty for cash/open-market purchases.
          </p>
        </div>
        <Select
          label="Branch"
          name="purchase_branch"
          value={branchId}
          onChange={(event) => setBranchId(event.target.value)}
        >
          <option value="">Default location</option>
          {(branches.data ?? []).map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </Select>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="Status"
          name="purchase_status"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as "ordered" | "received" | "cancelled")
          }
        >
          {isEdit ? (
            <>
              <option value="ordered">Ordered — awaiting delivery</option>
              <option value="cancelled">Cancelled</option>
            </>
          ) : (
            <>
              <option value="received">Received — add stock now</option>
              <option value="ordered">Ordered — stock arrives later</option>
            </>
          )}
        </Select>
        <Field
          label="Tax / charges (KSh)"
          name="purchase_tax"
          type="number"
          min="0"
          step="0.01"
          value={taxAmount}
          onChange={(event) => setTaxAmount(event.target.value)}
        />
      </div>

      <div className="space-y-3">
        <p className="text-sm font-medium text-ws-text">Items</p>
        {lines.map((line) => (
          <div
            key={line.key}
            className="space-y-2 rounded-xl border border-ws-line bg-ws-sunken/40 p-3"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <CatalogVariantPicker
                  tenantId={tenantId}
                  name={`purchase_item_${line.key}`}
                  selected={line.option}
                  onSelect={(option) => updateLine(line.key, { option })}
                />
              </div>
              {lines.length > 1 && (
                <Button
                  variant="ghost"
                  onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}
                >
                  Remove
                </Button>
              )}
            </div>
            {line.option && (
              <div className="grid grid-cols-3 gap-2">
                <Field
                  label="Qty"
                  name={`purchase_qty_${line.key}`}
                  required
                  type="number"
                  min="0.001"
                  step="0.001"
                  value={line.quantity}
                  onChange={(event) => updateLine(line.key, { quantity: event.target.value })}
                />
                <Field
                  label="Unit cost"
                  name={`purchase_cost_${line.key}`}
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={line.unitCost}
                  onChange={(event) => updateLine(line.key, { unitCost: event.target.value })}
                />
                <div className="flex items-end pb-2 text-sm font-semibold text-ws-text">
                  {formatMoney((Number(line.quantity) || 0) * (Number(line.unitCost) || 0))}
                </div>
              </div>
            )}
          </div>
        ))}
        <Button
          variant="secondary"
          onClick={() => {
            setLines((current) => [
              ...current,
              { key: nextKey, option: null, quantity: "1", unitCost: "0" },
            ]);
            setNextKey((key) => key + 1);
          }}
        >
          Add another item
        </Button>
      </div>

      <Field
        label="Notes"
        name="purchase_notes"
        value={notes}
        onChange={(event) => setNotes(event.target.value)}
        placeholder="Supplier invoice ref, delivery notes…"
      />

      <div className="flex items-center justify-between rounded-xl bg-ws-sunken/60 px-4 py-3 text-sm">
        <span className="text-ws-muted">Subtotal</span>
        <span className="font-semibold text-ws-text">{formatMoney(subtotal)}</span>
      </div>
      <div className="flex items-center justify-between rounded-xl bg-ws-sunken/60 px-4 py-3 text-sm">
        <span className="text-ws-muted">Total incl. tax</span>
        <span className="text-base font-bold text-ws-text">{formatMoney(total)}</span>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          onClick={submit}
          loading={saving.isPending}
          disabled={lines.every((line) => line.option === null)}
        >
          {isEdit
            ? "Save changes"
            : status === "received"
              ? "Receive purchase"
              : "Save purchase order"}
        </Button>
      </div>
    </div>
  );
}

export function ProcessReturnForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const sales = usePosSales(tenantId, { per_page: 100 });
  const createReturn = useCreatePosReturn(tenantId);
  const [saleId, setSaleId] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [refundMethod, setRefundMethod] = useState<"cash" | "mpesa" | "card" | "none">("cash");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const eligibleSales = (sales.data?.sales ?? []).filter((sale) =>
    ["completed", "partially_returned"].includes(sale.status),
  );
  const sale = eligibleSales.find((candidate) => candidate.id === saleId);

  function submit() {
    if (!sale) return;
    const items = Object.entries(quantities)
      .map(([saleItemId, value]) => ({ sale_item_id: saleItemId, quantity: Number(value) }))
      .filter((item) => item.quantity > 0);

    if (items.length === 0) {
      setError("Enter a return quantity for at least one line.");
      return;
    }

    setError(null);
    createReturn.mutate(
      { sale_id: sale.id, refund_method: refundMethod, reason: reason.trim() || undefined, items },
      {
        onSuccess: () => {
          setQuantities({});
          setReason("");
          setSaleId("");
          onSuccess?.(`Return processed for ${sale.reference}.`);
        },
        onError: (err) => setError(errorText(err, "Could not record the return.")),
      },
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <Select
        label="Sale"
        name="return_sale"
        required
        value={saleId}
        onChange={(event) => {
          setSaleId(event.target.value);
          setQuantities({});
        }}
      >
        <option value="">Select a sale…</option>
        {eligibleSales.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.reference} · {formatMoney(candidate.total_amount, candidate.currency)}
          </option>
        ))}
      </Select>

      {sale && (
        <div className="space-y-3 rounded-xl border border-ws-line bg-ws-sunken/40 p-3">
          <p className="text-sm font-medium text-ws-text">Items</p>
          {sale.items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 text-sm">
              <div>
                <p className="font-medium text-ws-text">{item.product_name}</p>
                <p className="text-xs text-ws-muted">
                  {item.quantity} {item.unit} · {formatMoney(item.unit_price)}
                </p>
              </div>
              <Field
                label=""
                aria-label={`Return quantity for ${item.product_name}`}
                type="number"
                min="0"
                max={item.quantity}
                step="0.001"
                value={quantities[item.id] ?? ""}
                onChange={(event) =>
                  setQuantities((current) => ({ ...current, [item.id]: event.target.value }))
                }
                className="w-24"
              />
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="Refund method"
          name="return_refund_method"
          value={refundMethod}
          onChange={(event) =>
            setRefundMethod(event.target.value as "cash" | "mpesa" | "card" | "none")
          }
        >
          <option value="cash">Cash</option>
          <option value="mpesa">M-Pesa</option>
          <option value="card">Card</option>
          <option value="none">No refund / credit note</option>
        </Select>
        <Field
          label="Reason"
          name="return_reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button onClick={submit} loading={createReturn.isPending} disabled={!sale}>
          Process return
        </Button>
      </div>
    </div>
  );
}

export function NewTransferForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const createTransfer = useCreatePosTransfer(tenantId);
  const branches = useBranches(tenantId);
  const [fromBranchId, setFromBranchId] = useState("");
  const [toBranchId, setToBranchId] = useState("");
  const [variant, setVariant] = useState<VariantOption | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [status, setStatus] = useState<"received" | "in_transit">("received");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    if (fromBranchId === toBranchId) {
      setError("Source and destination branches must differ.");
      return;
    }
    if (variant === null) {
      setError("Select a product to transfer.");
      return;
    }
    setError(null);
    createTransfer.mutate(
      {
        from_branch_id: fromBranchId,
        to_branch_id: toBranchId,
        status,
        items: [{ variant_id: variant.variantId, quantity: Number(quantity) }],
      },
      {
        onSuccess: () => {
          setVariant(null);
          setQuantity("1");
          onSuccess?.("Transfer created.");
        },
        onError: (err) => setError(errorText(err, "Could not create the transfer.")),
      },
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="From branch"
          name="transfer_from_branch"
          required
          value={fromBranchId}
          onChange={(event) => setFromBranchId(event.target.value)}
        >
          <option value="">Select a branch…</option>
          {(branches.data ?? []).map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </Select>
        <Select
          label="To branch"
          name="transfer_to_branch"
          required
          value={toBranchId}
          onChange={(event) => setToBranchId(event.target.value)}
        >
          <option value="">Select a branch…</option>
          {(branches.data ?? []).map((branch) => (
            <option key={branch.id} value={branch.id}>
              {branch.name}
            </option>
          ))}
        </Select>
      </div>
      <CatalogVariantPicker
        tenantId={tenantId}
        name="transfer_variant"
        selected={variant}
        onSelect={setVariant}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Quantity"
          name="transfer_quantity"
          required
          type="number"
          min="0.001"
          step="0.001"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
        <Select
          label="Dispatch"
          name="transfer_dispatch"
          value={status}
          onChange={(event) => setStatus(event.target.value as "received" | "in_transit")}
        >
          <option value="received">Receive immediately</option>
          <option value="in_transit">Mark in transit</option>
        </Select>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          onClick={submit}
          loading={createTransfer.isPending}
          disabled={fromBranchId === "" || toBranchId === "" || variant === null}
        >
          Create transfer
        </Button>
      </div>
    </div>
  );
}
