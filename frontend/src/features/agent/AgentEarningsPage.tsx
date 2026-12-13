import { useEffect, useState } from "react";
import { useRouteSearch } from "../../lib/router-search";
import { Alert, Badge, Button, PageHeader, PageLoader, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { useAgentEarnings } from "../../lib/agent/hooks";

const STATUS_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  pending: "amber",
  approved: "blue",
  paid: "green",
  void: "gray",
};

export function AgentEarningsPage() {
  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [status, setStatus] = useState(urlStatus);
  const [page, setPage] = useState(1);
  const query = useAgentEarnings(status, page);

  useEffect(() => {
    setStatus(urlStatus);
    setPage(1);
  }, [urlStatus]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Earnings"
        description="Commission earned for each rewarded referral, and its payout status."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ws-line bg-ws-card p-4">
        <div>
          <label htmlFor="earning-status" className="block text-xs font-medium text-ws-muted">
            Status
          </label>
          <select
            id="earning-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="void">Void</option>
          </select>
        </div>
      </div>

      {query.isError && <Alert kind="error">Could not load your earnings.</Alert>}
      {query.isLoading && <PageLoader label="Loading earnings…" />}

      {query.data && (
        <>
          <Table headers={["Referral", "Amount", "Status", "Payout", "Earned"]}>
            {query.data.earnings.map((earning) => (
              <tr key={earning.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">
                  {earning.business_name ?? "—"}
                </td>
                <td className="px-4 py-3 text-ws-text">{formatMoney(earning.amount)}</td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[earning.status] ?? "gray"}>
                    {formatStatusLabel(earning.status)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {earning.payout_status ? formatStatusLabel(earning.payout_status) : "—"}
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {earning.created_at ? formatDate(earning.created_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>

          {query.data.earnings.length === 0 && (
            <Alert kind="info">No earnings match the current filters.</Alert>
          )}

          <div className="flex items-center justify-between text-sm text-ws-muted">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} earnings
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
