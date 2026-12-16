import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { ArrowLeft, ArrowLeftRight, PackageCheck, Search, Truck } from "lucide-react";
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
import { formatDateTime } from "../../lib/formatting";
import { usePosTransfers, useReceivePosTransfer } from "../../lib/pos/hooks";
import { NewTransferForm } from "./posQuickActions";

const STATUS_TONES: Record<string, "green" | "amber" | "gray" | "red"> = {
  received: "green",
  in_transit: "amber",
  cancelled: "red",
};

export function PosTransfersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canView =
    permissions.includes("pos.manage") || permissions.includes("inventory.movement.create");

  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(urlStatus);
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);

  const transfers = usePosTransfers(canView ? tenantId : undefined, {
    status: statusFilter || undefined,
    search: debouncedSearch || undefined,
    page,
    per_page: 50,
  });
  const receiveTransfer = useReceivePosTransfer(tenantId);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setStatusFilter(urlStatus);
    setPage(1);
  }, [urlStatus]);

  const transfersPage = transfers.data;
  const rows = useMemo(() => transfersPage?.transfers ?? [], [transfersPage]);
  const pagination = transfersPage?.pagination ?? {
    current_page: 1,
    per_page: 50,
    total: 0,
    last_page: 1,
  };

  const stats = useMemo(
    () => ({
      total: transfersPage?.stats.total ?? pagination.total,
      inTransit: transfersPage?.stats.in_transit ?? 0,
      received: transfersPage?.stats.received ?? 0,
    }),
    [transfersPage, pagination.total],
  );

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Stock transfers"
          description="Move stock between branches and receive incoming transfers."
        />
        <EmptyState
          title="No access"
          description="Managing stock transfers requires POS management or inventory movement permission."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Products & inventory"
        title="Stock transfers"
        description="Move stock between branches and warehouses, and receive incoming transfers."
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
          label="Total transfers"
          value={stats.total}
          icon={<ArrowLeftRight />}
          loading={transfers.isLoading}
          to="/pos/transfers"
        />
        <StatCard
          label="In transit"
          value={stats.inTransit}
          icon={<Truck />}
          loading={transfers.isLoading}
          hint="Awaiting receipt at destination"
          to="/pos/transfers?status=in_transit"
        />
        <StatCard
          label="Received"
          value={stats.received}
          icon={<PackageCheck />}
          loading={transfers.isLoading}
          to="/pos/transfers?status=received"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card
            title="Transfer history"
            description="Search by reference, branch or staff member."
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
                  <option value="in_transit">In transit</option>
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
                    placeholder="Search transfers…"
                    aria-label="Search transfers"
                    className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                  />
                </div>
              </div>
            }
          >
            {transfers.isLoading ? (
              <PageLoader label="Loading transfers…" />
            ) : transfers.isError ? (
              <Alert kind="error">
                {transfers.error instanceof ApiError
                  ? transfers.error.message
                  : "Could not load transfers."}
              </Alert>
            ) : rows.length === 0 ? (
              <EmptyState
                title={debouncedSearch ? "No matching transfers" : "No transfers yet"}
                description={
                  debouncedSearch
                    ? "Try a different reference, branch or staff member."
                    : "Create a transfer to move stock between branches or warehouses."
                }
              />
            ) : (
              <Table headers={["Reference", "Route", "Status", "Items", "Created", "Actions"]}>
                {rows.map((transfer) => (
                  <tr key={transfer.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 font-medium text-ws-text">{transfer.reference}</td>
                    <td className="px-4 py-3 text-ws-muted">
                      {transfer.from_branch ?? "—"} → {transfer.to_branch ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONES[transfer.status] ?? "gray"}>
                        {transfer.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-ws-muted">{transfer.items.length}</td>
                    <td className="px-4 py-3 text-ws-muted">
                      {transfer.created_at ? formatDateTime(transfer.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      {transfer.status === "in_transit" && (
                        <Button
                          variant="secondary"
                          onClick={() => receiveTransfer.mutate(transfer.id)}
                          loading={receiveTransfer.isPending}
                        >
                          Receive
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
            {pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  transfers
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
            title="New transfer"
            description="Dispatch stock to another branch or receive it immediately."
            icon={<ArrowLeftRight />}
          >
            {notice && (
              <div className="mb-4">
                <Alert kind="success">{notice}</Alert>
              </div>
            )}
            <NewTransferForm tenantId={tenantId} onSuccess={setNotice} />
          </Card>
        </div>
      </div>
    </div>
  );
}
