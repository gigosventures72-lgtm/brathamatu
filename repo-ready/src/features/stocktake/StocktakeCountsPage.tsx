import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  PageLoader,
  Table,
} from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime } from "../../lib/formatting";
import { fetchTenantJobCounts, type JobCounts } from "../../lib/api/count";
import { useTenantStocktakeJobsByStatuses } from "../../lib/stocktake/hooks";

// Jobs where physical counting is underway or awaiting quality review.
const COUNT_STATUSES = [
  "in_progress",
  "paused",
  "count_submitted",
  "quality_review",
  "recount_required",
];

const COUNT_VIEW_PERMISSIONS = [
  "stocktake.count.view",
  "stocktake.count.recount.request",
  "stocktake.results.review",
  "report.view",
];

const MAX_DETAIL_JOBS = 20;

function statusTone(status: string): "gray" | "green" | "red" | "amber" {
  if (["in_progress", "count_submitted"].includes(status)) return "green";
  if (["quality_review", "recount_required"].includes(status)) return "amber";
  if (status === "paused") return "red";
  return "gray";
}

export function StocktakeCountsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = new Set(user?.permissions ?? []);
  const canViewCounts = COUNT_VIEW_PERMISSIONS.some((p) => permissions.has(p));

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const jobsQuery = useTenantStocktakeJobsByStatuses(tenantId, COUNT_STATUSES);
  const jobs = jobsQuery.jobs.slice(0, MAX_DETAIL_JOBS);

  const countsQueries = useQueries({
    queries: jobs.map((job) => ({
      queryKey: ["tenants", tenantId, "stocktake-jobs", job.id, "counts"],
      queryFn: () => fetchTenantJobCounts(tenantId as string, job.id),
      enabled: Boolean(tenantId) && canViewCounts,
      retry: false,
    })),
  });

  const countsByJob = useMemo(() => {
    const map = new Map<string, JobCounts>();
    jobs.forEach((job, index) => {
      const data = countsQueries[index]?.data;
      if (data) map.set(job.id, data);
    });
    return map;
  }, [jobs, countsQueries]);

  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const selectedCounts = selectedJobId ? countsByJob.get(selectedJobId) : undefined;
  const selectedIndex = selectedJobId ? jobs.findIndex((j) => j.id === selectedJobId) : -1;

  if (isLoading) return <PageLoader label="Loading…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Physical counts"
        description="Count sessions submitted by stock-taking crews — entries, exceptions and submission status."
      />

      {!canViewCounts && (
        <Alert kind="info">
          Your role can see jobs but not count details. Ask an administrator for count-view
          permissions.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card title={`Jobs being counted (${jobs.length})`}>
          {jobsQuery.isLoading ? (
            <PageLoader label="Loading jobs…" />
          ) : jobsQuery.isError ? (
            <Alert kind="error">Stock-taking jobs could not be loaded.</Alert>
          ) : jobs.length === 0 ? (
            <EmptyState
              title="No counts in progress"
              description="Count sessions appear here once a crew starts counting an approved job."
            />
          ) : (
            <Table
              headers={["Job", "Status", "Scope", "Sessions", "Submitted", "Entries", "Exceptions"]}
            >
              {jobs.map((job, index) => {
                const counts = countsByJob.get(job.id);
                const summary = counts?.summary;
                return (
                  <tr
                    key={job.id}
                    onClick={() => setSelectedJobId(job.id)}
                    className={`cursor-pointer ${selectedJobId === job.id ? "bg-ws-gold-soft/40" : ""}`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{job.reference}</div>
                      <div className="text-xs text-ws-faint">{job.title}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(job.status)}>
                        {job.status_label || job.status.replaceAll("_", " ")}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-ws-muted">{job.scope_label || "—"}</td>
                    <td className="px-4 py-3">
                      {summary
                        ? `${summary.submitted}/${summary.sessions}`
                        : countsQueries[index]?.isLoading
                          ? "…"
                          : "—"}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {summary && summary.sessions > 0
                        ? `${Math.round((summary.submitted / summary.sessions) * 100)}%`
                        : "—"}
                    </td>
                    <td className="px-4 py-3">{summary?.entries ?? "—"}</td>
                    <td className="px-4 py-3">
                      {summary && summary.exceptions + summary.unknown_products > 0 ? (
                        <Badge tone="amber">{summary.exceptions + summary.unknown_products}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>

        <Card
          title={selectedJob ? `Counts — ${selectedJob.reference}` : "Count detail"}
          actions={
            selectedJob ? (
              <Link
                to="/business/stocktaking/$jobId"
                params={{ jobId: selectedJob.id }}
                className="text-sm text-ws-gold hover:underline"
              >
                Open job
              </Link>
            ) : undefined
          }
        >
          {!selectedJob ? (
            <p className="py-8 text-center text-sm text-ws-muted">
              Select a job to review its count sessions.
            </p>
          ) : !canViewCounts ? (
            <p className="py-8 text-center text-sm text-ws-muted">
              Count details require permissions your role does not have.
            </p>
          ) : selectedIndex >= 0 && countsQueries[selectedIndex]?.isLoading ? (
            <PageLoader label="Loading counts…" />
          ) : selectedCounts ? (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-ws-line p-3">
                  <p className="text-xs text-ws-faint">Sessions</p>
                  <p className="text-lg font-semibold">
                    {selectedCounts.summary.submitted}/{selectedCounts.summary.sessions}
                  </p>
                  <p className="text-xs text-ws-faint">submitted</p>
                </div>
                <div className="rounded-xl border border-ws-line p-3">
                  <p className="text-xs text-ws-faint">Issues</p>
                  <p className="text-lg font-semibold">
                    {selectedCounts.summary.exceptions + selectedCounts.summary.unknown_products}
                  </p>
                  <p className="text-xs text-ws-faint">exceptions + unknown products</p>
                </div>
              </div>

              {selectedCounts.sessions.length === 0 ? (
                <p className="text-ws-muted">No count sessions have been started for this job.</p>
              ) : (
                <ul className="space-y-2">
                  {selectedCounts.sessions.map((session) => (
                    <li key={session.id} className="rounded-xl border border-ws-line p-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-medium capitalize">{session.mode} count</p>
                          <p className="text-xs text-ws-faint">
                            {session.entries.length} entr
                            {session.entries.length === 1 ? "y" : "ies"}
                            {session.exceptions.length > 0 &&
                              ` · ${session.exceptions.length} exceptions`}
                            {session.unknown_products.length > 0 &&
                              ` · ${session.unknown_products.length} unknown`}
                          </p>
                        </div>
                        <div className="text-right">
                          <Badge
                            tone={
                              session.status === "submitted"
                                ? "green"
                                : session.status === "active"
                                  ? "amber"
                                  : "gray"
                            }
                          >
                            {session.status}
                          </Badge>
                          {session.submitted_at && (
                            <p className="mt-1 text-xs text-ws-faint">
                              {formatDateTime(session.submitted_at)}
                            </p>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              <p className="text-xs text-ws-faint">
                Stock takers enter quantities in their own restricted workspace — expected system
                quantities stay hidden in blind-count mode.
              </p>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-ws-muted">
              Count details are not available for this job.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
