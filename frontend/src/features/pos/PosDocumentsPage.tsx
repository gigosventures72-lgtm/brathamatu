import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  fetchPosSale,
  type PosPurchase,
  type PosReturn,
  type PosSale,
  type PosTransfer,
} from "../../lib/api/pos";
import { useCurrentUser } from "../../lib/auth/hooks";
import { useQuery } from "@tanstack/react-query";
import { fetchTenantBranding } from "../../lib/api/tenant-settings";
import {
  buildDocumentHtml,
  printDocumentHtml,
  type BrandedDocument,
} from "../../lib/documents/document";
import { formatDateTime, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { usePosPurchases, usePosReturns, usePosSales, usePosTransfers } from "../../lib/pos/hooks";

type DocKind = "invoice" | "purchase-order" | "goods-received" | "return-note" | "stock-transfer";

interface DocTab {
  id: DocKind;
  label: string;
  hint: string;
  allowed: boolean;
}

function statusTone(status: string): "gray" | "green" | "red" | "amber" | "blue" {
  if (status === "completed" || status === "received" || status === "received_in_full")
    return "green";
  if (status === "partially_returned") return "amber";
  if (status === "returned" || status === "cancelled" || status === "voided") return "red";
  if (status === "ordered" || status === "shipped" || status === "pending") return "blue";
  return "gray";
}

function paymentLabel(method: string | null | undefined): string {
  if (!method) return "—";
  return method === "mpesa" ? "M-Pesa" : method.charAt(0).toUpperCase() + method.slice(1);
}

export function PosDocumentsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const has = (perm: string) => permissions.includes(perm);
  const hasAny = (...perms: string[]) => perms.some(has);

  const tabs = useMemo<DocTab[]>(
    () => [
      {
        id: "invoice",
        label: "Sales invoice",
        hint: "Branded invoice for any completed sale — items, totals, payments.",
        allowed: has("pos.sales.create"),
      },
      {
        id: "purchase-order",
        label: "Purchase order",
        hint: "Order document for a supplier — lines, costs and order totals.",
        allowed: has("pos.manage"),
      },
      {
        id: "goods-received",
        label: "Goods received note",
        hint: "Receiving document for purchases already marked received.",
        allowed: has("pos.manage"),
      },
      {
        id: "return-note",
        label: "Return note",
        hint: "Document for a recorded sale return — items and refund method.",
        allowed: hasAny("pos.sales.create", "pos.refund.create", "pos.manage"),
      },
      {
        id: "stock-transfer",
        label: "Stock transfer",
        hint: "Transfer document between branches — items and quantities.",
        allowed: hasAny("pos.manage", "inventory.movement.create"),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [permissions.join(",")],
  );

  const availableTabs = tabs.filter((tab) => tab.allowed);
  const [activeTab, setActiveTab] = useState<DocKind>("invoice");
  const currentTab = availableTabs.find((tab) => tab.id === activeTab) ?? availableTabs[0];
  const [search, setSearch] = useState("");
  const [generating, setGenerating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const brandingQuery = useQuery({
    queryKey: ["tenants", tenantId, "settings", "branding"],
    queryFn: () => fetchTenantBranding(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
  });

  const salesQuery = usePosSales(tenantId, {});
  const purchasesQuery = usePosPurchases(tenantId);
  const returnsQuery = usePosReturns(tenantId);
  const transfersQuery = usePosTransfers(tenantId);

  const branding = brandingQuery.data;
  const tenantName = user?.current_tenant?.name ?? "BrathaMatu";

  function openDocument(doc: BrandedDocument) {
    const html = buildDocumentHtml(doc, branding, tenantName);
    const win = printDocumentHtml(`${doc.kind} ${doc.reference}`, html);
    if (!win) {
      setError("Pop-ups are blocked. Allow pop-ups to print documents.");
    }
  }

  async function generateInvoice(sale: PosSale) {
    setGenerating(`sale-${sale.id}`);
    setError(null);
    try {
      const detail = await fetchPosSale(tenantId as string, sale.id);
      const doc: BrandedDocument = {
        kind: "TAX INVOICE",
        reference: detail.reference,
        subtitle: detail.receipt?.receipt_number ?? detail.receipt_number ?? null,
        date: detail.created_at ? formatDateTime(detail.created_at) : null,
        status: formatStatusLabel(detail.status),
        partyLabel: "Customer",
        partyName: detail.customer ?? "Walk-in customer",
        metaRows: [
          { label: "Terminal", value: detail.terminal_name ?? "—" },
          { label: "Cashier", value: detail.user ?? "—" },
          { label: "Activity", value: detail.activity_name ?? "—" },
          { label: "Payment", value: paymentLabel(detail.payment_method) },
        ],
        lines: detail.items.map((item) => ({
          name: item.product_name,
          detail:
            [item.sku, ...(item.options ?? []).map((o) => o.label)].filter(Boolean).join(" · ") ||
            null,
          quantity: item.quantity,
          unitPrice: item.unit_price,
          total: item.line_total + item.tax_amount - item.discount_amount,
        })),
        totals: [
          { label: "Subtotal", value: formatMoney(detail.subtotal, detail.currency) },
          { label: "Tax", value: formatMoney(detail.tax_amount, detail.currency) },
          { label: "Discount", value: `-${formatMoney(detail.discount_amount, detail.currency)}` },
          {
            label: "Total",
            value: formatMoney(detail.total_amount, detail.currency),
            strong: true,
          },
        ],
        payments: detail.payments.map((payment) => ({
          label: `${paymentLabel(payment.method)}${payment.reference ? ` · ${payment.reference}` : ""}`,
          value: formatMoney(payment.amount, detail.currency),
        })),
        notes: detail.notes ?? null,
        currency: detail.currency,
      };
      openDocument(doc);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the sale for invoicing.");
    } finally {
      setGenerating(null);
    }
  }

  function purchaseDoc(
    purchase: PosPurchase,
    kind: "PURCHASE ORDER" | "GOODS RECEIVED NOTE",
  ): BrandedDocument {
    return {
      kind,
      reference: purchase.reference,
      date: purchase.created_at ? formatDateTime(purchase.created_at) : null,
      status: formatStatusLabel(purchase.status),
      partyLabel: "Supplier",
      partyName: purchase.supplier ?? "—",
      partyLines: purchase.supplier_phone ? [purchase.supplier_phone] : [],
      metaRows: [
        { label: "Recorded by", value: purchase.user ?? "—" },
        { label: "Branch", value: purchase.branch ?? "—" },
        { label: "Activity", value: purchase.activity ?? "—" },
      ],
      lines: purchase.items.map((item) => ({
        name: item.product_name,
        detail: item.sku ?? null,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unit_cost,
        total: item.line_total,
      })),
      totals: [
        { label: "Subtotal", value: formatMoney(purchase.subtotal, purchase.currency) },
        { label: "Tax", value: formatMoney(purchase.tax_amount, purchase.currency) },
        {
          label: "Total",
          value: formatMoney(purchase.total_amount, purchase.currency),
          strong: true,
        },
      ],
      notes: purchase.notes ?? null,
      currency: purchase.currency,
      wide: true,
    };
  }

  function returnDoc(ret: PosReturn): BrandedDocument {
    return {
      kind: "RETURN NOTE",
      reference: ret.reference,
      subtitle: ret.sale_reference ? `Sale ${ret.sale_reference}` : null,
      date: ret.returned_at ? formatDateTime(ret.returned_at) : null,
      status: formatStatusLabel(ret.status),
      partyLabel: "Refund method",
      partyName: paymentLabel(ret.refund_method),
      metaRows: [{ label: "Processed by", value: ret.user ?? "—" }],
      lines: ret.items.map((item) => ({
        name: item.product_name,
        detail: item.sku ?? null,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unit_price,
        total: item.line_total,
      })),
      totals: [
        { label: "Subtotal", value: formatMoney(ret.subtotal, ret.currency) },
        { label: "Tax", value: formatMoney(ret.tax_amount, ret.currency) },
        { label: "Total", value: formatMoney(ret.total_amount, ret.currency), strong: true },
      ],
      notes: ret.reason ?? null,
      currency: ret.currency,
      wide: true,
    };
  }

  function transferDoc(transfer: PosTransfer): BrandedDocument {
    const totalQty = transfer.items.reduce((sum, item) => sum + item.quantity, 0);
    const transferDate = transfer.shipped_at ?? transfer.received_at ?? transfer.created_at;
    return {
      kind: "STOCK TRANSFER",
      reference: transfer.reference,
      date: transferDate ? formatDateTime(transferDate) : null,
      status: formatStatusLabel(transfer.status),
      partyLabel: "From branch",
      partyName: transfer.from_branch ?? "—",
      partyLines: transfer.to_branch ? [`To branch: ${transfer.to_branch}`] : [],
      metaRows: [{ label: "Handled by", value: transfer.user ?? "—" }],
      lines: transfer.items.map((item) => ({
        name: item.product_name,
        detail: item.sku ?? null,
        quantity: item.quantity,
        unit: item.unit,
        total: 0,
      })),
      totals: [{ label: "Total items", value: String(totalQty) }],
      notes: transfer.notes ?? null,
      currency: "KES",
      wide: true,
    };
  }

  const term = search.trim().toLowerCase();
  const matches = (...fields: (string | null | undefined)[]) =>
    !term || fields.filter(Boolean).some((field) => field!.toLowerCase().includes(term));

  const invoiceRows = useMemo(
    () =>
      (salesQuery.data ?? []).filter(
        (sale) =>
          sale.status !== "voided" &&
          matches(sale.reference, sale.receipt_number, sale.customer, sale.user),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [salesQuery.data, term],
  );

  const purchaseRows = useMemo(
    () => {
      const all = purchasesQuery.data ?? [];
      if (currentTab?.id === "goods-received") {
        return all.filter(
          (p) => p.status === "received" && matches(p.reference, p.supplier, p.user),
        );
      }
      return all.filter((p) => matches(p.reference, p.supplier, p.user));
    }, // eslint-disable-next-line react-hooks/exhaustive-deps
    [purchasesQuery.data, term, currentTab?.id],
  );

  const returnRows = useMemo(
    () =>
      (returnsQuery.data ?? []).filter((ret) =>
        matches(ret.reference, ret.sale_reference, ret.user),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [returnsQuery.data, term],
  );

  const transferRows = useMemo(
    () =>
      (transfersQuery.data ?? []).filter((t) =>
        matches(t.reference, t.from_branch, t.to_branch, t.user),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [transfersQuery.data, term],
  );

  if (isLoading) {
    return <PageLoader label="Loading…" />;
  }

  if (availableTabs.length === 0) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Documents"
          description="Generate branded invoices, purchase orders and other transaction documents."
        />
        <EmptyState
          title="No access"
          description="Document generation requires a POS permission. Ask a manager for access."
        />
      </div>
    );
  }

  const activeQuery =
    currentTab?.id === "invoice"
      ? salesQuery
      : currentTab?.id === "purchase-order" || currentTab?.id === "goods-received"
        ? purchasesQuery
        : currentTab?.id === "return-note"
          ? returnsQuery
          : transfersQuery;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="POS"
        title="Documents"
        description="Pick a transaction and generate a branded, printable document — invoices, purchase orders, receiving notes, returns and transfers. All documents carry your branding and end with Powered by BrathaMatu."
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Document type">
        {availableTabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={currentTab?.id === tab.id}
            onClick={() => {
              setActiveTab(tab.id);
              setSearch("");
            }}
            className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${
              currentTab?.id === tab.id
                ? "border-amber-500 bg-amber-50 text-amber-800"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {currentTab && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-slate-500">{currentTab.hint}</p>
          {has("tenant.update") && (
            <Link
              to="/settings"
              className="text-xs font-semibold text-amber-700 underline-offset-2 hover:underline"
            >
              Configure document branding →
            </Link>
          )}
        </div>
      )}

      {error && <Alert kind="error">{error}</Alert>}

      <Card>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-72">
            <Field
              label="Search"
              name="doc_search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Reference, name, cashier…"
            />
          </div>
        </div>

        {activeQuery.isLoading ? (
          <PageLoader label="Loading records…" />
        ) : activeQuery.isError ? (
          <Alert kind="error">Records could not be loaded.</Alert>
        ) : (
          <DocRows
            kind={currentTab?.id ?? "invoice"}
            sales={invoiceRows}
            purchases={purchaseRows}
            returns={returnRows}
            transfers={transferRows}
            generating={generating}
            onInvoice={generateInvoice}
            onPurchase={(purchase) =>
              openDocument(
                purchaseDoc(
                  purchase,
                  currentTab?.id === "goods-received" ? "GOODS RECEIVED NOTE" : "PURCHASE ORDER",
                ),
              )
            }
            onReturn={(ret) => openDocument(returnDoc(ret))}
            onTransfer={(transfer) => openDocument(transferDoc(transfer))}
          />
        )}
      </Card>
    </div>
  );
}

function DocRows({
  kind,
  sales,
  purchases,
  returns,
  transfers,
  generating,
  onInvoice,
  onPurchase,
  onReturn,
  onTransfer,
}: {
  kind: DocKind;
  sales: PosSale[];
  purchases: PosPurchase[];
  returns: PosReturn[];
  transfers: PosTransfer[];
  generating: string | null;
  onInvoice: (sale: PosSale) => void;
  onPurchase: (purchase: PosPurchase) => void;
  onReturn: (ret: PosReturn) => void;
  onTransfer: (transfer: PosTransfer) => void;
}) {
  if (kind === "invoice") {
    if (sales.length === 0)
      return <EmptyState title="No sales found" description="Completed sales will appear here." />;
    return (
      <ul className="divide-y divide-slate-100">
        {sales.map((sale) => (
          <li key={sale.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">
                {sale.reference}
                {sale.receipt_number ? (
                  <span className="ml-2 text-xs font-medium text-slate-400">
                    · {sale.receipt_number}
                  </span>
                ) : null}
              </p>
              <p className="truncate text-xs text-slate-500">
                {sale.customer ?? "Walk-in customer"} · {sale.user ?? "—"} ·{" "}
                {sale.created_at ? formatDateTime(sale.created_at) : "—"}
              </p>
            </div>
            <Badge tone={statusTone(sale.status)}>{formatStatusLabel(sale.status)}</Badge>
            <span className="w-28 text-right text-sm font-bold text-slate-900">
              {formatMoney(sale.total_amount, sale.currency)}
            </span>
            <Button
              variant="secondary"
              className="h-9 px-3 text-xs"
              loading={generating === `sale-${sale.id}`}
              onClick={() => onInvoice(sale)}
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Invoice
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  if (kind === "purchase-order" || kind === "goods-received") {
    if (purchases.length === 0)
      return (
        <EmptyState
          title="No purchases found"
          description={
            kind === "goods-received"
              ? "Received purchases will appear here."
              : "Purchase orders will appear here."
          }
        />
      );
    return (
      <ul className="divide-y divide-slate-100">
        {purchases.map((purchase) => (
          <li key={purchase.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">{purchase.reference}</p>
              <p className="truncate text-xs text-slate-500">
                {purchase.supplier ?? "—"} · {purchase.user ?? "—"} ·{" "}
                {purchase.created_at ? formatDateTime(purchase.created_at) : "—"} ·{" "}
                {purchase.items.length} item{purchase.items.length === 1 ? "" : "s"}
              </p>
            </div>
            <Badge tone={statusTone(purchase.status)}>{formatStatusLabel(purchase.status)}</Badge>
            <span className="w-28 text-right text-sm font-bold text-slate-900">
              {formatMoney(purchase.total_amount, purchase.currency)}
            </span>
            <Button
              variant="secondary"
              className="h-9 px-3 text-xs"
              onClick={() => onPurchase(purchase)}
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              {kind === "goods-received" ? "GRN" : "PO"}
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  if (kind === "return-note") {
    if (returns.length === 0)
      return (
        <EmptyState title="No returns found" description="Recorded returns will appear here." />
      );
    return (
      <ul className="divide-y divide-slate-100">
        {returns.map((ret) => (
          <li key={ret.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold text-slate-900">
                {ret.reference}
                {ret.sale_reference ? (
                  <span className="ml-2 text-xs font-medium text-slate-400">
                    · sale {ret.sale_reference}
                  </span>
                ) : null}
              </p>
              <p className="truncate text-xs text-slate-500">
                {paymentLabel(ret.refund_method)} · {ret.user ?? "—"} ·{" "}
                {ret.returned_at ? formatDateTime(ret.returned_at) : "—"} · {ret.items.length} item
                {ret.items.length === 1 ? "" : "s"}
              </p>
            </div>
            <Badge tone={statusTone(ret.status)}>{formatStatusLabel(ret.status)}</Badge>
            <span className="w-28 text-right text-sm font-bold text-slate-900">
              {formatMoney(ret.total_amount, ret.currency)}
            </span>
            <Button variant="secondary" className="h-9 px-3 text-xs" onClick={() => onReturn(ret)}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Note
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  if (transfers.length === 0)
    return (
      <EmptyState title="No transfers found" description="Stock transfers will appear here." />
    );
  return (
    <ul className="divide-y divide-slate-100">
      {transfers.map((transfer) => (
        <li key={transfer.id} className="flex flex-wrap items-center gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-slate-900">{transfer.reference}</p>
            <p className="truncate text-xs text-slate-500">
              {transfer.from_branch ?? "—"} → {transfer.to_branch ?? "—"} · {transfer.user ?? "—"} ·{" "}
              {transfer.created_at ? formatDateTime(transfer.created_at) : "—"}
            </p>
          </div>
          <Badge tone={statusTone(transfer.status)}>{formatStatusLabel(transfer.status)}</Badge>
          <span className="w-28 text-right text-sm font-bold text-slate-900">
            {transfer.items.length} lines
          </span>
          <Button
            variant="secondary"
            className="h-9 px-3 text-xs"
            onClick={() => onTransfer(transfer)}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Doc
          </Button>
        </li>
      ))}
    </ul>
  );
}
