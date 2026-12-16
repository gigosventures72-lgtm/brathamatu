import { Fragment, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { ArrowLeft, PackageCheck, Pencil, Search, ShoppingBag, Trash2, Wallet } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  PageLoader,
  StatCard,
  Table,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { useDeletePosPurchase, usePosPurchases, useReceivePosPurchase } from "../../lib/pos/hooks";
import type { PosPurchase } from "../../lib/api/pos";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { RecordPurchaseForm } from "./posQuickActions";

const STATUS_TONES: Record<string, "green" | "amber" | "gray" | "red"> = {
  received: "green",
  ordered: "amber",
  cancelled: "red",
};

export function PosPurchasesPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canManage = user?.permissions.includes("pos.manage") ?? false;

  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(urlStatus);
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<PosPurchase | null>(null);
  const [deletingPurchase, setDeletingPurchase] = useState<PosPurchase | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const purchases = usePosPurchases(canManage ? tenantId : undefined, {
    status: statusFilter || undefined,
    search: debouncedSearch || undefined,
    page,
    per_page: 50,
  });
  const receivePurchase = useReceivePosPurchase(canManage ? tenantId : undefined);
  const deletePurchase = useDeletePosPurchase(canManage ? tenantId : undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setStatusFilter(urlStatus);
    setPage(1);
  }, [urlStatus]);

  const purchasesPage = purchases.data;
  const rows = useMemo(() => purchasesPage?.purchases ?? [], [purchasesPage]);
  const pagination = purchasesPage?.pagination ?? {
    current_page: 1,
    per_page: 50,
    total: 0,
    last_page: 1,
  };
  const serverStats = purchasesPage?.stats;

  const stats = useMemo(() => {
    const currency = rows[0]?.currency ?? "KES";
    return {
      total: serverStats?.total ?? pagination.total,
      received: serverStats?.received ?? 0,
      spend: serverStats?.spend ?? 0,
      currency,
    };
  }, [rows, serverStats, pagination.total]);

  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Purchases"
          description="Stock purchases received from suppliers, with totals and status."
        />
        <EmptyState
          title="No access"
          description="Viewing purchases requires the POS management permission. Ask a manager for access."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Products & inventory"
        title="Purchases"
        description="Stock purchases received from suppliers, with totals and status."
        actions={
          <Link
            to="/pos/back-office"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <ArrowLeft className="h-4 w-4" /> Back office
          </Link>
        }
      />

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total purchases"
          value={stats.total}
          icon={<ShoppingBag />}
          loading={purchases.isLoading}
          to="/pos/purchases"
        />
        <StatCard
          label="Received"
          value={stats.received}
          icon={<PackageCheck />}
          loading={purchases.isLoading}
          to="/pos/purchases?status=received"
        />
        <StatCard
          label="Purchase value"
          value={formatMoney(stats.spend, stats.currency)}
          icon={<Wallet />}
          loading={purchases.isLoading}
          hint="Excludes cancelled purchases"
          to="/pos/purchases"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card
            title="Purchase records"
            description="Search by reference, supplier or staff member."
            actions={
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by status"
                  className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                >
                  <option value="">All statuses</option>
                  <option value="ordered">Ordered</option>
                  <option value="received">Received</option>
                  <option value="cancelled">Cancelled</option>
                </select>
                <div className="relative sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-faint" />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                    placeholder="Search purchases…"
                    aria-label="Search purchases"
                    className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                  />
                </div>
              </div>
            }
          >
            {actionError && (
              <div className="mb-3">
                <Alert kind="error">{actionError}</Alert>
              </div>
            )}
            {purchases.isLoading ? (
              <PageLoader label="Loading purchases…" />
            ) : purchases.isError ? (
              <Alert kind="error">
                {purchases.error instanceof ApiError
                  ? purchases.error.message
                  : "Could not load purchases."}
              </Alert>
            ) : rows.length === 0 ? (
              <EmptyState
                title={
                  debouncedSearch || statusFilter ? "No matching purchases" : "No purchases yet"
                }
                description={
                  debouncedSearch || statusFilter
                    ? "Try a different search term or status filter."
                    : "Record a purchase to add stock and track supplier spend."
                }
              />
            ) : (
              <Table
                headers={["Reference", "Supplier", "Status", "Total", "Recorded by", "Created", ""]}
              >
                {rows.map((purchase) => {
                  const expanded = expandedId === purchase.id;
                  return (
                    <Fragment key={purchase.id}>
                      <tr
                        className="cursor-pointer hover:bg-ws-raised/50"
                        onClick={() => setExpandedId(expanded ? null : purchase.id)}
                        aria-expanded={expanded}
                      >
                        <td className="px-4 py-3 font-medium text-ws-text">
                          {purchase.reference}
                          <span className="ml-2 text-[10px] font-normal uppercase tracking-wide text-ws-faint">
                            {purchase.items.length} item{purchase.items.length === 1 ? "" : "s"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-ws-muted">
                          {purchase.supplier ?? "No supplier"}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={STATUS_TONES[purchase.status] ?? "gray"}>
                            {purchase.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-ws-text">
                          {formatMoney(purchase.total_amount, purchase.currency)}
                        </td>
                        <td className="px-4 py-3 text-ws-muted">{purchase.user ?? "—"}</td>
                        <td className="px-4 py-3 text-ws-muted">
                          {purchase.created_at ? formatDateTime(purchase.created_at) : "—"}
                        </td>
                        <td
                          className="px-4 py-3 text-right"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {purchase.status === "ordered" && (
                            <Button
                              variant="secondary"
                              loading={
                                receivePurchase.isPending &&
                                receivePurchase.variables === purchase.id
                              }
                              onClick={() => {
                                setActionError(null);
                                receivePurchase.mutate(purchase.id, {
                                  onError: (err) =>
                                    setActionError(
                                      err instanceof ApiError
                                        ? err.message
                                        : "Could not receive this purchase.",
                                    ),
                                });
                              }}
                            >
                              Receive
                            </Button>
                          )}
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-ws-sunken/40">
                          <td colSpan={7} className="px-4 py-3">
                            {(purchase.status === "ordered" || purchase.status === "cancelled") && (
                              <div className="mb-3 flex flex-wrap gap-2">
                                <Button
                                  variant="secondary"
                                  onClick={() => setEditingPurchase(purchase)}
                                >
                                  <Pencil className="h-4 w-4" /> Edit order
                                </Button>
                                <Button
                                  variant="ghost"
                                  onClick={() => setDeletingPurchase(purchase)}
                                >
                                  <Trash2 className="h-4 w-4" /> Delete
                                </Button>
                              </div>
                            )}
                            <PurchaseDetail purchase={purchase} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </Table>
            )}
            {pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  purchases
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
          </Card>
        </div>

        <div className="lg:col-span-4">
          <Card
            title="Record purchase"
            description="Receive stock from a supplier into a branch or warehouse."
            icon={<ShoppingBag />}
          >
            {notice && (
              <div className="mb-4">
                <Alert kind="success">{notice}</Alert>
              </div>
            )}
            <RecordPurchaseForm tenantId={tenantId} onSuccess={setNotice} />
          </Card>
        </div>
      </div>

      <Dialog
        open={editingPurchase !== null}
        onOpenChange={(open) => {
          if (!open) setEditingPurchase(null);
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit purchase order {editingPurchase?.reference}</DialogTitle>
            <DialogDescription>
              Update the supplier, items, quantities and costs. Stock is not affected until the
              order is received.
            </DialogDescription>
          </DialogHeader>
          {editingPurchase && (
            <RecordPurchaseForm
              key={editingPurchase.id}
              tenantId={tenantId}
              purchase={editingPurchase}
              onSuccess={(message) => {
                setNotice(message);
                setEditingPurchase(null);
              }}
              onCancel={() => setEditingPurchase(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingPurchase !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingPurchase(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete purchase order {deletingPurchase?.reference}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the order and its {deletingPurchase?.items.length ?? 0} item
              {deletingPurchase?.items.length === 1 ? "" : "s"}. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletePurchase.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (!deletingPurchase) return;
                setActionError(null);
                deletePurchase.mutate(deletingPurchase.id, {
                  onSuccess: () => {
                    setNotice(`Purchase order ${deletingPurchase.reference} deleted.`);
                    setDeletingPurchase(null);
                    setExpandedId(null);
                  },
                  onError: (err) =>
                    setActionError(
                      err instanceof ApiError ? err.message : "Could not delete this purchase.",
                    ),
                });
              }}
            >
              {deletePurchase.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PurchaseDetail({ purchase }: { purchase: PosPurchase }) {
  const meta = [
    purchase.supplier ? `Supplier: ${purchase.supplier}` : "No supplier",
    purchase.supplier_phone ? purchase.supplier_phone : null,
    purchase.branch ? `Branch: ${purchase.branch}` : null,
    purchase.activity ? `Activity: ${purchase.activity}` : null,
    purchase.user ? `Recorded by: ${purchase.user}` : null,
    purchase.source && purchase.source !== "pos" ? `Source: ${purchase.source}` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ws-muted">
        {meta.map((part) => (
          <span key={part}>{part}</span>
        ))}
      </div>
      {purchase.notes && <p className="text-xs italic text-ws-muted">“{purchase.notes}”</p>}
      <div className="overflow-x-auto rounded-lg border border-ws-line">
        <table className="w-full text-left text-xs">
          <thead className="bg-ws-surface text-ws-faint">
            <tr>
              <th className="px-3 py-2 font-semibold">Product</th>
              <th className="px-3 py-2 font-semibold">SKU</th>
              <th className="px-3 py-2 text-right font-semibold">Qty</th>
              <th className="px-3 py-2 font-semibold">Unit</th>
              <th className="px-3 py-2 text-right font-semibold">Unit cost</th>
              <th className="px-3 py-2 text-right font-semibold">Line total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ws-line/60">
            {purchase.items.map((item, index) => (
              <tr key={`${item.variant_id ?? "imported"}-${index}`}>
                <td className="px-3 py-2 text-ws-text">{item.product_name}</td>
                <td className="px-3 py-2 text-ws-muted">{item.sku ?? "—"}</td>
                <td className="px-3 py-2 text-right text-ws-text">
                  {item.quantity.toLocaleString("en-KE")}
                </td>
                <td className="px-3 py-2 text-ws-muted">{item.unit}</td>
                <td className="px-3 py-2 text-right text-ws-text">
                  {formatMoney(item.unit_cost, purchase.currency)}
                </td>
                <td className="px-3 py-2 text-right font-semibold text-ws-text">
                  {formatMoney(item.line_total, purchase.currency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-ws-line text-ws-text">
              <td className="px-3 py-2" colSpan={5}>
                Subtotal
              </td>
              <td className="px-3 py-2 text-right font-semibold">
                {formatMoney(purchase.subtotal, purchase.currency)}
              </td>
            </tr>
            {purchase.tax_amount > 0 && (
              <tr className="text-ws-muted">
                <td className="px-3 py-2" colSpan={5}>
                  Tax / charges
                </td>
                <td className="px-3 py-2 text-right">
                  {formatMoney(purchase.tax_amount, purchase.currency)}
                </td>
              </tr>
            )}
            <tr className="font-bold text-ws-text">
              <td className="px-3 py-2" colSpan={5}>
                Total
              </td>
              <td className="px-3 py-2 text-right">
                {formatMoney(purchase.total_amount, purchase.currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
