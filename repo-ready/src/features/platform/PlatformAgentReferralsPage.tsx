import { useState } from "react";
import { Alert, Badge, Button, PageHeader, PageLoader, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import {
  usePlatformAgentReferrals,
  useUpdatePlatformAgentReferral,
} from "../../lib/platformAdmin/hooks";
import type { PlatformAgentReferral } from "../../lib/api/platformAdmin";

const STATUS_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  pending: "amber",
  signed_up: "amber",
  rewarded: "green",
  voided: "gray",
};

export function PlatformAgentReferralsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const query = usePlatformAgentReferrals({ search, status, page });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Agent referrals"
        description="Every business attributed to an agent referral code. Reward or void each referral to settle commissions."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ws-line bg-ws-card p-4">
        <div>
          <label htmlFor="agent-referral-search" className="block text-xs font-medium text-ws-muted">
            Search
          </label>
          <input
            id="agent-referral-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Agent, code, or business"
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          />
        </div>
        <div>
          <label htmlFor="agent-referral-status" className="block text-xs font-medium text-ws-muted">
            Status
          </label>
          <select
            id="agent-referral-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="signed_up">Signed up</option>
            <option value="rewarded">Rewarded</option>
            <option value="voided">Voided</option>
          </select>
        </div>
      </div>

      {query.isError && <Alert kind="error">Could not load agent referrals.</Alert>}
      {query.isLoading && <PageLoader label="Loading referrals…" />}

      {query.data && (
        <>
          <Table headers={["Agent", "Code", "Business", "Status", "Commission", "Joined", "Actions"]}>
            {query.data.referrals.map((referral) => (
              <ReferralRow key={referral.uuid} referral={referral} />
            ))}
          </Table>

          {query.data.referrals.length === 0 && (
            <Alert kind="info">No referrals match the current filters.</Alert>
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

function ReferralRow({ referral }: { referral: PlatformAgentReferral }) {
  const update = useUpdatePlatformAgentReferral();
  const [rewardAmount, setRewardAmount] = useState("");
  const [showReward, setShowReward] = useState(false);

  async function act(action: "reward" | "void") {
    await update.mutateAsync({
      uuid: referral.uuid,
      action,
      amount: action === "reward" && rewardAmount ? Number(rewardAmount) : undefined,
    });
    setShowReward(false);
  }

  const canReward = referral.status !== "rewarded" && referral.status !== "voided";

  return (
    <tr className="hover:bg-ws-raised/50">
      <td className="px-4 py-3">
        <p className="font-medium text-ws-text">{referral.agent?.name ?? "—"}</p>
        <p className="text-xs text-ws-muted">{referral.agent?.email ?? ""}</p>
      </td>
      <td className="px-4 py-3 font-mono text-xs text-ws-muted">{referral.referral_code}</td>
      <td className="px-4 py-3">
        {referral.tenant ? (
          <>
            <p className="font-medium text-ws-text">{referral.tenant.name}</p>
            <p className="text-xs text-ws-muted">{referral.tenant.slug ?? ""}</p>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3">
        <Badge tone={STATUS_TONES[referral.status] ?? "gray"}>
          {formatStatusLabel(referral.status)}
        </Badge>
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
      <td className="px-4 py-3">
        {canReward && !showReward && (
          <div className="flex gap-1">
            <Button variant="secondary" disabled={update.isPending} onClick={() => setShowReward(true)}>
              Reward
            </Button>
            <Button variant="ghost" disabled={update.isPending} onClick={() => act("void")}>
              Void
            </Button>
          </div>
        )}
        {canReward && showReward && (
          <div className="flex flex-col gap-1">
            <input
              type="number"
              min="0"
              step="0.01"
              value={rewardAmount}
              onChange={(event) => setRewardAmount(event.target.value)}
              placeholder="Amount (optional)"
              className="w-40 rounded-lg border border-ws-line-strong bg-ws-sunken px-2 py-1 text-xs text-ws-text"
            />
            <div className="flex gap-1">
              <Button variant="secondary" disabled={update.isPending} onClick={() => act("reward")}>
                Confirm
              </Button>
              <Button variant="ghost" disabled={update.isPending} onClick={() => setShowReward(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {!canReward && (
          <span className="text-xs text-ws-muted">
            {referral.created_at ? formatDate(referral.created_at) : ""}
          </span>
        )}
      </td>
    </tr>
  );
}
