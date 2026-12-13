import { useState } from "react";
import { Alert, Badge, Button, PageHeader, PageLoader, StatCard, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import {
  usePlatformAgentPayouts,
  useUpdatePlatformAgentPayout,
} from "../../lib/platformAdmin/hooks";
import type { PlatformAgentPayout } from "../../lib/api/platformAdmin";

const STATUS_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  requested: "amber",
  approved: "blue",
  paid: "green",
  rejected: "red",
};

export function PlatformAgentPayoutsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = usePlatformAgentPayouts({ search, status, page });
  const stats = query.data?.stats;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Agent payouts"
        description="Review and process commission payout requests from referral agents."
      />

      {stats && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Requested" value={stats.requested} />
          <StatCard label="Approved" value={stats.approved} />
          <StatCard label="Paid" value={stats.paid} />
          <StatCard label="Rejected" value={stats.rejected} />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ws-line bg-ws-card p-4">
        <div>
          <label htmlFor="payout-search" className="block text-xs font-medium text-ws-muted">
            Search
          </label>
          <input
            id="payout-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Agent name or email"
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          />
        </div>
        <div>
          <label htmlFor="payout-status" className="block text-xs font-medium text-ws-muted">
            Status
          </label>
          <select
            id="payout-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All statuses</option>
            <option value="requested">Requested</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {query.isError && <Alert kind="error">Could not load agent payouts.</Alert>}
      {query.isLoading && <PageLoader label="Loading payouts…" />}

      {query.data && (
        <>
          <Table headers={["Agent", "Amount", "Status", "Method", "Account", "Requested", "Actions"]}>
            {query.data.payouts.map((payout) => (
              <PayoutRow key={payout.uuid} payout={payout} />
            ))}
          </Table>

          {query.data.payouts.length === 0 && (
            <Alert kind="info">No payouts match the current filters.</Alert>
          )}

          <div className="flex items-center justify-between text-sm text-ws-muted">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} payouts
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={query.data.pagination.current_page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={query.data.pagination.current_page >= query.data.pagination.last_page}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function PayoutRow({ payout }: { payout: PlatformAgentPayout }) {
  const update = useUpdatePlatformAgentPayout();
  const [notes, setNotes] = useState("");

  async function act(status: "approved" | "rejected" | "paid") {
    await update.mutateAsync({
      uuid: payout.uuid,
      body: { status, admin_notes: notes || undefined },
    });
  }

  return (
    <tr className="hover:bg-ws-raised/50">
      <td className="px-4 py-3">
        <p className="font-medium text-ws-text">{payout.agent?.name ?? "—"}</p>
        <p className="text-xs text-ws-muted">
          {payout.agent?.email ?? ""} · {payout.agent?.referral_code ?? ""}
        </p>
      </td>
      <td className="px-4 py-3 font-medium text-ws-text">{formatMoney(payout.amount)}</td>
      <td className="px-4 py-3">
        <Badge tone={STATUS_TONES[payout.status] ?? "gray"}>
          {formatStatusLabel(payout.status)}
        </Badge>
      </td>
      <td className="px-4 py-3 text-ws-muted">{payout.method ?? "—"}</td>
      <td className="px-4 py-3 text-ws-muted">{payout.account_details ?? "—"}</td>
      <td className="px-4 py-3 text-ws-muted">
        {payout.created_at ? formatDate(payout.created_at) : "—"}
        {payout.admin_notes && <p className="text-xs">{payout.admin_notes}</p>}
      </td>
      <td className="px-4 py-3">
        {payout.status === "requested" && (
          <div className="flex flex-col gap-1">
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Notes (optional)"
              className="w-36 rounded-lg border border-ws-line-strong bg-ws-sunken px-2 py-1 text-xs text-ws-text"
            />
            <div className="flex gap-1">
              <Button
                variant="secondary"
                disabled={update.isPending}
                onClick={() => act("approved")}
              >
                Approve
              </Button>
              <Button
                variant="ghost"
                disabled={update.isPending}
                onClick={() => act("rejected")}
              >
                Reject
              </Button>
            </div>
          </div>
        )}
        {payout.status === "approved" && (
          <Button variant="secondary" disabled={update.isPending} onClick={() => act("paid")}>
            Mark paid
          </Button>
        )}
        {(payout.status === "paid" || payout.status === "rejected") && (
          <span className="text-xs text-ws-muted">
            {payout.processed_at ? formatDate(payout.processed_at) : "—"}
          </span>
        )}
      </td>
    </tr>
  );
}
