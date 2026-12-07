import { useState } from "react";
import { Alert, Button, Field, Select } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useBranches, useProducts } from "../../lib/auth/hooks";
import {
  useCreatePosCustomer,
  useCreatePosPurchase,
  useCreatePosReturn,
  useCreatePosSupplier,
  useCreatePosTransfer,
  usePosSales,
  usePosSuppliers,
} from "../../lib/pos/hooks";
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
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    createCustomer.mutate(
      { name: name.trim(), phone: phone.trim() || undefined, email: email.trim() || undefined },
      {
        onSuccess: () => {
          setName("");
          setPhone("");
          setEmail("");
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

function VariantSelect({
  tenantId,
  value,
  onChange,
  name = "variant_id",
}: {
  tenantId: string | undefined;
  value: string;
  onChange: (value: string) => void;
  name?: string;
}) {
  const products = useProducts(tenantId, { status: "active", include: "variants" });
  const variants = (products.data?.products ?? []).flatMap((product) =>
    product.variants.map((variant) => ({
      id: variant.id,
      label:
        product.variants.length > 1
          ? `${product.name} — ${variant.name ?? variant.sku}`
          : product.name,
    })),
  );

  return (
    <Select
      label="Product"
      name={name}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Select a product…</option>
      {variants.map((variant) => (
        <option key={variant.id} value={variant.id}>
          {variant.label}
        </option>
      ))}
    </Select>
  );
}

function variantLabel(
  products:
    | Array<{
        name: string;
        variants: Array<{ id: string; name?: string | null; sku?: string | null }>;
      }>
    | undefined,
  variantId: string,
): string {
  for (const product of products ?? []) {
    const variant = product.variants.find((candidate) => candidate.id === variantId);
    if (variant) {
      return product.variants.length > 1 && variant.name
        ? `${product.name} — ${variant.name}`
        : product.name;
    }
  }
  return "Product";
}

export function RecordPurchaseForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const purchases = useCreatePosPurchase(tenantId);
  const suppliers = usePosSuppliers(tenantId);
  const branches = useBranches(tenantId);
  const products = useProducts(tenantId, { status: "active", include: "variants" });

  const [supplierId, setSupplierId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitCost, setUnitCost] = useState("0");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const variant = variantLabel(products.data?.products, variantId);
    setError(null);
    purchases.mutate(
      {
        supplier_id: supplierId,
        branch_id: branchId || undefined,
        status: "received",
        items: [
          {
            variant_id: variantId,
            product_name: variant,
            quantity: Number(quantity),
            unit_cost: Number(unitCost),
          },
        ],
      },
      {
        onSuccess: () => {
          setVariantId("");
          setQuantity("1");
          setUnitCost("0");
          onSuccess?.("Purchase recorded and stock received.");
        },
        onError: (err) => setError(errorText(err, "Could not record the purchase.")),
      },
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert kind="error">{error}</Alert>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Select
          label="Supplier"
          name="purchase_supplier"
          value={supplierId}
          onChange={(event) => setSupplierId(event.target.value)}
        >
          <option value="">Select a supplier…</option>
          {(suppliers.data ?? []).map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </Select>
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
      <VariantSelect
        tenantId={tenantId}
        name="purchase_variant"
        value={variantId}
        onChange={setVariantId}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Quantity"
          name="purchase_quantity"
          type="number"
          min="0.001"
          step="0.001"
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
        <Field
          label="Unit cost"
          name="purchase_unit_cost"
          type="number"
          min="0"
          step="0.01"
          value={unitCost}
          onChange={(event) => setUnitCost(event.target.value)}
        />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button
          onClick={submit}
          loading={purchases.isPending}
          disabled={supplierId === "" || variantId === ""}
        >
          Receive purchase
        </Button>
      </div>
    </div>
  );
}

export function ProcessReturnForm({ tenantId, onSuccess, onCancel }: QuickActionProps) {
  const sales = usePosSales(tenantId);
  const createReturn = useCreatePosReturn(tenantId);
  const [saleId, setSaleId] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [refundMethod, setRefundMethod] = useState<"cash" | "mpesa" | "card" | "none">("cash");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const eligibleSales = (sales.data ?? []).filter((sale) =>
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
  const [variantId, setVariantId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [status, setStatus] = useState<"received" | "in_transit">("received");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    if (fromBranchId === toBranchId) {
      setError("Source and destination branches must differ.");
      return;
    }
    setError(null);
    createTransfer.mutate(
      {
        from_branch_id: fromBranchId,
        to_branch_id: toBranchId,
        status,
        items: [{ variant_id: variantId, quantity: Number(quantity) }],
      },
      {
        onSuccess: () => {
          setVariantId("");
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
      <VariantSelect
        tenantId={tenantId}
        name="transfer_variant"
        value={variantId}
        onChange={setVariantId}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          label="Quantity"
          name="transfer_quantity"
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
          disabled={fromBranchId === "" || toBranchId === "" || variantId === ""}
        >
          Create transfer
        </Button>
      </div>
    </div>
  );
}
