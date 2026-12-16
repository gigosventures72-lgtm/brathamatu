import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Alert, Badge, Button, PageHeader, PageLoader, StatCard, Table } from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { useAgentDashboard } from "../../lib/agent/hooks";

const PAYOUT_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  requested: "amber",
  approved: "blue",
  paid: "green",
  rejected: "red",
};

export function AgentDashboardPage() {
  const query = useAgentDashboard();
  const [copied, setCopied] = useState(false);

  if (query.isLoading) return <PageLoader label="Loading your agent dashboard…" />;
  if (query.isError || !query.data) {
    return <Alert kind="error">Could not load your agent dashboard. Please try again.</Alert>;
  }

  const { profile, stats, recent_payouts } = query.data;
  const commissionLabel =
    profile.commission_type === "percent"
      ? `${profile.commission_value}% of eligible payments`
      : `${formatMoney(profile.commission_value)} per rewarded referral`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(profile.share_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Agent dashboard"
        description="Share your referral link, onboard businesses, and track your commission earnings."
      />

      {profile.status === "pending" && (
        <Alert kind="info">
          Your agent account is awaiting approval. You can still view your dashboard, but your
          referral link will only start earning once an administrator activates your account.
        </Alert>
      )}
      {profile.status === "suspended" && (
        <Alert kind="error">
          Your agent account is suspended. Contact the BrathaMatu team for assistance.
        </Alert>
      )}

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <div className="ws-card space-y-4 p-5 lg:col-span-1">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ws-text">Your referral link</h2>
            <Badge tone={profile.status === "active" ? "green" : profile.status === "pending" ? "amber" : "red"}>
              {formatStatusLabel(profile.status)}
            </Badge>
          </div>
          <div className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 font-mono text-xs break-all text-ws-text">
            {profile.share_url}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={copyLink}>
              {copied ? "Copied!" : "Copy link"}
            </Button>
            <Link to="/agent/referrals">
              <Button variant="ghost">View referrals</Button>
            </Link>
          </div>
          <dl className="space-y-2 border-t border-ws-line pt-4 text-sm">
            <div className="flex justify-between">
              <dt className="text-ws-muted">Referral code</dt>
              <dd className="font-mono font-medium text-ws-text">{profile.referral_code}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ws-muted">Commission</dt>
              <dd className="font-medium text-ws-text">{commissionLabel}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ws-muted">Payout method</dt>
              <dd className="text-ws-text">{profile.payout_method ?? "Not set"}</dd>
            </div>
          </dl>
          <Link to="/agent/profile">
            <Button variant="ghost" className="w-full">
              Update payout details
            </Button>
          </Link>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <div className="stagger grid grid-cols-2 gap-4 sm:grid-cols-3">
            <StatCard label="Total referrals" value={stats.total_referrals} />
            <StatCard label="Rewarded" value={stats.rewarded_referrals} />
            <StatCard
              label="Available balance"
              value={formatMoney(stats.available_balance)}
              to="/agent/payouts"
            />
            <StatCard label="Approved earnings" value={formatMoney(stats.earnings_approved)} />
            <StatCard label="Paid out" value={formatMoney(stats.earnings_paid)} />
            <StatCard label="Payouts requested" value={stats.payouts_requested} />
          </div>

          <div className="ws-card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ws-text">Recent payouts</h2>
              <Link to="/agent/payouts" className="text-xs font-medium text-ws-info hover:underline">
                View all
              </Link>
            </div>
            {recent_payouts.length === 0 ? (
              <p className="text-sm text-ws-muted">
                No payout requests yet. Once your earnings are approved you can request a payout.
              </p>
            ) : (
              <Table headers={["Amount", "Status", "Requested", "Processed"]}>
                {recent_payouts.map((payout) => (
                  <tr key={payout.uuid} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 font-medium text-ws-text">
                      {formatMoney(payout.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={PAYOUT_TONES[payout.status] ?? "gray"}>
                        {formatStatusLabel(payout.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {payout.created_at ? formatDate(payout.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {payout.processed_at ? formatDate(payout.processed_at) : "—"}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
