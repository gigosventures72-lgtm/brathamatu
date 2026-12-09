import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, PackageCheck, Search, ShoppingBag, Wallet } from "lucide-react";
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
import { usePosPurchases, useReceivePosPurchase } from "../../lib/pos/hooks";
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

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const purchases = usePosPurchases(canManage ? tenantId : undefined);
  const receivePurchase = useReceivePosPurchase(canManage ? tenantId : undefined);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const rows = useMemo(() => purchases.data ?? [], [purchases.data]);

  const stats = useMemo(() => {
    const currency = rows[0]?.currency ?? "KES";
    return {
      total: rows.length,
      received: rows.filter((purchase) => purchase.status === "received").length,
      spend: rows
        .filter((purchase) => purchase.status !== "cancelled")
        .reduce((sum, purchase) => sum + purchase.total_amount, 0),
      currency,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const query = debouncedSearch.toLowerCase();
    return [...rows]
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
      .filter((purchase) => {
        if (statusFilter && purchase.status !== statusFilter) return false;
        if (!query) return true;
        return [purchase.reference, purchase.supplier, purchase.user]
          .filter(Boolean)
          .some((field) => field!.toLowerCase().includes(query));
      });
  }, [rows, debouncedSearch, statusFilter]);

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
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-gold/40 hover:bg-ws-raised"
          >
            <ArrowLeft className="h-4 w-4" /> Back office
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total purchases"
          value={stats.total}
          icon={<ShoppingBag />}
          loading={purchases.isLoading}
        />
        <StatCard
          label="Received"
          value={stats.received}
          icon={<PackageCheck />}
          loading={purchases.isLoading}
        />
        <StatCard
          label="Purchase value"
          value={formatMoney(stats.spend, stats.currency)}
          icon={<Wallet />}
          loading={purchases.isLoading}
          hint="Excludes cancelled purchases"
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
                  onChange={(event) => setStatusFilter(event.target.value)}
                  aria-label="Filter by status"
                  className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text focus:border-ws-gold/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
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
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search purchases…"
                    aria-label="Search purchases"
                    className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-gold/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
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
            ) : filtered.length === 0 ? (
              <EmptyState
                title={debouncedSearch || statusFilter ? "No matching purchases" : "No purchases yet"}
                description={
                  debouncedSearch || statusFilter
                    ? "Try a different search term or status filter."
                    : "Record a purchase to add stock and track supplier spend."
                }
              />
            ) : (
              <Table
                headers={[
                  "Reference",
                  "Supplier",
                  "Status",
                  "Total",
                  "Recorded by",
                  "Created",
                  "",
                ]}
              >
                {filtered.map((purchase) => (
                  <tr key={purchase.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 font-medium text-ws-text">{purchase.reference}</td>
                    <td className="px-4 py-3 text-ws-muted">{purchase.supplier ?? "—"}</td>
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
                    <td className="px-4 py-3 text-right">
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
                ))}
              </Table>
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
    </div>
  );
}
