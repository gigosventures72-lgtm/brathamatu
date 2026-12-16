import { Link, useParams } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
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
} from "../../components/ui";
import { ProductImage } from "../../components/ProductImage";
import { ApiError } from "../../lib/api/client";
import type { Product } from "../../lib/api/schemas";
import {
  useAddProductBarcode,
  useBranches,
  useCreateProductVariant,
  useCurrentUser,
  useDeleteProductPriceOverride,
  useDiscontinueProduct,
  useProduct,
  useProductPriceOverrides,
  useProductPurchaseHistory,
  useRemoveProductBarcode,
  useSaveProductPriceOverride,
  useTenantActivities,
  useUnitDirectory,
  useUploadProductImage,
  useUpdateProduct,
} from "../../lib/auth/hooks";
import { usePosTerminals } from "../../lib/pos/hooks";
import { formatDateTime, formatKes } from "../../lib/formatting";
import { atOrBelowCostPrice, attributeSellingPrice, variantCostPrice } from "../../lib/pricing";
import { CollapsibleForm } from "../../components/ui";

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0]?.[0];
    return first ?? error.message;
  }
  return "The change could not be saved. Try again.";
}

function ProductImageCard({
  tenantId,
  product,
  canUpdate,
}: {
  tenantId: string;
  product: Product;
  canUpdate: boolean;
}) {
  const upload = useUploadProductImage(tenantId);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <Card title="Product image">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="w-36 shrink-0 space-y-2">
          <ProductImage
            imageUrl={product.image_url}
            name={product.name}
            className="h-36 w-36 rounded-xl border border-gray-200 object-cover"
          />
          <p className="text-xs text-gray-500">
            {product.image_url
              ? "This image appears in the catalogue and POS."
              : "No photo uploaded yet. The catalogue and POS show an illustrated placeholder."}
          </p>
        </div>
        {canUpdate && (
          <form
            className="min-w-0 flex-1 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!file) return;
              setError(null);
              setNotice(null);
              upload.mutate(
                { productId: product.id, file },
                {
                  onSuccess: () => {
                    setFile(null);
                    setNotice("Product image updated.");
                  },
                  onError: (uploadError) => setError(describeError(uploadError)),
                },
              );
            }}
          >
            {error && <Alert kind="error">{error}</Alert>}
            {notice && <Alert kind="success">{notice}</Alert>}
            <label
              htmlFor="detail_product_image"
              className="block text-sm font-medium text-gray-700"
            >
              Upload or replace image
            </label>
            <input
              id="detail_product_image"
              name="detail_product_image"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-gray-700"
            />
            <p className="text-xs text-gray-500">JPEG, PNG or WebP; up to 5 MB.</p>
            <Button
              type="submit"
              variant="secondary"
              loading={upload.isPending}
              disabled={!file || upload.isPending}
            >
              Save image
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}

function EditProductForm({
  tenantId,
  product,
  defaultOpen = false,
}: {
  tenantId: string;
  product: Product;
  defaultOpen?: boolean;
}) {
  const update = useUpdateProduct(tenantId);
  const tenantActivities = useTenantActivities(tenantId);
  const sellableActivities = (tenantActivities.data ?? []).filter(
    (activity) => activity.status === "active",
  );
  const initialActivityIds = product.activities
    .filter((activity) => activity.is_available)
    .map((activity) => activity.id);
  const [activitySelection, setActivitySelection] = useState<string[] | null>(null);
  const selectedActivityIds = activitySelection ?? initialActivityIds;
  const [posOptions, setPosOptions] = useState(
    product.pos_options.map((option) => ({ ...option, price: String(option.price) })),
  );
  const [values, setValues] = useState({
    name: product.name,
    sku: product.sku ?? "",
    variant_name: product.variant_name ?? "",
    brand: product.brand ?? "",
    category: product.category?.name ?? "",
    description: product.description ?? "",
    base_unit: product.base_unit ?? "",
    packaging_unit: product.packaging_unit ?? "",
    packaging_factor: product.packaging_factor ? String(product.packaging_factor) : "",
    reorder_level: product.reorder_level ? String(product.reorder_level) : "",
    tracking_mode: product.tracking_mode,
    status: product.status,
    supplier_ref: product.supplier_ref ?? "",
    cost_price:
      product.cost_price !== undefined && product.cost_price !== null
        ? String(product.cost_price)
        : "",
    discount_percent:
      product.discount_percent !== undefined && product.discount_percent !== null
        ? String(product.discount_percent)
        : "",
    max_discount_percent:
      product.max_discount_percent !== undefined && product.max_discount_percent !== null
        ? String(product.max_discount_percent)
        : "",
    selling_price:
      product.selling_price !== undefined && product.selling_price !== null
        ? String(product.selling_price)
        : "",
    second_price:
      product.second_price !== undefined && product.second_price !== null
        ? String(product.second_price)
        : "",
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function set(key: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const selectionChanged =
      [...selectedActivityIds].sort().join(",") !== [...initialActivityIds].sort().join(",");
    update.mutate(
      {
        productId: product.id,
        input: {
          ...(sellableActivities.length > 1 && selectionChanged
            ? {
                activities: sellableActivities.map((activity) => {
                  const existing = product.activities.find((item) => item.id === activity.id);
                  return {
                    id: activity.id,
                    is_available: selectedActivityIds.includes(activity.id),
                    price_override: existing?.price_override ?? null,
                    pos_settings: existing?.pos_settings ?? null,
                    sort_order: existing?.sort_order ?? 0,
                  };
                }),
              }
            : {}),
          name: values.name,
          sku: values.sku,
          variant_name: values.variant_name || null,
          brand: values.brand || null,
          category: values.category || null,
          description: values.description || null,
          pos_options: posOptions.map((option) => ({
            ...option,
            price: Number(option.price),
          })),
          base_unit: values.base_unit || null,
          packaging_unit: values.packaging_unit || null,
          packaging_factor: values.packaging_factor ? Number(values.packaging_factor) : null,
          reorder_level: values.reorder_level ? Number(values.reorder_level) : null,
          tracking_mode: values.tracking_mode,
          status: values.status,
          supplier_ref: values.supplier_ref || null,
          cost_price: values.cost_price ? Number(values.cost_price) : null,
          discount_percent: values.discount_percent ? Number(values.discount_percent) : 0,
          max_discount_percent: values.max_discount_percent ? Number(values.max_discount_percent) : null,
          selling_price: values.selling_price ? Number(values.selling_price) : null,
          second_price: values.second_price ? Number(values.second_price) : null,
        },
      },
      {
        onSuccess: () =>
          setNotice("Product updated. A new catalogue version was published if anything changed."),
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  return (
    <Card title="Edit product">
      <CollapsibleForm label="Edit product" defaultOpen={defaultOpen}>
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label="Product name"
              name="edit_name"
              required
              value={values.name}
              onChange={(e) => set("name", e.target.value)}
            />
            <Field
              label="SKU"
              name="edit_sku"
              required
              value={values.sku}
              onChange={(e) => set("sku", e.target.value)}
            />
            <Field
              label="Variety name"
              name="edit_variant"
              value={values.variant_name}
              onChange={(e) => set("variant_name", e.target.value)}
            />
            <Field
              label="Brand"
              name="edit_brand"
              value={values.brand}
              onChange={(e) => set("brand", e.target.value)}
            />
            <Field
              label="Category"
              name="edit_category"
              value={values.category}
              onChange={(e) => set("category", e.target.value)}
            />
            <Field
              label="Supplier reference"
              name="edit_supplier_ref"
              value={values.supplier_ref}
              onChange={(e) => set("supplier_ref", e.target.value)}
            />
            <Field
              label="Base unit"
              name="edit_base_unit"
              value={values.base_unit}
              onChange={(e) => set("base_unit", e.target.value)}
            />
            <Field
              label="Packaging unit"
              name="edit_packaging_unit"
              value={values.packaging_unit}
              onChange={(e) => set("packaging_unit", e.target.value)}
            />
            <Field
              label="Base units per pack"
              name="edit_packaging_factor"
              type="number"
              min="0"
              step="any"
              value={values.packaging_factor}
              onChange={(e) => set("packaging_factor", e.target.value)}
            />
            <Field
              label="Reorder level"
              name="edit_reorder_level"
              type="number"
              min="0"
              step="any"
              value={values.reorder_level}
              onChange={(e) => set("reorder_level", e.target.value)}
              hint="Flag as low stock in inventory at or below this level (base units)"
            />
            <Select
              label="Tracking mode"
              name="edit_tracking_mode"
              value={values.tracking_mode}
              onChange={(e) => set("tracking_mode", e.target.value)}
            >
              <option value="quantity">Quantity</option>
              <option value="batch">Batch</option>
              <option value="serial">Serial</option>
              <option value="expiry">Expiry</option>
              <option value="combination">Combination</option>
              <option value="service">Service (no stock)</option>
            </Select>
            <Select
              label="Status"
              name="edit_status"
              value={values.status}
              onChange={(e) => set("status", e.target.value)}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="discontinued">Discontinued</option>
            </Select>
            <Field
              label="Cost price (KSh)"
              name="edit_cost_price"
              type="number"
              min="0"
              step="any"
              value={values.cost_price}
              onChange={(e) => set("cost_price", e.target.value)}
              hint="Visible to catalogue managers only"
            />
            <Field
              label="Product discount (%)"
              name="edit_discount_percent"
              type="number"
              min="0"
              max="100"
              step="any"
              value={values.discount_percent}
              onChange={(e) => set("discount_percent", e.target.value)}
              hint="Auto-applied to every POS sale of this product"
            />
            <Field
              label="Max staff discount (%)"
              name="edit_max_discount_percent"
              type="number"
              min="0"
              max="100"
              step="any"
              value={values.max_discount_percent}
              onChange={(e) => set("max_discount_percent", e.target.value)}
              hint="Cashiers can't discount beyond this % without approval"
            />
            <Field
              label="Selling price (KSh)"
              name="edit_selling_price"
              type="number"
              min="0"
              step="any"
              value={values.selling_price}
              onChange={(e) => set("selling_price", e.target.value)}
              hint={
                values.selling_price !== "" &&
                values.cost_price !== "" &&
                atOrBelowCostPrice(Number(values.selling_price), Number(values.cost_price))
                  ? "At or below cost price — zero or negative margin."
                  : product.selling_price != null
                    ? "Standard till price — update it any time; changes apply to new sales"
                    : "Required before the product can be sold at POS"
              }
              hintTone={
                values.selling_price !== "" &&
                values.cost_price !== "" &&
                atOrBelowCostPrice(Number(values.selling_price), Number(values.cost_price))
                  ? "danger"
                  : "default"
              }
            />
            <Field
              label="Second price (KSh)"
              name="edit_second_price"
              type="number"
              min="0"
              step="any"
              value={values.second_price}
              onChange={(e) => set("second_price", e.target.value)}
              hint={
                values.second_price !== "" &&
                values.cost_price !== "" &&
                atOrBelowCostPrice(Number(values.second_price), Number(values.cost_price))
                  ? "At or below cost price — zero or negative margin."
                  : "Optional alternate price cashiers can choose per sale — sales are recorded and reported to admins"
              }
              hintTone={
                values.second_price !== "" &&
                values.cost_price !== "" &&
                atOrBelowCostPrice(Number(values.second_price), Number(values.cost_price))
                  ? "danger"
                  : "default"
              }
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="edit_description" className="block text-sm font-medium text-gray-700">
              Description
            </label>
            <textarea
              id="edit_description"
              name="edit_description"
              rows={3}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:outline-2 focus:outline-brand-600"
              value={values.description}
              onChange={(event) => set("description", event.target.value)}
            />
          </div>
          <section
            className="space-y-3 rounded-xl border border-gray-200 p-4"
            aria-labelledby="product-pos-options-heading"
          >
            <div>
              <h3 id="product-pos-options-heading" className="text-sm font-semibold text-gray-900">
                POS checkout options
              </h3>
              <p className="mt-1 text-xs text-gray-500">
                Add optional modifiers or services with a per-item price. Use 0 for free choices.
              </p>
            </div>
            {posOptions.length === 0 && (
              <p className="text-sm text-gray-500">No product-specific options configured.</p>
            )}
            {posOptions.map((option, index) => (
              <div
                key={option.id}
                className="grid gap-3 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
              >
                <Field
                  label="Option name"
                  name={`pos_option_label_${index}`}
                  required
                  maxLength={120}
                  value={option.label}
                  onChange={(event) =>
                    setPosOptions((current) =>
                      current.map((item, row) =>
                        row === index ? { ...item, label: event.target.value } : item,
                      ),
                    )
                  }
                />
                <Field
                  label="Price per item (KSh)"
                  name={`pos_option_price_${index}`}
                  type="number"
                  min={0}
                  max={1000000}
                  step="0.01"
                  required
                  value={option.price}
                  onChange={(event) =>
                    setPosOptions((current) =>
                      current.map((item, row) =>
                        row === index ? { ...item, price: event.target.value } : item,
                      ),
                    )
                  }
                />
                <Button
                  type="button"
                  variant="danger"
                  onClick={() =>
                    setPosOptions((current) => current.filter((_, row) => row !== index))
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              disabled={posOptions.length >= 30}
              onClick={() =>
                setPosOptions((current) => [
                  ...current,
                  {
                    id: `option-${
                      typeof crypto !== "undefined" && crypto.randomUUID
                        ? crypto.randomUUID()
                        : Date.now().toString(36)
                    }`,
                    label: "",
                    price: "0",
                  },
                ])
              }
            >
              Add checkout option
            </Button>
          </section>
          {sellableActivities.length > 1 && (
            <fieldset className="space-y-2 rounded-xl border border-gray-200 p-4">
              <legend className="px-1 text-sm font-semibold text-gray-900">
                Sell in activities
              </legend>
              <p className="text-xs text-gray-500">
                The item only appears in the POS for the activities you select.
              </p>
              <div className="flex flex-wrap gap-3">
                {sellableActivities.map((activity) => {
                  const existing = product.activities.find((item) => item.id === activity.id);
                  return (
                    <label
                      key={activity.id}
                      className="flex items-center gap-2 text-sm text-gray-700"
                    >
                      <input
                        type="checkbox"
                        checked={selectedActivityIds.includes(activity.id)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...selectedActivityIds, activity.id]
                            : selectedActivityIds.filter((id) => id !== activity.id);
                          setActivitySelection(next);
                        }}
                      />
                      {activity.name}
                      {existing?.price_override != null
                        ? ` · custom price ${formatKes(existing.price_override)}`
                        : ""}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          <Button type="submit" loading={update.isPending}>
            Save changes
          </Button>
        </form>
      </CollapsibleForm>
    </Card>
  );
}

function AddVariantForm({ tenantId, product }: { tenantId: string; product: Product }) {
  const createVariant = useCreateProductVariant(tenantId);
  const units = useUnitDirectory(tenantId);
  const [values, setValues] = useState({
    variant_name: "",
    sku: "",
    base_unit: product.base_unit ?? "piece",
    selling_price: "",
    cost_price: "",
    barcode: "",
  });
  const [autoBarcode, setAutoBarcode] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  return (
    <CollapsibleForm label="Add variety">
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          setError(null);
          createVariant.mutate(
            {
              productId: product.id,
              input: {
                variant_name: values.variant_name.trim(),
                sku: values.sku.trim(),
                base_unit: values.base_unit || "piece",
                selling_price: Number(values.selling_price),
                cost_price: values.cost_price.trim() === "" ? null : Number(values.cost_price),
                barcode: values.barcode.trim() || null,
                generate_barcode: autoBarcode && !values.barcode.trim(),
              },
            },
            {
              onSuccess: () =>
                setValues({
                  variant_name: "",
                  sku: "",
                  base_unit: product.base_unit ?? "piece",
                  selling_price: "",
                  cost_price: "",
                  barcode: "",
                }),
              onError: (err) => setError(describeError(err)),
            },
          );
        }}
      >
        {error && <Alert kind="error">{error}</Alert>}
        <p className="text-xs text-gray-500">
          Sell the same item in another form — e.g. &quot;per kg&quot; and &quot;500g pack&quot; —
          each with its own unit and price. Each variety appears as a separate sellable item at POS.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Variety name"
            name="new_variant_name"
            required
            value={values.variant_name}
            onChange={set("variant_name")}
            hint='e.g. "500g pack", "per piece", "family size"'
          />
          <Field
            label="SKU"
            name="new_variant_sku"
            required
            value={values.sku}
            onChange={set("sku")}
            hint="Must be unique across the catalogue"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Sold by"
            name="new_variant_unit"
            value={values.base_unit}
            onChange={set("base_unit")}
            hint="The unit this variety is counted and sold in — kg for weighed meat, pack or piece for fixed amounts"
          >
            {(units.data?.units ?? []).map((unit) => (
              <option key={unit.code} value={unit.code}>
                {unit.name} ({unit.code}){unit.is_base ? " — base" : ""}
              </option>
            ))}
          </Select>
          <Field
            label="Selling price (KSh)"
            name="new_variant_price"
            type="number"
            min="0"
            step="0.01"
            required
            value={values.selling_price}
            onChange={set("selling_price")}
            hint={
              values.selling_price !== "" &&
              values.cost_price !== "" &&
              atOrBelowCostPrice(Number(values.selling_price), Number(values.cost_price))
                ? "At or below cost price — zero or negative margin."
                : "Per unit of the selected form — used as the POS price"
            }
            hintTone={
              values.selling_price !== "" &&
              values.cost_price !== "" &&
              atOrBelowCostPrice(Number(values.selling_price), Number(values.cost_price))
                ? "danger"
                : "default"
            }
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Cost price (KSh)"
            name="new_variant_cost"
            type="number"
            min="0"
            step="0.01"
            value={values.cost_price}
            onChange={set("cost_price")}
          />
          <Field
            label="Barcode (optional)"
            name="new_variant_barcode"
            value={values.barcode}
            onChange={set("barcode")}
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input
            type="checkbox"
            checked={autoBarcode}
            onChange={(event) => setAutoBarcode(event.target.checked)}
            className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
          />
          Auto-generate barcode if left blank
        </label>
        <Button type="submit" variant="secondary" loading={createVariant.isPending}>
          Add variety
        </Button>
      </form>
    </CollapsibleForm>
  );
}

function PriceOverridesCard({
  tenantId,
  product,
  canUpdate,
}: {
  tenantId: string;
  product: Product;
  canUpdate: boolean;
}) {
  const overridesQuery = useProductPriceOverrides(tenantId, product.id);
  const enabled = overridesQuery.data?.enabled === true;
  const branchesQuery = useBranches(tenantId, enabled);
  const terminalsQuery = usePosTerminals(tenantId, enabled);
  const save = useSaveProductPriceOverride(tenantId);
  const remove = useDeleteProductPriceOverride(tenantId);

  const [variantId, setVariantId] = useState("");
  const [targetType, setTargetType] = useState<"branch" | "terminal">("branch");
  const [targetId, setTargetId] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!enabled) return null;

  const variants = product.variants.filter((variant) => variant.status === "active");
  const branches = (branchesQuery.data ?? []).filter((branch) => branch.status === "active");
  const terminals = (terminalsQuery.data ?? []).filter((terminal) => terminal.status === "active");
  const targets = targetType === "branch" ? branches : terminals;
  const overrides = overridesQuery.data?.overrides ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const numericPrice = Number(price);
    if (!variantId || !targetId || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      setError("Choose a variety, a branch or terminal, and a price above zero.");
      return;
    }
    save.mutate(
      {
        productId: product.id,
        input: {
          variant_id: variantId,
          target_type: targetType,
          ...(targetType === "branch" ? { branch_id: targetId } : { terminal_id: targetId }),
          price: numericPrice,
        },
      },
      {
        onSuccess: () => {
          setTargetId("");
          setPrice("");
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  return (
    <Card
      title="Branch & terminal prices"
      description="Sell this product at a different price per branch or terminal. A terminal price wins over a branch price; both override the catalogue price at the till."
    >
      {error && <Alert kind="error">{error}</Alert>}
      {overrides.length === 0 ? (
        <p className="text-sm text-gray-500">
          No location prices set — every branch and terminal charges the catalogue price.
        </p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {overrides.map((override) => (
            <li key={override.id} className="flex items-center justify-between gap-3 py-2">
              <div>
                <p className="text-sm font-medium text-gray-900">
                  {override.variant_name ?? product.name} ·{" "}
                  {override.target_type === "branch"
                    ? (override.branch_name ?? "Branch")
                    : (override.terminal_name ?? "Terminal")}
                </p>
                <p className="text-xs text-gray-500">
                  {override.target_type === "branch" ? "Branch price" : "Terminal price"}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-gray-900">
                  {formatKes(override.price)}
                </span>
                {canUpdate && (
                  <Button
                    variant="secondary"
                    loading={remove.isPending}
                    onClick={() =>
                      remove.mutate(
                        { productId: product.id, overrideId: override.id },
                        { onError: (err) => setError(describeError(err)) },
                      )
                    }
                  >
                    Remove
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canUpdate && (
        <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            label="Variety"
            name="override_variant"
            value={variantId}
            onChange={(e) => setVariantId(e.target.value)}
            required
          >
            <option value="">Choose variety…</option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.name ?? product.name}
              </option>
            ))}
          </Select>
          <Select
            label="Applies to"
            name="override_target_type"
            value={targetType}
            onChange={(e) => {
              setTargetType(e.target.value === "terminal" ? "terminal" : "branch");
              setTargetId("");
            }}
            required
          >
            <option value="branch">Branch</option>
            <option value="terminal">Terminal</option>
          </Select>
          <Select
            label={targetType === "branch" ? "Branch" : "Terminal"}
            name="override_target"
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            required
          >
            <option value="">
              {targetType === "branch" ? "Choose branch…" : "Choose terminal…"}
            </option>
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {target.name}
              </option>
            ))}
          </Select>
          <Field
            label="Price (KSh)"
            name="override_price"
            type="number"
            min="0"
            step="any"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
          />
          <div className="flex items-end">
            <Button type="submit" variant="secondary" loading={save.isPending} className="w-full">
              Save price
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function BarcodesCard({
  tenantId,
  product,
  canUpdate,
}: {
  tenantId: string;
  product: Product;
  canUpdate: boolean;
}) {
  const addBarcode = useAddProductBarcode(tenantId);
  const removeBarcode = useRemoveProductBarcode(tenantId);
  const [barcode, setBarcode] = useState("");
  const [type, setType] = useState("internal");
  const [error, setError] = useState<string | null>(null);

  return (
    <Card title="Barcodes">
      <div className="space-y-4">
        {error && <Alert kind="error">{error}</Alert>}
        {product.barcodes.length === 0 ? (
          <EmptyState
            title="No barcodes"
            description="Add a barcode so counters can scan this product."
          />
        ) : (
          <ul className="space-y-2">
            {product.barcodes.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2"
              >
                <div>
                  <p className="font-mono text-sm text-gray-800">{item.barcode}</p>
                  <p className="text-xs uppercase text-gray-500">
                    {item.type}
                    {item.is_primary ? " · primary" : ""}
                  </p>
                </div>
                {canUpdate && (
                  <Button
                    variant="secondary"
                    loading={
                      removeBarcode.isPending && removeBarcode.variables?.barcodeId === item.id
                    }
                    onClick={() => {
                      if (!window.confirm(`Remove barcode ${item.barcode}?`)) return;
                      setError(null);
                      removeBarcode.mutate(
                        { productId: product.id, barcodeId: item.id },
                        { onError: (err) => setError(describeError(err)) },
                      );
                    }}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canUpdate && (
          <CollapsibleForm label="Add barcode">
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                setError(null);
                addBarcode.mutate(
                  { productId: product.id, barcode, type },
                  {
                    onSuccess: () => setBarcode(""),
                    onError: (err) => setError(describeError(err)),
                  },
                );
              }}
            >
              <Field
                label="New barcode"
                name="new_barcode"
                required
                value={barcode}
                onChange={(event) => setBarcode(event.target.value)}
              />
              <Select
                label="Type"
                name="new_barcode_type"
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                <option value="internal">Internal</option>
                <option value="ean13">EAN-13</option>
                <option value="upc">UPC</option>
                <option value="code128">Code 128</option>
              </Select>
              <Button type="submit" variant="secondary" loading={addBarcode.isPending}>
                Add barcode
              </Button>
            </form>
          </CollapsibleForm>
        )}
      </div>
    </Card>
  );
}

function PurchaseHistoryCard({ tenantId, productId }: { tenantId: string; productId: string }) {
  const history = useProductPurchaseHistory(tenantId, productId);
  const rows = history.data ?? [];

  return (
    <Card title="Purchase history" description="Stock purchases recorded for this product.">
      {history.isLoading ? (
        <PageLoader label="Loading purchase history…" />
      ) : history.isError ? (
        <Alert kind="error">Purchase history could not be loaded.</Alert>
      ) : rows.length === 0 ? (
        <p className="text-sm text-gray-500">
          No purchases recorded yet. Record one from POS → Purchases to build this product’s restock
          history.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-gray-400">
              <tr>
                <th className="py-2 pr-3 font-semibold">Reference</th>
                <th className="py-2 pr-3 font-semibold">Date</th>
                <th className="py-2 pr-3 font-semibold">Supplier</th>
                <th className="py-2 pr-3 text-right font-semibold">Qty</th>
                <th className="py-2 pr-3 text-right font-semibold">Unit cost</th>
                <th className="py-2 pr-3 text-right font-semibold">Total</th>
                <th className="py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((entry, index) => (
                <tr key={`${entry.purchase_id}-${index}`}>
                  <td className="py-2 pr-3 font-medium text-gray-900">{entry.reference}</td>
                  <td className="py-2 pr-3 text-gray-600">
                    {entry.purchased_at ? formatDateTime(entry.purchased_at) : "—"}
                  </td>
                  <td className="py-2 pr-3 text-gray-600">{entry.supplier ?? "No supplier"}</td>
                  <td className="py-2 pr-3 text-right text-gray-700">
                    {entry.quantity.toLocaleString()} {entry.unit}
                  </td>
                  <td className="py-2 pr-3 text-right text-gray-700">
                    {formatKes(entry.unit_cost)}
                  </td>
                  <td className="py-2 pr-3 text-right font-semibold text-gray-900">
                    {formatKes(entry.line_total)}
                  </td>
                  <td className="py-2">
                    <Badge
                      tone={
                        entry.status === "received"
                          ? "green"
                          : entry.status === "ordered"
                            ? "amber"
                            : "gray"
                      }
                    >
                      {entry.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.some((entry) => entry.notes || entry.branch || entry.recorded_by) && (
            <p className="mt-2 text-xs text-gray-400">
              Expand a purchase in POS → Purchases for branch, activity and notes detail.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

export function ProductDetailPage({ autoEdit = false }: { autoEdit?: boolean }) {
  const { productId } = useParams({ from: "/business/catalogue/products/$productId" });
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const product = useProduct(tenantId, productId);
  const discontinue = useDiscontinueProduct(tenantId);
  const reactivate = useUpdateProduct(tenantId);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (isLoading) return <PageLoader />;
  if (!tenantId) return <Alert kind="error">Select a business first.</Alert>;
  if (product.isLoading) return <PageLoader label="Loading product…" />;
  if (product.isError) return <Alert kind="error">This product could not be loaded.</Alert>;
  if (!product.data) return null;

  const item = product.data;
  const permissions = user?.permissions ?? [];
  const canUpdate = permissions.includes("catalogue.update");

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={item.name}
        description={[item.brand, item.category?.name, item.sku].filter(Boolean).join(" · ")}
        actions={
          <div className="flex gap-2">
            <Link
              to="/business/catalogue"
              className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50"
            >
              Back to catalogue
            </Link>
            {canUpdate && item.status === "discontinued" && (
              <Button
                loading={reactivate.isPending}
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  reactivate.mutate(
                    { productId: item.id, input: { status: "active" } },
                    {
                      onSuccess: () => setNotice(`${item.name} reactivated.`),
                      onError: (err) => setError(describeError(err)),
                    },
                  );
                }}
              >
                Reactivate
              </Button>
            )}
            {canUpdate && item.status !== "discontinued" && (
              <Button
                variant="danger"
                loading={discontinue.isPending}
                onClick={() => {
                  if (!window.confirm(`Mark ${item.name} as discontinued?`)) return;
                  setError(null);
                  discontinue.mutate(item.id, {
                    onSuccess: () => setNotice("Product marked discontinued."),
                    onError: (err) => setError(describeError(err)),
                  });
                }}
              >
                Discontinue
              </Button>
            )}
          </div>
        }
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <ProductImageCard tenantId={tenantId} product={item} canUpdate={canUpdate} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card title="Status">
          <Badge
            tone={
              item.status === "active" ? "green" : item.status === "discontinued" ? "red" : "gray"
            }
          >
            {item.status}
          </Badge>
          <p className="mt-2 text-xs text-gray-500">
            Tracking:{" "}
            {item.tracking_mode === "service" ? "Service (not stock counted)" : item.tracking_mode}
          </p>
        </Card>
        <Card title="Packaging">
          <p className="text-sm text-gray-700">
            {item.packaging_unit
              ? `1 ${item.packaging_unit} = ${item.packaging_factor ?? "?"} ${item.base_unit ?? ""}`
              : `Base unit: ${item.base_unit ?? "—"}`}
          </p>
        </Card>
        <Card title="Varieties">
          <p className="text-2xl font-semibold text-gray-900">{item.variants_count}</p>
        </Card>
        <Card title="In stock">
          <p className="text-2xl font-semibold text-gray-900">
            {item.stock_on_hand != null ? item.stock_on_hand.toLocaleString() : "—"}
          </p>
          {item.stock_reserved != null && item.stock_reserved > 0 && (
            <p className="mt-1 text-xs text-gray-500">
              {item.stock_reserved.toLocaleString()} reserved
            </p>
          )}
          <p className="mt-1 text-xs text-gray-500">{item.base_unit ?? "base units"}</p>
        </Card>
        <Card title="Cost price">
          <p className="text-sm text-gray-700">
            {item.cost_price !== undefined && item.cost_price !== null
              ? formatKes(item.cost_price)
              : "Hidden or not set"}
          </p>
          {item.updated_at && (
            <p className="mt-1 text-xs text-gray-500">Updated {formatDateTime(item.updated_at)}</p>
          )}
        </Card>
        <Card title="Selling price">
          <p
            className={`text-sm ${
              atOrBelowCostPrice(item.selling_price, item.cost_price)
                ? "font-semibold text-red-600"
                : "text-gray-700"
            }`}
          >
            {item.selling_price != null ? formatKes(item.selling_price) : "Not set"}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            {item.selling_price != null
              ? "Used as the POS unit price"
              : "Set a selling price before this product can be sold at POS"}
          </p>
          {atOrBelowCostPrice(item.selling_price, item.cost_price) && (
            <p className="mt-1 text-xs font-medium text-red-600">
              At or below cost price — sales will run at zero or negative margin.
            </p>
          )}
        </Card>
      </div>

      <Card title="Varieties">
        <div className="space-y-3">
          {item.variants.map((variant) => {
            const variantPrice = attributeSellingPrice(variant.attributes);
            const variantBelowCost = atOrBelowCostPrice(
              variantPrice,
              variantCostPrice(variant.attributes, item.cost_price),
            );
            return (
              <div key={variant.id} className="rounded-lg border border-gray-200 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-gray-900">{variant.name ?? item.name}</p>
                    <p className="font-mono text-xs text-gray-500">{variant.sku}</p>
                  </div>
                  <Badge tone={variant.status === "active" ? "green" : "gray"}>
                    {variant.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  {variant.base_unit ?? "—"}
                  {variant.packaging_unit
                    ? ` · 1 ${variant.packaging_unit} = ${variant.packaging_factor ?? "?"} ${variant.base_unit ?? ""}`
                    : ""}
                </p>
                {variantPrice !== null && (
                  <p
                    className={`mt-1 text-xs ${
                      variantBelowCost ? "font-semibold text-red-600" : "text-gray-500"
                    }`}
                    title={variantBelowCost ? "Selling price is at or below cost" : undefined}
                  >
                    Selling {formatKes(variantPrice)}
                    {variantBelowCost ? " — at or below cost" : ""}
                  </p>
                )}
              </div>
            );
          })}
          {canUpdate && <AddVariantForm tenantId={tenantId} product={item} />}
        </div>
      </Card>

      <PriceOverridesCard tenantId={tenantId} product={item} canUpdate={canUpdate} />
      <BarcodesCard tenantId={tenantId} product={item} canUpdate={canUpdate} />
      <PurchaseHistoryCard tenantId={tenantId} productId={item.id} />
      {canUpdate && <EditProductForm key={item.id} tenantId={tenantId} product={item} defaultOpen={autoEdit} />}
    </div>
  );
}
