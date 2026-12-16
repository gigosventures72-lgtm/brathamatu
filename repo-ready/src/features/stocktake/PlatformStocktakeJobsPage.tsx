import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  EmptyState,
  PageHeader,
  PageLoader,
  Select,
  StatCard,
  Table,
} from "../../components/ui";
import { formatDate, formatMoney } from "../../lib/formatting";
import { usePlatformStocktakeJobs } from "../../lib/stocktake/hooks";
import { Pager, PriorityBadge, StatusBadge } from "./shared";

const STATUS_OPTIONS = [
  ["", "All statuses"],
  ["submitted", "Submitted"],
  ["awaiting_deposit", "Awaiting deposit"],
  ["deposit_pending_verification", "Deposit pending verification"],
  ["under_review", "Under review"],
  ["needs_tenant_information", "Needs tenant information"],
  ["quote_issued", "Quote issued"],
  ["awaiting_quote_acceptance", "Awaiting quote acceptance"],
  ["awaiting_balance_payment", "Awaiting balance payment"],
  ["approved_for_execution", "Approved for execution"],
  ["assigned", "Assigned"],
  ["awaiting_worker_acceptance", "Awaiting worker acceptance"],
  ["scheduled", "Scheduled"],
  ["in_progress", "In progress"],
  ["paused", "Paused"],
  ["count_submitted", "Count submitted"],
  ["quality_review", "Quality review"],
  ["recount_required", "Recount required"],
  ["awaiting_tenant_review", "Awaiting tenant review"],
  ["tenant_correction_requested", "Correction requested"],
  ["disputed", "Disputed"],
  ["cancelled", "Cancelled"],
];

export function PlatformStocktakeJobsPage() {
  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [status, setStatus] = useState(urlStatus);
  const [priority, setPriority] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const query = usePlatformStocktakeJobs({ status, priority, search, page });
  const buckets = query.data?.buckets;

  useEffect(() => {
    setStatus(urlStatus);
    setPage(1);
  }, [urlStatus]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Stock-taking jobs"
        description="Review requests, verify deposits and issue quotes that separate tenant charges from worker compensation."
        actions={
          <Link
            to="/platform/stocktake-policy"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            Stocktake pricing & deposit policy →
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <StatCard
          label="New requests"
          value={buckets?.new_requests ?? 0}
          hint="Submitted to BrathaMatu"
          to="/platform/stocktaking-jobs?status=submitted"
        />
        <StatCard
          label="Awaiting deposit"
          value={buckets?.awaiting_deposit ?? 0}
          to="/platform/stocktaking-jobs?status=awaiting_deposit,deposit_pending_verification"
        />
        <StatCard
          label="Under review"
          value={buckets?.under_review ?? 0}
          to="/platform/stocktaking-jobs?status=under_review,needs_tenant_information"
        />
        <StatCard
          label="Quotes pending"
          value={buckets?.quotes_pending ?? 0}
          to="/platform/stocktaking-jobs?status=quote_issued,awaiting_quote_acceptance,awaiting_balance_payment,payment_pending_verification"
        />
        <StatCard
          label="Ready to execute"
          value={buckets?.ready_to_execute ?? 0}
          to="/platform/stocktaking-jobs?status=approved_for_execution,awaiting_assignment"
        />
        <StatCard
          label="Active jobs"
          value={buckets?.active_jobs ?? 0}
          to="/platform/stocktaking-jobs?status=assigned,awaiting_worker_acceptance,scheduled,in_progress,paused,count_submitted,quality_review,recount_required,awaiting_tenant_review,tenant_correction_requested,disputed"
        />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="platform-job-search" className="block text-xs font-medium text-gray-500">
            Search
          </label>
          <input
            id="platform-job-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Reference, title or tenant"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <Select
          label="Status"
          name="platform-job-status"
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
          name="platform-job-priority"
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

      {query.isError && <Alert kind="error">Stock-taking jobs could not be loaded.</Alert>}
      {query.isLoading && <PageLoader label="Loading job queue…" />}

      {query.data && (
        <>
          {query.data.jobs.length === 0 ? (
            <EmptyState
              title="No jobs in this view"
              description="Adjust the filters or wait for tenants to submit requests."
            />
          ) : (
            <Table
              headers={[
                "Job",
                "Tenant",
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
                  <td className="px-4 py-3">
                    <p className="text-gray-700">{job.tenant?.name ?? "—"}</p>
                    <p className="text-xs text-gray-500">{job.requester?.name ?? ""}</p>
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
                    {formatMoney(job.deposit_paid, job.currency)}
                    <span className="block text-xs text-gray-500">
                      of {formatMoney(job.deposit_amount, job.currency)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {job.submitted_at ? formatDate(job.submitted_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to="/platform/stocktaking-jobs/$jobId"
                      params={{ jobId: job.id }}
                      className="text-sm font-medium text-brand-700 hover:underline"
                    >
                      Review →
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
