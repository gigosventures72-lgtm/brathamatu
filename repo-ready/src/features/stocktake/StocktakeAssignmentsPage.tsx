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
import { formatDate, formatDateTime } from "../../lib/formatting";
import { fetchTenantJobOperations, type TenantJobOperations } from "../../lib/api/operations";
import { useTenantStocktakeJobsByStatuses } from "../../lib/stocktake/hooks";
import type { StocktakeJobSummary } from "../../lib/api/stocktake";

// Jobs that have been approved and are being staffed or executed.
const ASSIGNMENT_STATUSES = [
  "approved_for_execution",
  "awaiting_assignment",
  "assigned",
  "awaiting_worker_acceptance",
  "scheduled",
  "in_progress",
  "paused",
];

const OPS_VIEW_PERMISSIONS = [
  "stocktake.request.create",
  "stocktake.quote.view",
  "stocktake.results.review",
  "finance.invoice.view",
  "report.view",
];

const MAX_DETAIL_JOBS = 20;

function statusTone(status: string): "gray" | "green" | "red" | "amber" | "blue" {
  if (["in_progress", "assigned", "approved_for_execution"].includes(status)) return "green";
  if (["awaiting_assignment", "awaiting_worker_acceptance", "scheduled"].includes(status))
    return "amber";
  if (status === "paused") return "red";
  return "gray";
}

export function StocktakeAssignmentsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = new Set(user?.permissions ?? []);
  const canViewOperations = OPS_VIEW_PERMISSIONS.some((p) => permissions.has(p));

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const jobsQuery = useTenantStocktakeJobsByStatuses(tenantId, ASSIGNMENT_STATUSES);
  const jobs = jobsQuery.jobs.slice(0, MAX_DETAIL_JOBS);

  const operationsQueries = useQueries({
    queries: jobs.map((job) => ({
      queryKey: ["tenants", tenantId, "stocktake-jobs", job.id, "operations"],
      queryFn: () => fetchTenantJobOperations(tenantId as string, job.id),
      enabled: Boolean(tenantId) && canViewOperations,
      retry: false,
    })),
  });

  const operationsByJob = useMemo(() => {
    const map = new Map<string, TenantJobOperations>();
    jobs.forEach((job, index) => {
      const data = operationsQueries[index]?.data;
      if (data) map.set(job.id, data);
    });
    return map;
  }, [jobs, operationsQueries]);

  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const selectedOps = selectedJobId ? operationsByJob.get(selectedJobId) : undefined;

  if (isLoading) return <PageLoader label="Loading…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stocktaking assignments"
        description="Crews assigned to approved stock-taking jobs — progress, attendance and readiness."
      />

      {!canViewOperations && (
        <Alert kind="info">
          Your role can see jobs but not operational team details. Ask an administrator for
          stocktake operational permissions.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card title={`Assigned jobs (${jobs.length})`}>
          {jobsQuery.isLoading ? (
            <PageLoader label="Loading jobs…" />
          ) : jobsQuery.isError ? (
            <Alert kind="error">Stock-taking jobs could not be loaded.</Alert>
          ) : jobs.length === 0 ? (
            <EmptyState
              title="No active assignments"
              description="Jobs appear here once a quote is accepted and crews are assigned."
            />
          ) : (
            <Table
              headers={["Job", "Status", "Scope", "Preferred start", "Deadline", "Team needed"]}
            >
              {jobs.map((job) => (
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
                  <td className="px-4 py-3 text-ws-muted">
                    {job.preferred_start_at ? formatDate(job.preferred_start_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {job.deadline_at ? formatDate(job.deadline_at) : "—"}
                  </td>
                  <td className="px-4 py-3">{job.required_team_size ?? "—"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card
          title={selectedJob ? `Assignment — ${selectedJob.reference}` : "Assignment detail"}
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
              Select a job to inspect its crew, attendance and progress.
            </p>
          ) : !canViewOperations ? (
            <p className="py-8 text-center text-sm text-ws-muted">
              Operational details require stocktake permissions your role does not have.
            </p>
          ) : operationsQueries[jobs.findIndex((j) => j.id === selectedJob.id)]?.isLoading ? (
            <PageLoader label="Loading operations…" />
          ) : selectedOps ? (
            <div className="space-y-4 text-sm">
              <div>
                <div className="flex justify-between">
                  <span className="text-ws-muted">Progress</span>
                  <span className="font-medium">{selectedOps.progress.percent}%</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ws-raised">
                  <div
                    className="h-full rounded-full bg-ws-gold"
                    style={{ width: `${selectedOps.progress.percent}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-ws-faint">
                  Stage: {selectedOps.progress.stage.replaceAll("_", " ")} · requested by{" "}
                  {selectedJob.requester?.name ?? "—"}
                </p>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ws-faint">
                  Crew ({selectedOps.summary.team_accepted}/
                  {selectedOps.summary.team_required || selectedOps.team.length} accepted)
                </h3>
                {selectedOps.team.length === 0 ? (
                  <p className="text-ws-muted">No crew members assigned yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {selectedOps.team.map((member, index) => (
                      <li key={index} className="flex items-center justify-between gap-2">
                        <div>
                          <p className="font-medium">{member.name ?? "Stock taker"}</p>
                          <p className="text-xs text-ws-faint">
                            {member.role.replaceAll("_", " ")}
                          </p>
                        </div>
                        <div className="text-right text-xs">
                          <Badge
                            tone={
                              member.status === "accepted"
                                ? "green"
                                : member.status === "offered"
                                  ? "amber"
                                  : "gray"
                            }
                          >
                            {member.status}
                          </Badge>
                          {member.checked_in_at && (
                            <p className="mt-1 text-ws-faint">
                              In {formatDateTime(member.checked_in_at)}
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {selectedOps.procedure && (
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-ws-faint">
                    Procedure
                  </h3>
                  <p>
                    {selectedOps.procedure.title} v{selectedOps.procedure.version}
                  </p>
                  <p className="text-xs text-ws-faint">
                    SOP acknowledged by {selectedOps.summary.sop_acknowledged} member
                    {selectedOps.summary.sop_acknowledged === 1 ? "" : "s"}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-ws-muted">
              Operational details are not available for this job yet.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
