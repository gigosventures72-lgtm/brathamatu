import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { useEffect, useState } from "react";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  PageLoader,
  Select,
  StatCard,
  Table,
} from "../../components/ui";
import { RequireAnyPermission } from "../../components/Guards";
import { useCurrentUser } from "../../lib/auth/hooks";
import { TENANT_STOCKTAKE_VIEW_PERMISSIONS } from "../../lib/auth/permissions";
import { formatDate, formatMoney } from "../../lib/formatting";
import { useTenantStocktakeJobs } from "../../lib/stocktake/hooks";
import { Pager, PriorityBadge, StatusBadge } from "./shared";

const STATUS_OPTIONS = [
  ["", "All statuses"],
  ["draft", "Draft"],
  ["awaiting_deposit", "Awaiting deposit"],
  ["deposit_pending_verification", "Deposit pending verification"],
  ["submitted", "Submitted"],
  ["under_review", "Under review"],
  ["needs_tenant_information", "Needs tenant information"],
  ["awaiting_quote_acceptance", "Awaiting quote acceptance"],
  ["awaiting_balance_payment", "Awaiting balance payment"],
  ["approved_for_execution", "Approved for execution"],
  ["cancelled", "Cancelled"],
];

export function TenantStocktakePage() {
  return (
    <RequireAnyPermission permissions={TENANT_STOCKTAKE_VIEW_PERMISSIONS}>
      <TenantStocktakeRequests />
    </RequireAnyPermission>
  );
}

function TenantStocktakeRequests() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [status, setStatus] = useState(urlStatus);
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const query = useTenantStocktakeJobs(tenantId, { status, priority, search, page });

  useEffect(() => {
    setStatus(urlStatus);
    setPage(1);
  }, [urlStatus]);

  if (isLoading) return <PageLoader label="Loading stock-taking…" />;
  if (!tenantId)
    return <Alert kind="error">Select a business before managing stock-taking requests.</Alert>;

  const buckets = query.data?.buckets;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Stock-taking jobs"
        description="Request a stock take, follow BrathaMatu review, pay the deposit and accept your quote."
        actions={
          <Link
            to="/business/stocktaking/new"
            className="inline-flex items-center rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800"
          >
            New stock-taking request
          </Link>
        }
      />

      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Drafts"
          value={buckets?.drafts ?? 0}
          hint="Not yet submitted"
          to="/business/stocktaking?status=draft"
        />
        <StatCard
          label="Awaiting deposit"
          value={buckets?.awaiting_deposit ?? 0}
          hint="Payment or verification"
          to="/business/stocktaking?status=awaiting_deposit,deposit_pending_verification"
        />
        <StatCard
          label="With BrathaMatu"
          value={buckets?.with_platform ?? 0}
          hint="Review and quoting"
          to="/business/stocktaking?status=submitted,under_review,needs_tenant_information,quote_issued,awaiting_quote_acceptance,awaiting_balance_payment,payment_pending_verification"
        />
        <StatCard
          label="Active jobs"
          value={buckets?.active ?? 0}
          hint="Scheduled or counting"
          to="/business/stocktaking?status=approved_for_execution,awaiting_assignment,assigned,awaiting_worker_acceptance,scheduled,in_progress,paused,count_submitted,quality_review,recount_required"
        />
        <StatCard
          label="Closed"
          value={buckets?.closed ?? 0}
          hint="Completed or cancelled"
          to="/business/stocktaking?status=awaiting_tenant_review,tenant_correction_requested,disputed,completion_confirmed,payout_pending_authorisation,payout_processing,payout_completed,closed,cancelled,refunded,rejected"
        />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="job-search" className="block text-xs font-medium text-gray-500">
            Search
          </label>
          <input
            id="job-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Reference, title or description"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <Select
          label="Status"
          name="job-status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          {STATUS_OPTIONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
          {status.includes(",") && (
            <option value={status}>Multiple statuses ({status.split(",").length})</option>
          )}
        </Select>
        <Select
          label="Priority"
          name="job-priority"
          value={priority}
          onChange={(event) => {
            setPriority(event.target.value);
            setPage(1);
          }}
        >
          <option value="">All priorities</option>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
          <option value="critical">Critical</option>
        </Select>
        <Button
          variant="secondary"
          onClick={() => {
            setSearch("");
            setStatus("");
            setPriority("");
            setPage(1);
          }}
        >
          Reset
        </Button>
      </div>

      {query.isError && <Alert kind="error">Stock-taking requests could not be loaded.</Alert>}
      {query.isLoading && <PageLoader label="Loading requests…" />}

      {query.data && (
        <>
          {query.data.jobs.length === 0 ? (
            <EmptyState
              title="No stock-taking requests yet"
              description="Create your first request to get a provisional estimate and deposit requirement."
            />
          ) : (
            <Table
              headers={[
                "Request",
                "Scope",
                "Status",
                "Priority",
                "Value",
                "Deposit",
                "Submitted",
                "",
              ]}
            >
              {query.data.jobs.map((job) => (
                <tr key={job.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{job.title}</p>
                    <p className="text-xs text-gray-500">{job.reference}</p>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{job.scope_label}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={job.status} label={job.status_label} />
                  </td>
                  <td className="px-4 py-3">
                    <PriorityBadge priority={job.priority} />
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {formatMoney(job.quote_total ?? job.provisional_total, job.currency)}
                    <span className="block text-xs text-gray-500">
                      {job.quote_total ? "Quoted" : "Provisional"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-700">
                    {job.deposit_required ? (
                      <>
                        {formatMoney(job.deposit_paid, job.currency)}
                        <span className="block text-xs text-gray-500">
                          of {formatMoney(job.deposit_amount, job.currency)}
                        </span>
                      </>
                    ) : (
                      <Badge tone="gray">Not required</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {job.submitted_at ? formatDate(job.submitted_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to="/business/stocktaking/$jobId"
                      params={{ jobId: job.id }}
                      className="text-sm font-medium text-brand-700 hover:underline"
                    >
                      Open →
                    </Link>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <Pager meta={query.data.pagination} onChange={setPage} />
        </>
      )}
    </div>
  );
}
