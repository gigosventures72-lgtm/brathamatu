import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { useEffect, useState, type FormEvent } from "react";
import { Download, PackagePlus, Ruler, Tags, Upload, Barcode } from "lucide-react";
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
import { ProductImage } from "../../components/ProductImage";
import { api, ApiError } from "../../lib/api/client";
import type { CatalogueImport, Product } from "../../lib/api/schemas";
import { productSchema } from "../../lib/api/schemas";
import {
  useCatalogueImport,
  useCatalogueImports,
  useCatalogueSummary,
  useCatalogueAttributes,
  useCatalogueRecommendations,
  useAnalyzeCatalogue,
  useCreateCatalogueAttribute,
  useReviewCatalogueRecommendation,
  useCommitCatalogueImport,
  useCreateProduct,
  useCreateProductCategory,
  useCreateUnit,
  useCreateUnitConversion,
  useCurrentUser,
  useDeclareCatalogue,
  useDiscontinueProduct,
  usePricingEstimate,
  useUpdateProduct,
  useProductCategories,
  useProducts,
  useTenantActivities,
  useUnitDirectory,
  useUpdateImportMapping,
  useUploadCatalogueImport,
  useUploadProductImage,
  useGenerateCatalogueBarcodes,
} from "../../lib/auth/hooks";
import { formatDateTime, formatKes } from "../../lib/formatting";
import { atOrBelowCostPrice, anyVariantBelowCost } from "../../lib/pricing";
import { CollapsibleForm } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { CatalogueSetupCard } from "./CatalogueSetupCard";
import { BarcodeScanDialog } from "../pos/BarcodeScanDialog";
import { buildBarcodeLabelsSheetHtml } from "../../lib/documents/barcodeLabel";
import { viewDocumentHtml } from "../../lib/documents/document";
import { downloadBarcodeLabelsPdf } from "../../lib/documents/barcodeLabelsPdf";
import { printReceiptDocument, resolvePosDevices } from "../../lib/pos/deviceConfig";
import { usePosDevicesConfig } from "../../lib/pos/hooks";

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0]?.[0];
    return first ?? error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The change could not be saved. Try again.";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function statusTone(status: string): "gray" | "green" | "red" | "amber" {
  if (["active", "ready", "committed", "issued"].includes(status)) return "green";
  if (["failed", "error", "discontinued"].includes(status)) return "red";
  if (["queued", "processing", "committing", "draft"].includes(status)) return "amber";
  return "gray";
}

type Tab = "products" | "barcodes" | "imports" | "units" | "intelligence";

const initialProductValues = {
  name: "",
  sku: "",
  variant_name: "",
  brand: "",
  category: "",
  barcode: "",
  base_unit: "piece",
  packaging_unit: "",
  packaging_factor: "",
  reorder_level: "",
  cost_price: "",
  discount_percent: "",
  discount_amount: "",
  max_discount_percent: "",
  max_discount_amount: "",
  selling_price: "",
  second_price: "",
  tracking_mode: "quantity",
};

const defaultDeclaration =
  "I declare that the product catalogue listed in this stock-taking account is complete, accurate and up to date as at the date of this declaration, and that every sellable SKU and barcode has been included.";

function LabelPrintDialog({
  tenantId,
  product,
  onClose,
}: {
  tenantId: string;
  product: Product;
  onClose: () => void;
}) {
  const devicesQuery = usePosDevicesConfig(tenantId);
  const deviceConfig = resolvePosDevices(devicesQuery.data);
  const variants = product.variants.length > 0 ? product.variants : [null];
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(variants.map((_, index) => index)),
  );
  const [copies, setCopies] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function toggle(index: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  function sheetItems() {
    return [...selected].map((variantIndex) => ({
      product,
      variantIndex,
      copies,
    }));
  }

  function sheetHtml() {
    return buildBarcodeLabelsSheetHtml(sheetItems(), {
      paperWidthMm: deviceConfig.printer.paper_width_mm,
    });
  }

  function preview() {
    if (selected.size === 0) return;
    setError(null);
    const win = viewDocumentHtml("Barcode labels", sheetHtml());
    if (!win) setError("Pop-ups are blocked. Allow pop-ups to preview labels.");
  }

  async function print() {
    setPrinting(true);
    setError(null);
    try {
      const html = sheetHtml();
      const outcome = await printReceiptDocument("Barcode labels", html, deviceConfig);
      if (outcome === "skipped") {
        setError("Printing is disabled in POS device settings.");
        return;
      }
      onClose();
    } finally {
      setPrinting(false);
    }
  }

  function downloadPdf() {
    setDownloadingPdf(true);
    try {
      const items = [...selected].map((variantIndex) => ({
        product,
        variantIndex,
        copies,
      }));
      downloadBarcodeLabelsPdf(items, {
        paperWidthMm: deviceConfig.printer.paper_width_mm,
        filename: `barcode-labels-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`,
      });
      onClose();
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Print barcode labels</DialogTitle>
          <DialogDescription>
            {product.name} — select varieties and how many labels each.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          <div className="space-y-2">
            {variants.map((variant, index) => {
              const barcode =
                variant?.barcodes.find((b) => b.is_primary)?.barcode ??
                variant?.barcodes[0]?.barcode ??
                product.barcode ??
                "";
              const label = variant?.name ?? product.variant_name ?? product.name;
              return (
                <label
                  key={variant?.id ?? "base"}
                  className="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(index)}
                    onChange={() => toggle(index)}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-gray-900">{label}</span>
                    <span className="block font-mono text-xs text-gray-500">
                      {barcode || "No barcode — run Generate barcodes first"}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <Field
            label="Copies per variety"
            name="label_copies"
            type="number"
            min={1}
            max={99}
            value={String(copies)}
            onChange={(event) => setCopies(Math.max(1, Math.min(99, Number(event.target.value) || 1)))}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={preview} disabled={selected.size === 0}>
              Preview
            </Button>
            <Button variant="secondary" onClick={downloadPdf} loading={downloadingPdf} disabled={selected.size === 0}>
              Download PDF
            </Button>
            <Button onClick={print} loading={printing} disabled={selected.size === 0}>
              Print labels
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function productHasBarcode(product: Product, code: string): boolean {
  if (product.barcode === code) return true;
  return product.variants.some((variant) =>
    variant.barcodes.some((entry) => entry.barcode === code),
  );
}

/**
 * Scan-or-type a barcode, check the catalogue, then either open the matching
 * product or jump straight into the add-product form with the code filled in.
 */
function BarcodeLookupDialog({
  tenantId,
  initialCode,
  onClose,
  onAddProduct,
}: {
  tenantId: string;
  initialCode?: string;
  onClose: () => void;
  onAddProduct: (code: string) => void;
}) {
  const [code, setCode] = useState(initialCode ?? "");
  const [busy, setBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [result, setResult] = useState<
    | { status: "idle" }
    | { status: "found"; product: Product }
    | { status: "missing" }
  >({ status: "idle" });
  const [error, setError] = useState<string | null>(null);

  async function lookup(value: string) {
    const trimmed = value.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(null);
    setResult({ status: "idle" });
    try {
      const { data } = await api.getWithMeta<unknown[]>(
        `/tenants/${tenantId}/products?search=${encodeURIComponent(trimmed)}&per_page=50`,
      );
      const products = (data ?? []).map((item) => productSchema.parse(item));
      const match = products.find((product) => productHasBarcode(product, trimmed));
      setResult(match ? { status: "found", product: match } : { status: "missing" });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add product by barcode</DialogTitle>
          <DialogDescription>
            Scan or type a barcode to check the catalogue, then add the product if it is new.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void lookup(code);
            }}
          >
            <Field
              label="Barcode"
              name="barcode_lookup"
              placeholder="Scan or type the barcode"
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
            <div className="flex items-end gap-2 pb-0.5">
              <Button type="submit" loading={busy} disabled={!code.trim()}>
                Check
              </Button>
              <Button type="button" variant="secondary" onClick={() => setCameraOpen(true)}>
                Scan
              </Button>
            </div>
          </form>
          <p className="text-xs text-gray-500">
            USB/Bluetooth scanners type into this field and press Enter automatically.
          </p>
          {result.status === "found" && (
            <Alert kind="success">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{result.product.name}</strong> is already in the catalogue
                  {result.product.sku ? ` (SKU ${result.product.sku})` : ""}.
                </span>
                <Link
                  to="/business/catalogue/products/$productId"
                  params={{ productId: result.product.id }}
                  search={{ edit: undefined }}
                  className="font-semibold underline underline-offset-2"
                  onClick={onClose}
                >
                  View product
                </Link>
              </span>
            </Alert>
          )}
          {result.status === "missing" && (
            <Alert kind="info">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Barcode <strong className="font-mono">{code.trim()}</strong> is not in the
                  catalogue yet.
                </span>
                <Button
                  onClick={() => {
                    onAddProduct(code.trim());
                    onClose();
                  }}
                >
                  Add this product
                </Button>
              </span>
            </Alert>
          )}
          <div className="flex justify-end">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
      <BarcodeScanDialog
        open={cameraOpen}
        onOpenChange={setCameraOpen}
        busy={busy}
        onCode={(scanned) => {
          setCode(scanned);
          setCameraOpen(false);
          void lookup(scanned);
        }}
      />
    </Dialog>
  );
}

function ProductsPanel({
  tenantId,
  canCreate,
  canUpdate,
  formSignal = 0,
  barcodePrefill = null,
}: {
  tenantId: string;
  canCreate: boolean;
  canUpdate: boolean;
  formSignal?: number;
  barcodePrefill?: { code: string; nonce: number } | null;
}) {
  const [filters, setFilters] = useState(() => ({
    search: new URLSearchParams(window.location.search).get("search") ?? "",
    status: "",
    page: 1,
  }));
  const products = useProducts(tenantId, {
    search: filters.search || undefined,
    status: filters.status || undefined,
    page: filters.page,
  });
  const categories = useProductCategories(tenantId);
  const units = useUnitDirectory(tenantId);
  const tenantActivities = useTenantActivities(tenantId);
  const sellableActivities = (tenantActivities.data ?? []).filter(
    (activity) => activity.status === "active",
  );
  const [activitySelection, setActivitySelection] = useState<string[] | null>(null);
  const selectedActivityIds =
    activitySelection ?? sellableActivities.map((activity) => activity.id);
  const setupActivityId = new URLSearchParams(window.location.search).get("activity");
  const setupActivity = sellableActivities.find((activity) => activity.id === setupActivityId);
  const createProduct = useCreateProduct(tenantId);
  const uploadProductImage = useUploadProductImage(tenantId);
  const createCategory = useCreateProductCategory(tenantId);
  const discontinue = useDiscontinueProduct(tenantId);
  const updateProduct = useUpdateProduct(tenantId);
  const [values, setValues] = useState(initialProductValues);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [categoryName, setCategoryName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);
  const [autoBarcode, setAutoBarcode] = useState(true);

  // "Add by barcode" hand-off: fill the scanned/typed code into the form and
  // stop auto-generation so the scanned code is kept as the product barcode.
  useEffect(() => {
    if (!barcodePrefill) return;
    setValues((current) => ({ ...current, barcode: barcodePrefill.code }));
    setAutoBarcode(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barcodePrefill?.nonce]);

  function set(key: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setNotice(null);
    createProduct.mutate(
      {
        name: values.name,
        sku: values.sku,
        variant_name: values.variant_name || null,
        brand: values.brand || null,
        category: values.category || null,
        barcode: values.barcode || null,
        generate_barcode: autoBarcode && !values.barcode,
        base_unit: values.base_unit || "piece",
        packaging_unit: values.packaging_unit || null,
        packaging_factor: values.packaging_factor ? Number(values.packaging_factor) : null,
        reorder_level: values.reorder_level ? Number(values.reorder_level) : null,
        cost_price: values.cost_price ? Number(values.cost_price) : null,
        discount_percent: values.discount_percent ? Number(values.discount_percent) : 0,
        discount_amount: values.discount_amount ? Number(values.discount_amount) : null,
        max_discount_percent: values.max_discount_percent ? Number(values.max_discount_percent) : null,
        max_discount_amount: values.max_discount_amount ? Number(values.max_discount_amount) : null,
        selling_price: values.selling_price ? Number(values.selling_price) : null,
        second_price: values.second_price ? Number(values.second_price) : null,
        tracking_mode: values.tracking_mode,
        ...(sellableActivities.length > 1
          ? {
              activities: selectedActivityIds.map((id) => ({ id, is_available: true })),
            }
          : {}),
        status: "active",
      },
      {
        onSuccess: (product) => {
          const imageToUpload = imageFile;
          setValues(initialProductValues);
          setImageFile(null);
          setActivitySelection(null);
          if (imageToUpload) {
            setNotice(`${product.name} added. Uploading its image…`);
            uploadProductImage.mutate(
              { productId: product.id, file: imageToUpload },
              {
                onSuccess: () => setNotice(`${product.name} added with an image.`),
                onError: (err) =>
                  setError(
                    `Product added, but its image could not be uploaded: ${describeError(err)}`,
                  ),
              },
            );
            return;
          }
          setNotice(`${product.name} added to the catalogue.`);
        },
        onError: (err) => {
          if (err instanceof ApiError) {
            const nextFieldErrors = Object.fromEntries(
              Object.entries(err.details).map(([field, messages]) => [field, messages[0]]),
            );
            setFieldErrors(nextFieldErrors);
            setError(Object.keys(nextFieldErrors).length > 0 ? err.message : describeError(err));
            return;
          }
          setError(describeError(err));
        },
      },
    );
  }

  return (
    <div className="space-y-5">
      <Card
        title="Product catalogue"
        actions={
          <span className="text-xs text-gray-500">
            {products.data ? `${products.data.pagination.total} products` : ""}
          </span>
        }
      >
        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}
          {setupActivity && (
            <Alert kind="info">
              Setting up items for <strong>{setupActivity.name}</strong>. Products you add here
              appear in the POS under the activities selected below — check {setupActivity.name}{" "}
              (and any others) so they can be sold.
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_160px_auto]">
            <Field
              label="Search"
              name="product_search"
              placeholder="Name, brand, SKU or barcode"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value, page: 1 }))
              }
            />
            <Select
              label="Status"
              name="product_status"
              value={filters.status}
              onChange={(event) =>
                setFilters((current) => ({ ...current, status: event.target.value, page: 1 }))
              }
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="discontinued">Discontinued</option>
            </Select>
            <div className="flex items-end">
              <Button
                variant="secondary"
                onClick={() => setFilters({ search: "", status: "", page: 1 })}
              >
                Reset filters
              </Button>
            </div>
          </div>

          {products.isLoading && <PageLoader label="Loading products…" />}
          {products.isError && <Alert kind="error">Products could not be loaded.</Alert>}
          {products.data && products.data.products.length === 0 && (
            <EmptyState
              title="No products yet"
              description="Add a product manually or import your catalogue from a CSV or XLSX file."
            />
          )}
          {products.data && products.data.products.length > 0 && (
            <>
              <Table
                headers={[
                  "Product",
                  "SKU",
                  "Barcode",
                  "Category",
                  "Packaging",
                  "Selling price",
                  "In stock",
                  "Status",
                  "",
                ]}
              >
                {products.data.products.map((product: Product) => {
                  const priceBelowCost = atOrBelowCostPrice(
                    product.selling_price,
                    product.cost_price,
                  );
                  const variantBelowCost = anyVariantBelowCost(
                    product.variants,
                    product.cost_price,
                  );
                  return (
                    <tr key={product.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <ProductImage
                            imageUrl={product.image_url}
                            name={product.name}
                            className="h-10 w-10 shrink-0 rounded-lg border border-gray-200 object-cover"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900">{product.name}</p>
                            <p className="text-xs text-gray-500">{product.brand ?? "No brand"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">
                        {product.sku ?? "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">
                        {product.barcode ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{product.category?.name ?? "—"}</td>
                      <td className="px-4 py-3 text-gray-600">
                        {product.packaging_unit
                          ? `1 ${product.packaging_unit} = ${product.packaging_factor ?? "?"} ${product.base_unit ?? ""}`
                          : (product.base_unit ?? "—")}
                      </td>
                      <td
                        className={`px-4 py-3 ${
                          priceBelowCost ? "font-semibold text-red-600" : "text-gray-600"
                        }`}
                        title={
                          priceBelowCost
                            ? "Selling price is at or below cost"
                            : variantBelowCost
                              ? "A variety sells at or below cost"
                              : undefined
                        }
                      >
                        {product.selling_price != null ? formatKes(product.selling_price) : "—"}
                        {product.second_price != null && (
                          <div className="text-xs text-indigo-600">
                            2nd {formatKes(product.second_price)}
                          </div>
                        )}
                        {variantBelowCost && !priceBelowCost && (
                          <span
                            className="ml-1.5 inline-flex items-center rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700"
                            title="A variety sells at or below cost"
                          >
                            variant
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {product.stock_on_hand != null
                          ? `${product.stock_on_hand.toLocaleString()}${product.stock_reserved ? ` (${product.stock_reserved.toLocaleString()} reserved)` : ""}`
                          : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={statusTone(product.status)}>{product.status}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-2">
                          <Link
                            to="/business/catalogue/products/$productId"
                            params={{ productId: product.id }}
                            search={{ edit: undefined }}
                            className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                          >
                            Open
                          </Link>
                          {canUpdate && (
                            <Link
                              to="/business/catalogue/products/$productId"
                              params={{ productId: product.id }}
                              search={{ edit: true }}
                              className="inline-flex items-center rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-100"
                            >
                              Edit
                            </Link>
                          )}
                          <Button
                            variant="secondary"
                            onClick={() => setLabelProduct(product)}
                          >
                            Labels
                          </Button>
                          {canUpdate && product.status === "discontinued" && (
                            <Button
                              variant="secondary"
                              loading={
                                updateProduct.isPending &&
                                updateProduct.variables?.productId === product.id
                              }
                              onClick={() => {
                                setError(null);
                                setNotice(null);
                                updateProduct.mutate(
                                  { productId: product.id, input: { status: "active" } },
                                  {
                                    onSuccess: () => setNotice(`${product.name} reactivated.`),
                                    onError: (err) => setError(describeError(err)),
                                  },
                                );
                              }}
                            >
                              Reactivate
                            </Button>
                          )}
                          {canUpdate && product.status !== "discontinued" && (
                            <Button
                              variant="secondary"
                              loading={
                                discontinue.isPending && discontinue.variables === product.id
                              }
                              onClick={() => {
                                if (!window.confirm(`Mark ${product.name} as discontinued?`))
                                  return;
                                setError(null);
                                setNotice(null);
                                discontinue.mutate(product.id, {
                                  onSuccess: () =>
                                    setNotice(`${product.name} marked discontinued.`),
                                  onError: (err) => setError(describeError(err)),
                                });
                              }}
                            >
                              Discontinue
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </Table>
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>
                  Page {products.data.pagination.current_page} of{" "}
                  {products.data.pagination.last_page}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={products.data.pagination.current_page <= 1}
                    onClick={() =>
                      setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={
                      products.data.pagination.current_page >= products.data.pagination.last_page
                    }
                    onClick={() =>
                      setFilters((current) => ({ ...current, page: current.page + 1 }))
                    }
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>

      {canCreate && (
        <Card title="Add a product">
          <CollapsibleForm
            key={`product-form-${formSignal}`}
            label="Add a product"
            defaultOpen={formSignal > 0}
          >
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field
                  label="Product name"
                  name="product_name"
                  required
                  value={values.name}
                  error={fieldErrors.name}
                  onChange={(e) => set("name", e.target.value)}
                />
                <Field
                  label="SKU"
                  name="product_sku"
                  required
                  value={values.sku}
                  error={fieldErrors.sku}
                  onChange={(e) => set("sku", e.target.value)}
                />
                <Field
                  label="Variety name"
                  name="product_variant"
                  placeholder="e.g. 500 ml"
                  value={values.variant_name}
                  error={fieldErrors.variant_name}
                  onChange={(e) => set("variant_name", e.target.value)}
                />
                <Select
                  label="What are you selling?"
                  name="product_tracking_mode"
                  value={values.tracking_mode}
                  onChange={(e) => set("tracking_mode", e.target.value)}
                  hint="Services sell in POS without stock counting or inventory movements"
                >
                  <option value="quantity">Stocked product</option>
                  <option value="batch">Batch-tracked product</option>
                  <option value="serial">Serial-tracked product</option>
                  <option value="expiry">Expiry-tracked product</option>
                  <option value="combination">Batch + serial product</option>
                  <option value="service">Service (no stock)</option>
                </Select>
                <Field
                  label="Brand"
                  name="product_brand"
                  value={values.brand}
                  error={fieldErrors.brand}
                  onChange={(e) => set("brand", e.target.value)}
                />
                <Field
                  label="Category"
                  name="product_category"
                  list="product-category-options"
                  value={values.category}
                  error={fieldErrors.category}
                  onChange={(e) => set("category", e.target.value)}
                  hint="Existing or new category name"
                />
                <datalist id="product-category-options">
                  {(categories.data ?? []).map((category) => (
                    <option key={category.id} value={category.name} />
                  ))}
                </datalist>
                <Field
                  label="Barcode"
                  name="product_barcode"
                  value={values.barcode}
                  error={fieldErrors.barcode}
                  onChange={(e) => set("barcode", e.target.value)}
                  onKeyDown={(e) => {
                    // Scanner-gun Enter must not submit the half-filled form.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  hint="Scan or type — press Tab to continue"
                />
                <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={autoBarcode}
                    onChange={(e) => setAutoBarcode(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                  />
                  Auto-generate barcode if left blank
                </label>
                <Select
                  label="Base unit"
                  name="product_base_unit"
                  value={values.base_unit}
                  onChange={(e) => set("base_unit", e.target.value)}
                  hint={(() => {
                    const unit = (units.data?.units ?? []).find((u) => u.code === values.base_unit);
                    if (!unit) return "Stock is counted and tracked in this unit.";
                    const parts = [unit.description];
                    if (unit.example) parts.push(`e.g. ${unit.example}`);
                    parts.push("Stock is counted and tracked in this unit.");
                    return parts.join(" ");
                  })()}
                >
                  {(units.data?.units ?? []).map((unit) => (
                    <option key={unit.code} value={unit.code}>
                      {unit.name} ({unit.code}){unit.is_base ? " — base" : ""}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Packaging unit"
                  name="product_packaging_unit"
                  value={values.packaging_unit}
                  error={fieldErrors.packaging_unit}
                  onChange={(e) => set("packaging_unit", e.target.value)}
                  hint={
                    values.packaging_unit
                      ? (() => {
                          const unit = (units.data?.units ?? []).find(
                            (u) => u.code === values.packaging_unit,
                          );
                          const base = (units.data?.units ?? []).find(
                            (u) => u.code === values.base_unit,
                          );
                          const head = unit?.description ?? "A selling or purchasing unit.";
                          return `${head} It converts to ${base?.name ?? values.base_unit} via the factor below.`;
                        })()
                      : "Optional selling or purchasing unit (e.g. pack, box, carton). Leave empty to sell in the base unit."
                  }
                >
                  <option value="">Sell in base unit</option>
                  {(units.data?.units ?? [])
                    .filter((unit) => unit.code !== values.base_unit)
                    .map((unit) => (
                      <option key={unit.code} value={unit.code}>
                        {unit.name} ({unit.code})
                      </option>
                    ))}
                </Select>
                <Field
                  label="Base units per pack"
                  name="product_packaging_factor"
                  type="number"
                  min="0"
                  step="any"
                  value={values.packaging_factor}
                  error={fieldErrors.packaging_factor}
                  onChange={(e) => set("packaging_factor", e.target.value)}
                  hint="Required when a packaging unit is set"
                />
                <Field
                  label="Reorder level"
                  name="product_reorder_level"
                  type="number"
                  min="0"
                  step="any"
                  value={values.reorder_level}
                  error={fieldErrors.reorder_level}
                  onChange={(e) => set("reorder_level", e.target.value)}
                  hint="Flag as low stock in inventory when quantity falls to this level (base units)"
                />
                <Field
                  label="Cost price (KSh)"
                  name="product_cost_price"
                  type="number"
                  min="0"
                  step="any"
                  value={values.cost_price}
                  error={fieldErrors.cost_price}
                  onChange={(e) => set("cost_price", e.target.value)}
                  hint="Hidden from stock-taking workers"
                />
                <Field
                  label="Product discount (%)"
                  name="product_discount_percent"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={values.discount_percent}
                  error={fieldErrors.discount_percent}
                  onChange={(e) => set("discount_percent", e.target.value)}
                  hint="Auto-applied to every POS sale of this product — or set an amount below"
                />
                <Field
                  label="Product discount amount (KSh)"
                  name="product_discount_amount"
                  type="number"
                  min="0"
                  step="any"
                  value={values.discount_amount}
                  error={fieldErrors.discount_amount}
                  onChange={(e) => set("discount_amount", e.target.value)}
                  hint="Fixed KSh off each unit — takes precedence over the % when set"
                />
                <Field
                  label="Max staff discount (%)"
                  name="product_max_discount_percent"
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={values.max_discount_percent}
                  error={fieldErrors.max_discount_percent}
                  onChange={(e) => set("max_discount_percent", e.target.value)}
                  hint="Cashiers can't discount this product beyond this % without approval"
                />
                <Field
                  label="Max staff discount amount (KSh)"
                  name="product_max_discount_amount"
                  type="number"
                  min="0"
                  step="any"
                  value={values.max_discount_amount}
                  error={fieldErrors.max_discount_amount}
                  onChange={(e) => set("max_discount_amount", e.target.value)}
                  hint="Absolute cap on manual discounts per line — applies alongside the % limit"
                />
                <Field
                  label="Selling price (KSh)"
                  name="product_selling_price"
                  type="number"
                  min="0"
                  step="any"
                  value={values.selling_price}
                  error={fieldErrors.selling_price}
                  onChange={(e) => set("selling_price", e.target.value)}
                  hint={
                    values.selling_price !== "" &&
                    values.cost_price !== "" &&
                    atOrBelowCostPrice(Number(values.selling_price), Number(values.cost_price))
                      ? "At or below cost price — zero or negative margin."
                      : "Used as the authoritative POS unit price"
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
                  name="product_second_price"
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
                      : "Optional — cashiers can charge this alternate price; sales are reported to admins"
                  }
                  hintTone={
                    values.second_price !== "" &&
                    values.cost_price !== "" &&
                    atOrBelowCostPrice(Number(values.second_price), Number(values.cost_price))
                      ? "danger"
                      : "default"
                  }
                />
                {sellableActivities.length > 1 && (
                  <fieldset className="sm:col-span-2 lg:col-span-3">
                    <legend className="text-sm font-medium text-gray-700">
                      Sell in activities
                    </legend>
                    <p className="mb-2 text-xs text-gray-500">
                      The item only appears in the POS for the activities you select.
                    </p>
                    <div className="flex flex-wrap gap-3">
                      {sellableActivities.map((activity) => (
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
                          {activity.is_primary ? " (primary)" : ""}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <div className="space-y-1">
                  <label
                    htmlFor="product_image"
                    className="block text-sm font-medium text-gray-700"
                  >
                    Product image
                  </label>
                  <input
                    id="product_image"
                    name="product_image"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => setImageFile(event.target.files?.[0] ?? null)}
                    className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-gray-700"
                  />
                  <p className="text-xs text-gray-500">JPEG, PNG or WebP; up to 5 MB.</p>
                </div>
              </div>
              <Button
                type="submit"
                loading={createProduct.isPending || uploadProductImage.isPending}
                disabled={createProduct.isPending || uploadProductImage.isPending}
              >
                Add product
              </Button>
            </form>
          </CollapsibleForm>
        </Card>
      )}

      {canUpdate && (
        <div id="catalogue-categories">
          <Card title="Categories">
            <div className="space-y-4">
              {categories.data && categories.data.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {categories.data.map((category) => (
                    <span
                      key={category.id}
                      className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-700"
                    >
                      {category.name}
                      <span className="ml-1 text-gray-500">{category.products_count}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500">No categories yet.</p>
              )}
              <CollapsibleForm label="Add a category">
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    setError(null);
                    createCategory.mutate(
                      { name: categoryName },
                      {
                        onSuccess: () => setCategoryName(""),
                        onError: (err) => setError(describeError(err)),
                      },
                    );
                  }}
                >
                  <Field
                    label="New category"
                    name="category_name"
                    required
                    value={categoryName}
                    onChange={(e) => setCategoryName(e.target.value)}
                  />
                  <Button type="submit" variant="secondary" loading={createCategory.isPending}>
                    Add category
                  </Button>
                </form>
              </CollapsibleForm>
            </div>
          </Card>
        </div>
      )}

      {labelProduct && (
        <LabelPrintDialog
          tenantId={tenantId}
          product={labelProduct}
          onClose={() => setLabelProduct(null)}
        />
      )}
    </div>
  );
}

function ImportDetail({ tenantId, importId }: { tenantId: string; importId: string }) {
  const detail = useCatalogueImport(tenantId, importId);
  const updateMapping = useUpdateImportMapping(tenantId);
  const commit = useCommitCatalogueImport(tenantId);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [strategy, setStrategy] = useState<"skip" | "update">("skip");
  const [generateBarcodes, setGenerateBarcodes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const item = detail.data;

  if (detail.isLoading) return <PageLoader label="Loading import…" />;
  if (detail.isError) return <Alert kind="error">This import could not be loaded.</Alert>;
  if (!item) return null;

  const itemId = item.id;
  const currentMapping = Object.keys(mapping).length > 0 ? mapping : item.mapping;
  const locked =
    item.status === "committed" ||
    item.status === "processing" ||
    item.status === "committing" ||
    item.status === "queued";

  function setMappingField(field: string, header: string) {
    setMapping({ ...currentMapping, [field]: header });
  }

  function submitMapping(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    updateMapping.mutate(
      {
        importId: itemId,
        mapping: Object.fromEntries(Object.entries(currentMapping).filter(([, value]) => value)),
      },
      {
        onSuccess: () => setNotice("Column mapping saved and rows revalidated."),
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  async function downloadErrors() {
    setDownloading(true);
    setError(null);
    try {
      const blob = await api.download(`/tenants/${tenantId}/catalogue/imports/${itemId}/errors`);
      downloadBlob(blob, "catalogue-import-errors.csv");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Card
      title={`Import — ${item.original_name}`}
      actions={<Badge tone={statusTone(item.status)}>{item.status}</Badge>}
    >
      <div className="space-y-5">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}
        {item.status === "failed" && item.error_message && (
          <Alert kind="error">{item.error_message}</Alert>
        )}
        {item.status === "committing" && (
          <Alert kind="info">
            Import is being committed to the catalogue — this page updates automatically when it
            finishes. Very large files can take several minutes.
          </Alert>
        )}

        <div className="stagger grid gap-3 sm:grid-cols-4">
          <StatCard label="Rows" value={item.total_rows} to="#preview" />
          <StatCard label="Valid" value={item.valid_rows} to="#preview" />
          <StatCard label="Duplicates" value={item.duplicate_rows} to="#preview" />
          <StatCard label="Errors" value={item.error_rows} to="#preview" />
        </div>

        {!locked && item.canonical_fields.length > 0 && (
          <CollapsibleForm label="Open column mapping">
            <form
              onSubmit={submitMapping}
              className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-4"
            >
              <h3 className="text-sm font-semibold text-gray-900">Map your columns</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {item.canonical_fields.map((canonical) => (
                  <Select
                    key={canonical.field}
                    label={
                      canonical.field === "name" || canonical.field === "sku"
                        ? `${canonical.label} *`
                        : canonical.label
                    }
                    name={`mapping_${canonical.field}`}
                    value={currentMapping[canonical.field] ?? ""}
                    onChange={(event) => setMappingField(canonical.field, event.target.value)}
                  >
                    <option value="">Not mapped</option>
                    {item.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </Select>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="secondary" loading={updateMapping.isPending}>
                  Save mapping &amp; revalidate
                </Button>
                {item.error_rows > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    loading={downloading}
                    onClick={downloadErrors}
                  >
                    Download error report
                  </Button>
                )}
              </div>
            </form>
          </CollapsibleForm>
        )}

        {item.rows.length > 0 && (
          <div id="preview">
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Preview</h3>
            <Table headers={["Row", "Status", "Name", "SKU", "Barcode", "Issues"]}>
              {item.rows.map((row) => (
                <tr
                  key={row.row_number}
                  className={row.status === "error" ? "bg-red-50" : undefined}
                >
                  <td className="px-4 py-2 text-gray-500">{row.row_number}</td>
                  <td className="px-4 py-2">
                    <Badge
                      tone={statusTone(
                        row.status === "valid"
                          ? "active"
                          : row.status === "error"
                            ? "failed"
                            : "queued",
                      )}
                    >
                      {row.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2 text-gray-700">{row.values.name ?? "—"}</td>
                  <td className="px-4 py-2 font-mono text-xs text-gray-600">
                    {row.values.sku ?? "—"}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs text-gray-600">
                    {row.values.barcode ?? "—"}
                  </td>
                  <td className="px-4 py-2 text-xs text-red-700">{row.errors.join("; ") || "—"}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}

        {!locked && item.valid_rows > 0 && (
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-gray-300 p-4">
            <Select
              label="If a SKU or barcode already exists"
              name="duplicate_strategy"
              value={strategy}
              onChange={(event) => setStrategy(event.target.value as "skip" | "update")}
            >
              <option value="skip">Skip the imported row</option>
              <option value="update">Update the existing product</option>
            </Select>
            <label className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700">
              <input
                type="checkbox"
                checked={generateBarcodes}
                onChange={(event) => setGenerateBarcodes(event.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              Auto-generate barcodes for products missing them
            </label>
            <Button
              loading={commit.isPending}
              onClick={() => {
                setError(null);
                setNotice(null);
                if (item.error_rows > 0 && item.partial_policy === "all_or_nothing") {
                  setError("This import is all-or-nothing and still has invalid rows.");
                  return;
                }
                commit.mutate(
                  { importId: item.id, strategy, generateBarcodes },
                  {
                    onSuccess: () =>
                      setNotice(
                        "Commit started — large imports can take a while. The status updates automatically when finished.",
                      ),
                    onError: (err) => setError(describeError(err)),
                  },
                );
              }}
            >
              Commit to catalogue
            </Button>
            {item.error_rows > 0 && item.partial_policy === "partial" && (
              <p className="text-xs text-amber-700">
                {item.valid_rows} valid rows will be imported; error rows are skipped.
              </p>
            )}
          </div>
        )}

        {item.status === "committed" && (
          <Alert kind="success">This import has been committed to the catalogue.</Alert>
        )}
      </div>
    </Card>
  );
}

function ImportsPanel({ tenantId, canImport }: { tenantId: string; canImport: boolean }) {
  const imports = useCatalogueImports(tenantId);
  const upload = useUploadCatalogueImport(tenantId);
  const [file, setFile] = useState<File | null>(null);
  const [partialPolicy, setPartialPolicy] = useState<"partial" | "all_or_nothing">("partial");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    setNotice(null);
    upload.mutate(
      { file, partialPolicy },
      {
        onSuccess: (result) => {
          setNotice(`${result.original_name} uploaded and queued for validation.`);
          setFile(null);
          setSelectedId(result.id);
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    setError(null);
    try {
      const blob = await api.download(`/tenants/${tenantId}/catalogue/template`);
      downloadBlob(blob, "catalogue-import-template.xlsx");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloadingTemplate(false);
    }
  }

  return (
    <div className="space-y-5">
      {canImport && (
        <Card
          title="Upload a catalogue file"
          actions={
            <Button
              type="button"
              variant="secondary"
              loading={downloadingTemplate}
              onClick={() => void downloadTemplate()}
            >
              Download Excel template
            </Button>
          }
        >
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}
          <CollapsibleForm label="Upload a catalogue file">
            <form onSubmit={submit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_220px_auto] sm:items-end">
                <Field
                  key={file?.name ?? "empty-file"}
                  label="CSV or XLSX file"
                  name="catalogue_file"
                  type="file"
                  accept=".csv,.txt,.xlsx"
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                  hint="CSV or XLSX up to 200 MB — CSV is recommended for very large catalogues. Include a product name and SKU column. A business can hold up to 30,000 products; rows beyond the limit are skipped on commit."
                />
                <Select
                  label="Invalid rows"
                  name="partial_policy"
                  value={partialPolicy}
                  onChange={(event) =>
                    setPartialPolicy(event.target.value as "partial" | "all_or_nothing")
                  }
                >
                  <option value="partial">Import valid rows and skip errors</option>
                  <option value="all_or_nothing">All-or-nothing</option>
                </Select>
                <Button type="submit" loading={upload.isPending} disabled={!file}>
                  Upload &amp; validate
                </Button>
              </div>
            </form>
          </CollapsibleForm>
        </Card>
      )}

      <Card title="Import history">
        <div className="space-y-4">
          {imports.isLoading && <PageLoader label="Loading imports…" />}
          {imports.isError && <Alert kind="error">Imports could not be loaded.</Alert>}
          {imports.data && imports.data.length === 0 && (
            <EmptyState
              title="No imports yet"
              description="Upload your first catalogue file to begin."
            />
          )}
          {imports.data && imports.data.length > 0 && (
            <Table headers={["File", "Status", "Rows", "Valid", "Errors", "Uploaded", ""]}>
              {imports.data.map((item: CatalogueImport) => (
                <tr key={item.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{item.original_name}</p>
                    <p className="text-xs uppercase text-gray-500">{item.extension}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{item.total_rows}</td>
                  <td className="px-4 py-3 text-gray-600">{item.valid_rows}</td>
                  <td className="px-4 py-3 text-gray-600">{item.error_rows}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {item.created_at ? formatDateTime(item.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="secondary" onClick={() => setSelectedId(item.id)}>
                      Review
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Card>

      {selectedId && <ImportDetail key={selectedId} tenantId={tenantId} importId={selectedId} />}
    </div>
  );
}

interface BarcodeRow {
  key: string;
  product: Product;
  variantIndex: number;
  variantName: string | null;
  sku: string | null;
  barcode: string;
  barcodeType: string | null;
  isPrimary: boolean;
}

function BarcodesPanel({ tenantId, canUpdate }: { tenantId: string; canUpdate: boolean }) {
  const [filters, setFilters] = useState(() => ({
    search: "",
    missingOnly: false,
    page: 1,
  }));
  const products = useProducts(tenantId, {
    search: filters.search || undefined,
    include: "variants",
    missing_barcodes: filters.missingOnly || undefined,
    page: filters.page,
  });
  const generateBarcodes = useGenerateCatalogueBarcodes(tenantId);
  const devicesQuery = usePosDevicesConfig(tenantId);
  const deviceConfig = resolvePosDevices(devicesQuery.data);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copies, setCopies] = useState(1);
  const [printing, setPrinting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const rows: BarcodeRow[] = (products.data?.products ?? []).flatMap((product) => {
    const variants = product.variants.length > 0 ? product.variants : [null];
    return variants.map((variant, variantIndex) => {
      const barcode =
        variant?.barcodes.find((b) => b.is_primary)?.barcode ??
        variant?.barcodes[0]?.barcode ??
        product.barcode ??
        "";
      return {
        key: `${product.id}:${variantIndex}`,
        product,
        variantIndex,
        variantName: variant?.name ?? product.variant_name ?? null,
        sku: variant?.sku ?? product.sku ?? null,
        barcode,
        barcodeType:
          variant?.barcodes.find((b) => b.is_primary)?.type ??
          variant?.barcodes[0]?.type ??
          product.barcode_type ??
          null,
        isPrimary: Boolean(variant?.barcodes.some((b) => b.is_primary)),
      };
    });
  });

  const missingCount = rows.filter((row) => !row.barcode).length;
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.key));

  function toggle(key: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.key)));
  }

  function selectedItems() {
    return rows
      .filter((row) => selected.has(row.key))
      .map((row) => ({ product: row.product, variantIndex: row.variantIndex, copies }));
  }

  function previewSelected() {
    const items = selectedItems();
    if (items.length === 0) return;
    setError(null);
    const win = viewDocumentHtml(
      "Barcode labels",
      buildBarcodeLabelsSheetHtml(items, {
        paperWidthMm: deviceConfig.printer.paper_width_mm,
      }),
    );
    if (!win) setError("Pop-ups are blocked. Allow pop-ups to preview labels.");
  }

  async function printSelected() {
    const items = selectedItems();
    if (items.length === 0) return;
    setPrinting(true);
    setError(null);
    try {
      const html = buildBarcodeLabelsSheetHtml(items, {
        paperWidthMm: deviceConfig.printer.paper_width_mm,
      });
      const outcome = await printReceiptDocument("Barcode labels", html, deviceConfig);
      if (outcome === "skipped") {
        setError("Printing is disabled in POS device settings.");
        return;
      }
      setNotice(`Sent ${items.length * copies} label${items.length * copies === 1 ? "" : "s"} to print.`);
    } finally {
      setPrinting(false);
    }
  }

  function downloadPdf() {
    const items = rows
      .filter((row) => selected.has(row.key))
      .map((row) => ({ product: row.product, variantIndex: row.variantIndex, copies }));
    if (items.length === 0) return;
    setDownloadingPdf(true);
    try {
      downloadBarcodeLabelsPdf(items, {
        paperWidthMm: deviceConfig.printer.paper_width_mm,
        filename: "barcode-labels.pdf",
      });
      setNotice(`Downloaded PDF with ${items.length * copies} label${items.length * copies === 1 ? "" : "s"}.`);
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card
        title="Barcodes"
        actions={
          <span className="text-xs text-gray-500">
            {products.data ? `${rows.length} ${rows.length === 1 ? "variety" : "varieties"} on this page` : ""}
          </span>
        }
      >
        <div className="space-y-4">
          {error && <Alert kind="error">{error}</Alert>}
          {notice && <Alert kind="success">{notice}</Alert>}

          <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto]">
            <Field
              label="Search"
              name="barcode_search"
              placeholder="Product, variety, SKU or barcode"
              value={filters.search}
              onChange={(event) =>
                setFilters((current) => ({ ...current, search: event.target.value, page: 1 }))
              }
            />
            <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium text-gray-700">
              <input
                type="checkbox"
                checked={filters.missingOnly}
                onChange={(event) =>
                  setFilters((current) => ({
                    ...current,
                    missingOnly: event.target.checked,
                    page: 1,
                  }))
                }
                className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
              />
              Missing barcodes only
            </label>
            <div className="flex items-end">
              <Button
                variant="secondary"
                onClick={() => setFilters({ search: "", missingOnly: false, page: 1 })}
              >
                Reset
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
            <span className="text-sm text-gray-600">
              <strong>{selected.size}</strong> selected · <strong>{missingCount}</strong> missing
              on this page
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Field
                label="Copies"
                name="label_copies_bulk"
                type="number"
                min={1}
                max={99}
                value={String(copies)}
                onChange={(event) =>
                  setCopies(Math.max(1, Math.min(99, Number(event.target.value) || 1)))
                }
              />
              <Button
                variant="secondary"
                onClick={previewSelected}
                disabled={selected.size === 0}
              >
                Preview
              </Button>
              <Button
                variant="secondary"
                onClick={printSelected}
                loading={printing}
                disabled={selected.size === 0}
              >
                Print labels
              </Button>
              <Button
                variant="secondary"
                onClick={downloadPdf}
                loading={downloadingPdf}
                disabled={selected.size === 0}
              >
                Download PDF
              </Button>
              {canUpdate && (
                <Button
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    generateBarcodes.mutate(undefined, {
                      onSuccess: (result) =>
                        setNotice(
                          result.generated > 0
                            ? `Generated ${result.generated} barcodes.`
                            : "All products already have barcodes.",
                        ),
                      onError: (err) => setError(describeError(err)),
                    });
                  }}
                  loading={generateBarcodes.isPending}
                >
                  <Barcode className="h-4 w-4" aria-hidden="true" />
                  Generate missing
                </Button>
              )}
            </div>
          </div>

          {products.isLoading && <PageLoader label="Loading barcodes…" />}
          {products.isError && <Alert kind="error">Products could not be loaded.</Alert>}
          {products.data && rows.length === 0 && (
            <EmptyState
              title={filters.missingOnly ? "No missing barcodes" : "No products yet"}
              description={
                filters.missingOnly
                  ? "Every variety on this page already has a barcode."
                  : "Add products or import your catalogue to manage barcodes here."
              }
            />
          )}
          {products.data && rows.length > 0 && (
            <>
              <Table
                headers={["", "Product", "Variety", "SKU", "Barcode", "Type", "Status"]}
              >
                <tr className="bg-gray-50">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                      aria-label="Select all varieties"
                    />
                  </td>
                  <td className="px-4 py-2 text-xs font-semibold text-gray-500" colSpan={6}>
                    Select all on this page
                  </td>
                </tr>
                {rows.map((row) => (
                  <tr key={row.key} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selected.has(row.key)}
                        onChange={() => toggle(row.key)}
                        className="h-4 w-4 rounded border-gray-300 text-brand-600 focus:ring-brand-500"
                        aria-label={`Select ${row.product.name}`}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to="/business/catalogue/products/$productId"
                        params={{ productId: row.product.id }}
                        search={{ edit: undefined }}
                        className="font-medium text-gray-900 hover:text-brand-700 hover:underline"
                      >
                        {row.product.name}
                      </Link>
                      {row.product.brand && (
                        <p className="text-xs text-gray-500">{row.product.brand}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{row.variantName ?? "—"}</td>
                    <td className="px-4 py-3 font-mono text-xs text-gray-600">
                      {row.sku ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-gray-800">
                      {row.barcode || "—"}
                    </td>
                    <td className="px-4 py-3 text-gray-600">{row.barcodeType ?? "—"}</td>
                    <td className="px-4 py-3">
                      {row.barcode ? (
                        <Badge tone="green">{row.isPrimary ? "Primary" : "Assigned"}</Badge>
                      ) : (
                        <Badge tone="amber">Missing</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
              <div className="flex items-center justify-between text-xs text-gray-500">
                <span>
                  Page {products.data.pagination.current_page} of{" "}
                  {products.data.pagination.last_page} · {products.data.pagination.total} products
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={products.data.pagination.current_page <= 1}
                    onClick={() =>
                      setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={
                      products.data.pagination.current_page >= products.data.pagination.last_page
                    }
                    onClick={() =>
                      setFilters((current) => ({ ...current, page: current.page + 1 }))
                    }
                  >
                    Next
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

function UnitsPanel({ tenantId, canUpdate }: { tenantId: string; canUpdate: boolean }) {
  const units = useUnitDirectory(tenantId);
  const createUnit = useCreateUnit(tenantId);
  const createConversion = useCreateUnitConversion(tenantId);
  const [unitValues, setUnitValues] = useState({
    code: "",
    name: "",
    dimension: "count",
    factor_to_base: "1",
    description: "",
    example: "",
  });
  const [conversion, setConversion] = useState({ from: "", to: "", factor: "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (units.isLoading) return <PageLoader label="Loading units…" />;
  if (units.isError) return <Alert kind="error">Units could not be loaded.</Alert>;

  return (
    <div className="space-y-5">
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <Card
        title="Units of measure"
        description="Base units are what stock is counted in. Other units are selling or purchasing units that convert to a base unit."
      >
        <Table
          headers={[
            "Code",
            "Name",
            "Measures",
            "What it means",
            "Factor to base",
            "Role",
            "Custom",
          ]}
        >
          {(units.data?.units ?? []).map((unit) => (
            <tr key={unit.code} className="hover:bg-gray-50">
              <td className="px-4 py-2 font-mono text-xs text-gray-700">{unit.code}</td>
              <td className="px-4 py-2 text-gray-700">{unit.name}</td>
              <td className="px-4 py-2 capitalize text-gray-600">
                {unit.dimension_label ?? unit.dimension}
              </td>
              <td className="px-4 py-2 text-gray-600">
                <span>{unit.description ?? "—"}</span>
                {unit.example && (
                  <span className="block text-xs text-gray-400">e.g. {unit.example}</span>
                )}
              </td>
              <td className="px-4 py-2 text-gray-600">{unit.factor_to_base}</td>
              <td className="px-4 py-2 text-gray-600">
                {unit.is_base ? "Base unit" : "Derived unit"}
              </td>
              <td className="px-4 py-2 text-gray-600">{unit.custom ? "Yes" : "No"}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title="Conversions">
        {units.data && units.data.conversions.length > 0 ? (
          <Table headers={["From", "To", "Factor"]}>
            {units.data.conversions.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-2 font-mono text-xs text-gray-700">{item.from}</td>
                <td className="px-4 py-2 font-mono text-xs text-gray-700">{item.to}</td>
                <td className="px-4 py-2 text-gray-600">{item.factor}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-gray-500">No conversions recorded yet.</p>
        )}
      </Card>

      {canUpdate && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Add a unit">
            <CollapsibleForm label="Add unit">
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setError(null);
                  setNotice(null);
                  createUnit.mutate(
                    {
                      code: unitValues.code,
                      name: unitValues.name,
                      dimension: unitValues.dimension,
                      factor_to_base: Number(unitValues.factor_to_base || 1),
                      description: unitValues.description || undefined,
                      example: unitValues.example || undefined,
                    },
                    {
                      onSuccess: () => {
                        setNotice(`${unitValues.name} added.`);
                        setUnitValues({
                          code: "",
                          name: "",
                          dimension: "count",
                          factor_to_base: "1",
                          description: "",
                          example: "",
                        });
                      },
                      onError: (err) => setError(describeError(err)),
                    },
                  );
                }}
              >
                <Field
                  label="Unit code"
                  name="unit_code"
                  required
                  value={unitValues.code}
                  onChange={(e) => setUnitValues((v) => ({ ...v, code: e.target.value }))}
                />
                <Field
                  label="Unit name"
                  name="unit_name"
                  required
                  value={unitValues.name}
                  onChange={(e) => setUnitValues((v) => ({ ...v, name: e.target.value }))}
                />
                <Select
                  label="Dimension"
                  name="unit_dimension"
                  value={unitValues.dimension}
                  onChange={(e) => setUnitValues((v) => ({ ...v, dimension: e.target.value }))}
                >
                  <option value="count">Count</option>
                  <option value="weight">Weight</option>
                  <option value="volume">Volume</option>
                  <option value="length">Length</option>
                  <option value="other">Other</option>
                </Select>
                <Field
                  label="Factor to base"
                  name="unit_factor"
                  type="number"
                  min="0"
                  step="any"
                  value={unitValues.factor_to_base}
                  onChange={(e) => setUnitValues((v) => ({ ...v, factor_to_base: e.target.value }))}
                />
                <Field
                  label="Description"
                  name="unit_description"
                  placeholder="What this unit measures and when to use it"
                  value={unitValues.description}
                  onChange={(e) => setUnitValues((v) => ({ ...v, description: e.target.value }))}
                />
                <Field
                  label="Example"
                  name="unit_example"
                  placeholder="e.g. a carton of 24 cans"
                  value={unitValues.example}
                  onChange={(e) => setUnitValues((v) => ({ ...v, example: e.target.value }))}
                />
                <div className="sm:col-span-2">
                  <Button type="submit" loading={createUnit.isPending}>
                    Add unit
                  </Button>
                </div>
              </form>
            </CollapsibleForm>
          </Card>

          <Card title="Add a conversion">
            <CollapsibleForm label="Add conversion">
              <form
                className="grid gap-3 sm:grid-cols-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  setError(null);
                  setNotice(null);
                  createConversion.mutate(
                    { from: conversion.from, to: conversion.to, factor: Number(conversion.factor) },
                    {
                      onSuccess: () => {
                        setNotice("Conversion saved.");
                        setConversion({ from: "", to: "", factor: "" });
                      },
                      onError: (err) => setError(describeError(err)),
                    },
                  );
                }}
              >
                <Field
                  label="From unit"
                  name="conversion_from"
                  required
                  placeholder="carton"
                  value={conversion.from}
                  onChange={(e) => setConversion((v) => ({ ...v, from: e.target.value }))}
                />
                <Field
                  label="To unit"
                  name="conversion_to"
                  required
                  placeholder="piece"
                  value={conversion.to}
                  onChange={(e) => setConversion((v) => ({ ...v, to: e.target.value }))}
                />
                <Field
                  label="Factor"
                  name="conversion_factor"
                  required
                  type="number"
                  min="0"
                  step="any"
                  value={conversion.factor}
                  onChange={(e) => setConversion((v) => ({ ...v, factor: e.target.value }))}
                  hint="1 from-unit equals this many to-units"
                />
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary" loading={createConversion.isPending}>
                    Save conversion
                  </Button>
                </div>
              </form>
            </CollapsibleForm>
          </Card>
        </div>
      )}
    </div>
  );
}

export function DeclarationPanel({
  tenantId,
  canConfirm,
}: {
  tenantId: string;
  canConfirm: boolean;
}) {
  const summary = useCatalogueSummary(tenantId);
  const estimate = usePricingEstimate(tenantId, summary.data?.product_count);
  const declare = useDeclareCatalogue(tenantId);
  const { data: user } = useCurrentUser();
  const [text, setText] = useState(defaultDeclaration);
  const [exceptions, setExceptions] = useState("");
  const [declarationVersion, setDeclarationVersion] = useState("1.0");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    declaration: { id: string; accepted_at: string | null };
    invoice: {
      number: string;
      total: number;
      currency: string;
      product_count: number;
      status: string;
    } | null;
  } | null>(null);

  const data = summary.data;

  if (summary.isLoading) return <PageLoader label="Loading declaration status…" />;
  if (summary.isError) return <Alert kind="error">Catalogue readiness could not be loaded.</Alert>;
  if (!data) return null;

  return (
    <div className="space-y-5">
      <Card title="Readiness">
        <ul className="space-y-2 text-sm">
          <li className="flex items-center gap-2">
            <Badge tone={data.readiness.has_catalogue ? "green" : "red"}>
              {data.readiness.has_catalogue ? "Catalogue created" : "No catalogue version"}
            </Badge>
            <span className="text-gray-600">
              {data.current_version
                ? `Version ${data.current_version.version_number} · ${data.current_version.product_count} products`
                : "Add or import products to create a version."}
            </span>
          </li>
          <li className="flex items-center gap-2">
            <Badge tone={data.readiness.has_products ? "green" : "red"}>
              {data.readiness.has_products
                ? `${data.product_count} active products`
                : "No active products"}
            </Badge>
            <Badge tone={data.readiness.confirmed ? "green" : "amber"}>
              {data.readiness.confirmed ? "Declaration signed" : "Declaration pending"}
            </Badge>
          </li>
        </ul>
        {data.readiness.reasons.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-gray-500">
            {data.readiness.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Catalogue fee estimate">
          {estimate.isLoading && <PageLoader label="Calculating fee…" />}
          {estimate.data && (
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Products counted</span>
                <span className="font-medium">{estimate.data.product_count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Pricing model</span>
                <span className="font-medium capitalize">{estimate.data.pricing_model}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Subtotal</span>
                <span>{formatKes(estimate.data.subtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Tax</span>
                <span>{formatKes(estimate.data.tax)}</span>
              </div>
              <div className="flex justify-between border-t border-gray-100 pt-2 text-base font-semibold">
                <span>Total</span>
                <span>{formatKes(estimate.data.total)}</span>
              </div>
              <p className="text-xs text-gray-500">{estimate.data.explanation}</p>
            </div>
          )}
        </Card>

        <Card title="Declaration">
          {data.confirmed && data.latest_declaration ? (
            <div className="space-y-2 text-sm text-gray-600">
              <Alert kind="success">This catalogue has been declared accurate.</Alert>
              <p>
                Signed by {data.latest_declaration.declared_by ?? "a team member"} on{" "}
                {data.latest_declaration.accepted_at
                  ? formatDateTime(data.latest_declaration.accepted_at)
                  : "—"}{" "}
                for version{" "}
                {data.latest_declaration.version_number ?? data.current_version?.version_number}.
              </p>
              {data.invoice && (
                <p className="text-gray-700">
                  Invoice <span className="font-mono">{data.invoice.number}</span> ·{" "}
                  {formatKes(data.invoice.total)} · {data.invoice.status}
                </p>
              )}
            </div>
          ) : !canConfirm ? (
            <Alert kind="info">
              Only owners or managers with catalogue confirmation access can sign the declaration.
            </Alert>
          ) : (
            <CollapsibleForm label="Sign declaration">
              <form
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!data.id) {
                    setError("Create a catalogue version first.");
                    return;
                  }
                  setError(null);
                  declare.mutate(
                    {
                      catalogueId: data.id,
                      declarationText: text,
                      exceptions,
                      declarationVersion,
                    },
                    {
                      onSuccess: (response) => {
                        setResult({
                          declaration: {
                            id: response.declaration.id,
                            accepted_at: response.declaration.accepted_at,
                          },
                          invoice: response.invoice,
                        });
                      },
                      onError: (err) => setError(describeError(err)),
                    },
                  );
                }}
              >
                {error && <Alert kind="error">{error}</Alert>}
                {result && (
                  <Alert kind="success">
                    Declaration recorded
                    {result.invoice
                      ? ` · invoice ${result.invoice.number} for ${formatKes(result.invoice.total)}`
                      : ""}
                    .
                  </Alert>
                )}
                <div className="space-y-1">
                  <label
                    htmlFor="declaration_text"
                    className="block text-sm font-medium text-gray-700"
                  >
                    Declaration statement
                  </label>
                  <textarea
                    id="declaration_text"
                    name="declaration_text"
                    rows={5}
                    required
                    minLength={20}
                    className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm shadow-sm focus:outline-2 focus:outline-brand-600"
                    value={text}
                    onChange={(event) => setText(event.target.value)}
                  />
                </div>
                <Field
                  label="Exceptions"
                  name="declaration_exceptions"
                  placeholder="Any known gaps or exclusions"
                  value={exceptions}
                  onChange={(event) => setExceptions(event.target.value)}
                />
                <Field
                  label="Declaration version"
                  name="declaration_version"
                  value={declarationVersion}
                  onChange={(event) => setDeclarationVersion(event.target.value)}
                />
                <label className="flex items-start gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  <span>
                    I am authorised to declare this catalogue accurate on behalf of{" "}
                    {user?.current_tenant?.name ?? "this business"}.
                  </span>
                </label>
                <Button
                  type="submit"
                  loading={declare.isPending}
                  disabled={!confirmed || data.product_count === 0}
                >
                  Sign declaration
                </Button>
              </form>
            </CollapsibleForm>
          )}
        </Card>
      </div>

      {data.latest_import && (
        <Card title="Latest import">
          <p className="text-sm text-gray-600">
            {data.latest_import.original_name} ·{" "}
            <Badge tone={statusTone(data.latest_import.status)}>{data.latest_import.status}</Badge>{" "}
            · {data.latest_import.valid_rows} valid, {data.latest_import.error_rows} errors
          </p>
        </Card>
      )}
    </div>
  );
}

function IntelligencePanel({
  tenantId,
  canUpdate,
  canConfirm,
}: {
  tenantId: string;
  canUpdate: boolean;
  canConfirm: boolean;
}) {
  const attributes = useCatalogueAttributes(tenantId);
  const recommendations = useCatalogueRecommendations(tenantId);
  const analyze = useAnalyzeCatalogue(tenantId);
  const createAttribute = useCreateCatalogueAttribute(tenantId);
  const review = useReviewCatalogueRecommendation(tenantId);
  const [attribute, setAttribute] = useState({
    key: "",
    label: "",
    value_type: "string" as "string" | "number" | "boolean" | "integer" | "array",
  });
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function submitAttribute(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    createAttribute.mutate(attribute, {
      onSuccess: () => {
        setAttribute({ key: "", label: "", value_type: "string" });
        setNotice("Catalogue attribute definition created.");
      },
      onError: (caught) => setError(describeError(caught)),
    });
  }

  return (
    <div className="space-y-5">
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <Card
        title="Deterministic catalogue analysis"
        actions={
          <Button
            variant="secondary"
            loading={analyze.isPending}
            disabled={!canUpdate}
            onClick={() => {
              setError(null);
              setNotice(null);
              analyze.mutate(
                {},
                {
                  onSuccess: (result) =>
                    setNotice(
                      `Analyzed ${result.products_analyzed} products and created ${result.recommendations_created} recommendations.`,
                    ),
                  onError: (caught) => setError(describeError(caught)),
                },
              );
            }}
          >
            Analyze active products
          </Button>
        }
      >
        <p className="text-sm text-gray-600">
          Analysis is reproducible and explainable: current fields and deterministic keyword
          heuristics produce classification signals and a recommendation queue. Model-assisted
          suggestions are not enabled.
        </p>
      </Card>

      {canUpdate && (
        <Card title="Product attributes">
          <form onSubmit={submitAttribute} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field
              label="Attribute key"
              name="attribute_key"
              required
              value={attribute.key}
              onChange={(event) =>
                setAttribute((current) => ({ ...current, key: event.target.value }))
              }
              placeholder="e.g. pack_size"
            />
            <Field
              label="Label"
              name="attribute_label"
              required
              value={attribute.label}
              onChange={(event) =>
                setAttribute((current) => ({ ...current, label: event.target.value }))
              }
            />
            <Select
              label="Value type"
              name="attribute_value_type"
              value={attribute.value_type}
              onChange={(event) =>
                setAttribute((current) => ({
                  ...current,
                  value_type: event.target.value as typeof attribute.value_type,
                }))
              }
            >
              <option value="string">Text</option>
              <option value="number">Number</option>
              <option value="integer">Integer</option>
              <option value="boolean">Boolean</option>
              <option value="array">List</option>
            </Select>
            <div className="flex items-end">
              <Button type="submit" loading={createAttribute.isPending}>
                Add attribute
              </Button>
            </div>
          </form>
          {attributes.isLoading && <PageLoader label="Loading attributes…" />}
          {attributes.data && attributes.data.length > 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {attributes.data.map((item) => (
                <Badge key={item.id} tone="gray">
                  {item.label} · {item.value_type}
                </Badge>
              ))}
            </div>
          )}
        </Card>
      )}

      <Card title="Recommendation approval queue">
        {recommendations.isLoading && <PageLoader label="Loading recommendations…" />}
        {recommendations.isError && (
          <Alert kind="error">Recommendations could not be loaded.</Alert>
        )}
        {recommendations.data?.length === 0 && (
          <Alert kind="info">
            No catalogue recommendations are pending or previously reviewed.
          </Alert>
        )}
        {recommendations.data && recommendations.data.length > 0 && (
          <Table headers={["Product", "Recommendation", "Risk", "Status", "Decision"]}>
            {recommendations.data.map((item) => (
              <tr key={item.id} className="border-t border-gray-200">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900">
                    {item.product_name ?? "Unknown product"}
                  </p>
                  <p className="text-xs text-gray-500">{item.type}</p>
                </td>
                <td className="px-4 py-3">
                  <p className="text-sm font-medium text-gray-800">{item.title}</p>
                  <p className="mt-1 max-w-xl text-xs text-gray-500">{item.explanation}</p>
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      item.risk_level === "high" || item.risk_level === "critical"
                        ? "red"
                        : item.risk_level === "medium"
                          ? "amber"
                          : "gray"
                    }
                  >
                    {item.risk_level}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                </td>
                <td className="px-4 py-3">
                  {item.status === "pending" && canConfirm ? (
                    <div className="flex flex-wrap items-end gap-2">
                      <Field
                        label="Decision reason"
                        name={`recommendation_reason_${item.id}`}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                      <Button
                        variant="secondary"
                        loading={review.isPending}
                        onClick={() =>
                          review.mutate(
                            {
                              recommendationId: item.id,
                              decision: "approve",
                              reason: reason || undefined,
                            },
                            {
                              onSuccess: () =>
                                setNotice("Recommendation approved and applied where safe."),
                              onError: (caught) => setError(describeError(caught)),
                            },
                          )
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        loading={review.isPending}
                        disabled={reason.trim().length < 3}
                        onClick={() =>
                          review.mutate(
                            { recommendationId: item.id, decision: "reject", reason },
                            {
                              onSuccess: () => setNotice("Recommendation rejected."),
                              onError: (caught) => setError(describeError(caught)),
                            },
                          )
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  ) : (
                    <span className="text-xs text-gray-500">
                      {item.decision_reason ?? "No decision reason"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

export function CataloguePage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const summary = useCatalogueSummary(tenantId);
  const searchParams = useRouteSearch();
  const urlTab = typeof searchParams.tab === "string" ? searchParams.tab : "";
  const [tab, setTab] = useState<Tab>(() =>
    (["products", "barcodes", "imports", "units", "intelligence"] as const).includes(urlTab as Tab)
      ? (urlTab as Tab)
      : "products",
  );

  useEffect(() => {
    if ((["products", "barcodes", "imports", "units", "intelligence"] as const).includes(urlTab as Tab)) {
      setTab(urlTab as Tab);
    }
  }, [urlTab]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const generateBarcodes = useGenerateCatalogueBarcodes(tenantId as string);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportSearch, setExportSearch] = useState("");
  const [exportStatus, setExportStatus] = useState("");
  const [exportCategory, setExportCategory] = useState("");
  const exportCategories = useProductCategories(tenantId);
  const [productFormSignal, setProductFormSignal] = useState(0);
  const [barcodePrefill, setBarcodePrefill] = useState<{ code: string; nonce: number } | null>(
    null,
  );
  const [barcodeDialog, setBarcodeDialog] = useState<{ open: boolean; code: string }>({
    open: false,
    code: "",
  });
  const urlBarcode = typeof searchParams.add_barcode === "string" ? searchParams.add_barcode : "";

  // Deep link (e.g. "Open catalogue" from a missed POS scan) opens the
  // barcode lookup pre-filled with the unknown code.
  useEffect(() => {
    if (urlBarcode) {
      setBarcodeDialog({ open: true, code: urlBarcode });
    }
  }, [urlBarcode]);

  if (isLoading) return <PageLoader />;
  if (!tenantId)
    return <Alert kind="error">Select a business before managing its catalogue.</Alert>;

  const permissions = user?.permissions ?? [];
  const canView = permissions.includes("catalogue.view");
  const canCreate = permissions.includes("catalogue.create");
  const canUpdate = permissions.includes("catalogue.update");
  const canImport = permissions.includes("catalogue.import");
  const canExport = permissions.includes("catalogue.export");
  const canConfirm = permissions.includes("catalogue.confirm");
  if (!canView) return <Alert kind="error">You do not have access to this catalogue.</Alert>;

  const data = summary.data;
  function goToTab(next: Tab, anchorId?: string) {
    setTab(next);
    if (anchorId) {
      window.setTimeout(() => {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }
  function addProduct() {
    setTab("products");
    setProductFormSignal((current) => current + 1);
  }
  function addProductWithBarcode(code: string) {
    setBarcodePrefill({ code, nonce: Date.now() });
    addProduct();
  }
  async function exportCatalogue() {
    setExporting(true);
    setExportError(null);
    try {
      const params = new URLSearchParams();
      if (exportSearch.trim()) params.set("search", exportSearch.trim());
      if (exportStatus) params.set("status", exportStatus);
      if (exportCategory) params.set("category", exportCategory);
      const query = params.size > 0 ? `?${params.toString()}` : "";
      const blob = await api.download(`/tenants/${tenantId}/catalogue/export${query}`);
      downloadBlob(blob, "catalogue-export.xlsx");
      setExportOpen(false);
    } catch (err) {
      setExportError(describeError(err));
    } finally {
      setExporting(false);
    }
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "products", label: "Products" },
    { key: "barcodes", label: "Barcodes" },
    { key: "imports", label: "Imports" },
    { key: "units", label: "Units" },
    { key: "intelligence", label: "Intelligence" },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Catalogue"
        description="Import and validate the products available for stock-taking. Each request gets its own scope declaration."
        actions={
          data ? (
            <Badge tone={data.readiness.ready ? "green" : "amber"}>
              {data.readiness.ready ? "Catalogue ready" : "Setup in progress"}
            </Badge>
          ) : undefined
        }
      />

      <div
        className="flex flex-wrap items-center gap-2"
        role="toolbar"
        aria-label="Catalogue actions"
      >
        {canCreate && (
          <Button onClick={addProduct}>
            <PackagePlus className="h-4 w-4" aria-hidden="true" />
            New product
          </Button>
        )}
        {canCreate && (
          <Button
            variant="secondary"
            onClick={() => setBarcodeDialog({ open: true, code: "" })}
          >
            <Barcode className="h-4 w-4" aria-hidden="true" />
            Add by barcode
          </Button>
        )}
        {canImport && (
          <Button variant="secondary" onClick={() => setTab("imports")}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            Import catalogue
          </Button>
        )}
        {canUpdate && (
          <Button variant="secondary" onClick={() => goToTab("products", "catalogue-categories")}>
            <Tags className="h-4 w-4" aria-hidden="true" />
            Manage categories
          </Button>
        )}
        {canUpdate && (
          <Button variant="secondary" onClick={() => setTab("units")}>
            <Ruler className="h-4 w-4" aria-hidden="true" />
            Manage units
          </Button>
        )}
        {canExport && (
          <Button variant="secondary" onClick={() => setExportOpen(true)}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Export catalogue
          </Button>
        )}
        <span className="mx-1 hidden h-6 w-px bg-gray-200 sm:inline-block" aria-hidden="true" />
        {tabs.map((item) => (
          <Button
            key={item.key}
            variant={tab === item.key ? "primary" : "secondary"}
            onClick={() => setTab(item.key)}
            aria-pressed={tab === item.key}
          >
            {item.label}
          </Button>
        ))}
      </div>

      <CatalogueSetupCard
        tenantId={tenantId}
        canRequest={canImport}
        canAccept={canUpdate}
        canPay={permissions.includes("finance.payment.record")}
      />

      {summary.isError && <Alert kind="error">The catalogue summary could not be loaded.</Alert>}
      {exportError && !exportOpen && <Alert kind="error">{exportError}</Alert>}

      <Dialog open={exportOpen} onOpenChange={setExportOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export catalogue</DialogTitle>
            <DialogDescription>
              Download an Excel file of your products. Leave filters empty to export everything.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field
              label="Search"
              name="export_search"
              value={exportSearch}
              onChange={(event) => setExportSearch(event.target.value)}
              placeholder="Name, brand, SKU or barcode"
            />
            <Select
              label="Status"
              name="export_status"
              value={exportStatus}
              onChange={(event) => setExportStatus(event.target.value)}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="discontinued">Discontinued</option>
            </Select>
            <Select
              label="Category"
              name="export_category"
              value={exportCategory}
              onChange={(event) => setExportCategory(event.target.value)}
            >
              <option value="">All categories</option>
              {(exportCategories.data ?? []).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
            {exportError && <Alert kind="error">{exportError}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setExportOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void exportCatalogue()} loading={exporting}>
                Download Excel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Active products"
            value={data.product_count}
            hint={`${data.categories_count} categories · limit 30,000`}
            to="/business/catalogue?tab=products"
          />
          <StatCard
            label="Barcodes"
            value={data.barcodes_count}
            hint="Across all sellable varieties"
            to="/business/catalogue?tab=products"
          />
          <Button
            variant="secondary"
            onClick={() => generateBarcodes.mutate()}
            loading={generateBarcodes.isPending}
          >
            Generate barcodes
          </Button>
          <StatCard
            label="Current version"
            value={data.current_version ? `v${data.current_version.version_number}` : "—"}
            hint={
              data.current_version
                ? `${data.current_version.product_count} products`
                : "Created on first product"
            }
            to="/business/catalogue?tab=imports"
          />
          <StatCard
            label="Catalogue readiness"
            value={data.readiness.ready ? "Ready" : "In progress"}
            hint={
              data.readiness.ready
                ? "Ready to scope a stock-taking request"
                : "Add active products to continue"
            }
            to="/business/catalogue?tab=intelligence"
          />
        </div>
      )}

      <div
        className="flex flex-wrap gap-2 border-b border-gray-200 pb-2"
        role="tablist"
        aria-label="Catalogue sections"
      >
        {tabs.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${
              tab === item.key ? "bg-brand-700 text-white" : "text-gray-600 hover:bg-gray-100"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "products" && (
        <ProductsPanel
          tenantId={tenantId}
          canCreate={canCreate}
          canUpdate={canUpdate}
          formSignal={productFormSignal}
          barcodePrefill={barcodePrefill}
        />
      )}
      {barcodeDialog.open && (
        <BarcodeLookupDialog
          key={barcodeDialog.code || "empty"}
          tenantId={tenantId}
          initialCode={barcodeDialog.code || undefined}
          onClose={() => setBarcodeDialog({ open: false, code: "" })}
          onAddProduct={addProductWithBarcode}
        />
      )}
      {tab === "barcodes" && <BarcodesPanel tenantId={tenantId} canUpdate={canUpdate} />}
      {tab === "imports" && <ImportsPanel tenantId={tenantId} canImport={canImport} />}
      {tab === "units" && <UnitsPanel tenantId={tenantId} canUpdate={canUpdate} />}
      {tab === "intelligence" && (
        <IntelligencePanel tenantId={tenantId} canUpdate={canUpdate} canConfirm={canConfirm} />
      )}
    </div>
  );
}
