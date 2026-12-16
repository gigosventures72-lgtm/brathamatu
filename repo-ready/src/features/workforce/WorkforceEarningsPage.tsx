import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { Alert, Card, PageHeader, PageLoader, Select, StatCard, Table } from "../../components/ui";
import { formatDateTime, formatMoney, formatStatusLabel } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import { useWorkforceEarnings } from "../../lib/workforce/hooks";

export function WorkforceEarningsPage() {
  const user = useCurrentUser();
  const canViewEarnings = user.data?.permissions.includes("earnings.view") ?? false;
  const { data, isLoading, isError } = useWorkforceEarnings(canViewEarnings);
  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [statusFilter, setStatusFilter] = useState(urlStatus);

  useEffect(() => {
    setStatusFilter(urlStatus);
  }, [urlStatus]);

  if (user.isLoading || (canViewEarnings && isLoading))
    return <PageLoader label="Loading your earnings…" />;

  if (!canViewEarnings) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <PageHeader title="Earnings" description="Your assignment compensation." />
        <Alert kind="info">
          Earnings become available after you are eligible for workforce assignments.
        </Alert>
        <Link
          to="/workforce/profile"
          className="text-sm font-medium text-brand-700 hover:underline"
        >
          Review my workforce profile →
        </Link>
      </div>
    );
  }

  const totals = data?.totals ?? {};
  const allRows = data?.data ?? [];
  const rows = statusFilter ? allRows.filter((row) => row.status === statusFilter) : allRows;
  const currency = data?.currency ?? "KES";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Earnings"
        description="Your assignment compensation. Only your own disclosed earnings are shown."
      />

      {isError && <Alert kind="error">Earnings could not be loaded.</Alert>}

      <div className="stagger grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Accrued"
          value={formatMoney(totals.accrued ?? 0, currency)}
          hint="Accepted, not yet payable"
          to="/workforce/earnings?status=accrued"
        />
        <StatCard
          label="Payable"
          value={formatMoney(totals.payable ?? 0, currency)}
          hint="Approved for payout"
          to="/workforce/earnings?status=payable"
        />
        <StatCard
          label="Paid"
          value={formatMoney(totals.paid ?? 0, currency)}
          hint="Settled to you"
          to="/workforce/earnings?status=paid"
        />
      </div>

      <Card
        title="Earning entries"
        actions={
          <Select
            label="Status"
            name="earning-status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="accrued">Accrued</option>
            <option value="payable">Payable</option>
            <option value="paid">Paid</option>
            <option value="reversed">Reversed</option>
          </Select>
        }
      >
        {rows.length === 0 ? (
          <p className="text-sm text-gray-500">
            No earnings yet. Accept an assignment to accrue your first fee.
          </p>
        ) : (
          <Table headers={["Reference", "Job", "Earned", "Amount", "Status"]}>
            {rows.map((earning) => (
              <tr key={earning.id}>
                <td className="px-4 py-3 font-medium text-gray-900">{earning.reference}</td>
                <td className="px-4 py-3 text-gray-600">
                  {earning.job ? (
                    <>
                      <p>{earning.job.reference}</p>
                      <p className="text-xs text-gray-500">{earning.job.title}</p>
                    </>
                  ) : (
                    (earning.description ?? "—")
                  )}
                </td>
                <td className="px-4 py-3 text-gray-600">
                  {earning.earned_at ? formatDateTime(earning.earned_at) : "—"}
                </td>
                <td className="px-4 py-3 text-gray-900">
                  {formatMoney(earning.amount, earning.currency)}
                </td>
                <td className="px-4 py-3 text-gray-600">{formatStatusLabel(earning.status)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
