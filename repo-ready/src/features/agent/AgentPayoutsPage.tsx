import { useState } from "react";
import { Alert, Badge, Button, PageHeader, PageLoader, StatCard, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { useAgentDashboard, useAgentPayouts, useRequestAgentPayout } from "../../lib/agent/hooks";

const PAYOUT_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  requested: "amber",
  approved: "blue",
  paid: "green",
  rejected: "red",
};

export function AgentPayoutsPage() {
  const [page, setPage] = useState(1);
  const dashboard = useAgentDashboard();
  const query = useAgentPayouts(page);
  const request = useRequestAgentPayout();

  const stats = dashboard.data?.stats;
  const available = stats?.available_balance ?? 0;
  const hasOpenPayout = (dashboard.data?.recent_payouts ?? []).some(
    (payout) => payout.status === "requested" || payout.status === "approved",
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Payouts"
        description="Request payout of your approved earnings and track payment status."
      />

      {stats && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Available balance" value={formatMoney(available)} />
          <StatCard label="Approved earnings" value={formatMoney(stats.earnings_approved)} />
          <StatCard label="Paid out" value={formatMoney(stats.earnings_paid)} />
          <StatCard label="Payouts requested" value={stats.payouts_requested} />
        </div>
      )}

      {request.isSuccess && (
        <Alert kind="success">
          Payout request submitted. Our team will review and process it shortly.
        </Alert>
      )}
      {request.isError && (
        <Alert kind="error">
          {request.error instanceof Error
            ? request.error.message
            : "Could not submit your payout request."}
        </Alert>
      )}
      {available > 0 && !hasOpenPayout && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ws-line bg-ws-card p-4">
          <p className="text-sm text-ws-text">
            You have <span className="font-semibold">{formatMoney(available)}</span> available to
            withdraw.
          </p>
          <Button onClick={() => request.mutate()} loading={request.isPending}>
            Request payout
          </Button>
        </div>
      )}
      {hasOpenPayout && available > 0 && (
        <Alert kind="info">
          You already have a payout in progress. You can request another once it is completed.
        </Alert>
      )}

      {query.isError && <Alert kind="error">Could not load your payouts.</Alert>}
      {query.isLoading && <PageLoader label="Loading payouts…" />}

      {query.data && (
        <>
          <Table headers={["Amount", "Status", "Method", "Account", "Requested", "Processed", "Notes"]}>
            {query.data.payouts.map((payout) => (
              <tr key={payout.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">{formatMoney(payout.amount)}</td>
                <td className="px-4 py-3">
                  <Badge tone={PAYOUT_TONES[payout.status] ?? "gray"}>
                    {formatStatusLabel(payout.status)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">{payout.method ?? "—"}</td>
                <td className="px-4 py-3 text-ws-muted">{payout.account_details ?? "—"}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {payout.created_at ? formatDate(payout.created_at) : "—"}
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {payout.processed_at ? formatDate(payout.processed_at) : "—"}
                </td>
                <td className="px-4 py-3 text-ws-muted">{payout.admin_notes ?? "—"}</td>
              </tr>
            ))}
          </Table>

          {query.data.payouts.length === 0 && (
            <Alert kind="info">No payout requests yet.</Alert>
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
