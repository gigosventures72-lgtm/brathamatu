import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { Alert, Badge, Button, PageHeader, PageLoader, StatCard, Table } from "../../components/ui";
import { formatDate } from "../../lib/formatting";
import { usePlatformReferrals, useUpdatePlatformReferral } from "../../lib/platformAdmin/hooks";
import type { PlatformReferral } from "../../lib/api/platformAdmin";

const STATUS_TONES: Record<string, "gray" | "green" | "amber" | "red"> = {
  signed_up: "amber",
  rewarded: "green",
  voided: "gray",
};

export function PlatformReferralsPage() {
  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(urlStatus);
  const [page, setPage] = useState(1);
  const query = usePlatformReferrals({ search, status, page });
  const update = useUpdatePlatformReferral();

  useEffect(() => {
    setStatus(urlStatus);
    setPage(1);
  }, [urlStatus]);

  const stats = query.data?.stats;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Referrals"
        description="Track business-to-business referral signups across all tenants and manage their status."
      />

      {stats && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <StatCard label="Total" value={stats.total} to="/platform/referrals" />
          <StatCard
            label="Signed up"
            value={stats.signed_up}
            to="/platform/referrals?status=signed_up"
          />
          <StatCard
            label="Rewarded"
            value={stats.rewarded}
            to="/platform/referrals?status=rewarded"
          />
          <StatCard label="Voided" value={stats.voided} to="/platform/referrals?status=voided" />
          <StatCard label="This month" value={stats.this_month} to="/platform/referrals" />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="referral-search" className="block text-xs font-medium text-gray-500">
            Search
          </label>
          <input
            id="referral-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Referrer or referred business"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="referral-status" className="block text-xs font-medium text-gray-500">
            Status
          </label>
          <select
            id="referral-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="signed_up">Signed up</option>
            <option value="rewarded">Rewarded</option>
            <option value="voided">Voided</option>
          </select>
        </div>
      </div>

      {update.isError && <Alert kind="error">Could not update the referral status.</Alert>}
      {query.isError && <Alert kind="error">Could not load referrals.</Alert>}
      {query.isLoading && <PageLoader label="Loading referrals…" />}

      {query.data && (
        <>
          <Table headers={["Code", "Referrer", "Referred business", "Status", "Joined", "Actions"]}>
            {query.data.referrals.map((referral) => (
              <ReferralRow
                key={referral.uuid}
                referral={referral}
                pending={update.isPending}
                onStatus={(next) => update.mutate({ uuid: referral.uuid, status: next })}
              />
            ))}
          </Table>

          {query.data.referrals.length === 0 && (
            <Alert kind="info">No referrals match the current filters.</Alert>
          )}

          <div className="flex items-center justify-between text-sm text-gray-600">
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

function ReferralRow({
  referral,
  pending,
  onStatus,
}: {
  referral: PlatformReferral;
  pending: boolean;
  onStatus: (status: "signed_up" | "rewarded" | "voided") => void;
}) {
  return (
    <tr className="hover:bg-gray-50">
      <td className="px-4 py-3 font-mono text-xs text-gray-600">{referral.referral_code}</td>
      <td className="px-4 py-3">
        {referral.referrer ? (
          <Link
            to="/platform/tenants/$tenantId"
            params={{ tenantId: referral.referrer.id }}
            className="font-medium text-brand-700 hover:underline"
          >
            {referral.referrer.name ?? referral.referrer.slug ?? "—"}
          </Link>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3">
        {referral.referred ? (
          <>
            <Link
              to="/platform/tenants/$tenantId"
              params={{ tenantId: referral.referred.id }}
              className="font-medium text-brand-700 hover:underline"
            >
              {referral.referred.name ?? referral.referred.slug ?? "—"}
            </Link>
            <p className="text-xs text-gray-500">{referral.referred.slug}</p>
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-3">
        <Badge tone={STATUS_TONES[referral.status] ?? "gray"}>
          {referral.status.replace(/_/g, " ")}
        </Badge>
      </td>
      <td className="px-4 py-3 text-gray-500">
        {referral.created_at ? formatDate(referral.created_at) : "—"}
      </td>
      <td className="px-4 py-3">
        <div className="flex gap-1">
          {referral.status !== "rewarded" && (
            <Button variant="ghost" disabled={pending} onClick={() => onStatus("rewarded")}>
              Reward
            </Button>
          )}
          {referral.status !== "voided" && (
            <Button variant="ghost" disabled={pending} onClick={() => onStatus("voided")}>
              Void
            </Button>
          )}
          {referral.status !== "signed_up" && (
            <Button variant="ghost" disabled={pending} onClick={() => onStatus("signed_up")}>
              Reset
            </Button>
          )}
        </div>
      </td>
    </tr>
  );
}
