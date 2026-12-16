import { useState } from "react";
import { Alert, Badge, Button, PageHeader, PageLoader, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { useAgentReferrals } from "../../lib/agent/hooks";

const STATUS_TONES: Record<string, "gray" | "green" | "amber" | "red"> = {
  pending: "amber",
  rewarded: "green",
  voided: "gray",
};

export function AgentReferralsPage() {
  const [page, setPage] = useState(1);
  const query = useAgentReferrals(page);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="My referrals"
        description="Businesses that signed up using your referral link or code."
      />

      {query.isError && <Alert kind="error">Could not load your referrals.</Alert>}
      {query.isLoading && <PageLoader label="Loading referrals…" />}

      {query.data && (
        <>
          <Table headers={["Business", "Status", "Commission", "Joined", "Rewarded"]}>
            {query.data.referrals.map((referral) => (
              <tr key={referral.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3">
                  <p className="font-medium text-ws-text">{referral.business_name ?? "—"}</p>
                  {referral.slug && <p className="text-xs text-ws-muted">{referral.slug}</p>}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[referral.status] ?? "gray"}>
                    {formatStatusLabel(referral.status)}
                  </Badge>
                  {referral.tenant_status && referral.tenant_status !== "active" && (
                    <p className="mt-1 text-xs text-ws-muted">
                      Workspace {formatStatusLabel(referral.tenant_status)}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-ws-text">
                  {referral.earning_amount !== null ? formatMoney(referral.earning_amount) : "—"}
                  {referral.earning_status && (
                    <p className="text-xs text-ws-muted">{formatStatusLabel(referral.earning_status)}</p>
                  )}
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {referral.created_at ? formatDate(referral.created_at) : "—"}
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {referral.rewarded_at ? formatDate(referral.rewarded_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>

          {query.data.referrals.length === 0 && (
            <Alert kind="info">
              No referrals yet. Share your referral link from the dashboard to start earning.
            </Alert>
          )}

          <div className="flex items-center justify-between text-sm text-ws-muted">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} referrals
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
