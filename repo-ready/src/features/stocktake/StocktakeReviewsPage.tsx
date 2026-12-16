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
import { formatDate, formatDateTime, formatStatusLabel } from "../../lib/formatting";
import { getTenantReview, type TenantReview } from "../../lib/api/review";
import { useTenantStocktakeJobsByStatuses } from "../../lib/stocktake/hooks";

// Jobs whose count results are with the tenant for review or follow-up.
const REVIEW_STATUSES = ["awaiting_tenant_review", "tenant_correction_requested", "disputed"];

const REVIEW_PERMISSIONS = [
  "stocktake.results.review",
  "stocktake.results.accept",
  "stocktake.dispute.create",
  "stocktake.count.recount.request",
];

const MAX_DETAIL_JOBS = 20;

function statusTone(status: string): "gray" | "green" | "red" | "amber" | "blue" {
  if (["awaiting_tenant_review", "pending", "open"].includes(status)) return "amber";
  if (["accepted", "resolved", "completed"].includes(status)) return "green";
  if (["disputed", "rejected", "escalated"].includes(status)) return "red";
  return "gray";
}

export function StocktakeReviewsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = new Set(user?.permissions ?? []);
  const canReview = REVIEW_PERMISSIONS.some((p) => permissions.has(p));

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const jobsQuery = useTenantStocktakeJobsByStatuses(tenantId, REVIEW_STATUSES);
  const jobs = jobsQuery.jobs.slice(0, MAX_DETAIL_JOBS);

  const reviewQueries = useQueries({
    queries: jobs.map((job) => ({
      queryKey: ["tenant-review", tenantId, job.id],
      queryFn: () => getTenantReview(tenantId as string, job.id),
      enabled: Boolean(tenantId) && canReview,
      retry: false,
    })),
  });

  const reviewByJob = useMemo(() => {
    const map = new Map<string, TenantReview>();
    jobs.forEach((job, index) => {
      const data = reviewQueries[index]?.data;
      if (data) map.set(job.id, data);
    });
    return map;
  }, [jobs, reviewQueries]);

  const selectedJob = jobs.find((job) => job.id === selectedJobId) ?? null;
  const selectedReview = selectedJobId ? reviewByJob.get(selectedJobId) : undefined;
  const selectedIndex = selectedJobId ? jobs.findIndex((j) => j.id === selectedJobId) : -1;

  if (isLoading) return <PageLoader label="Loading…" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reviews & approvals"
        description="Submitted count results awaiting tenant review — accept, request corrections, recounts or raise disputes."
      />

      {!canReview && (
        <Alert kind="info">
          Your role cannot review stock-taking results. Reviews require stocktake review or dispute
          permissions.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card title={`Jobs awaiting review (${jobs.length})`}>
          {jobsQuery.isLoading ? (
            <PageLoader label="Loading jobs…" />
          ) : jobsQuery.isError ? (
            <Alert kind="error">Stock-taking jobs could not be loaded.</Alert>
          ) : jobs.length === 0 ? (
            <EmptyState
              title="Nothing awaiting review"
              description="Jobs appear here when a count is submitted and results are published for the tenant."
            />
          ) : (
            <Table
              headers={[
                "Job",
                "Status",
                "Scope",
                "Review items",
                "Flagged",
                "Disputes",
                "Review window",
              ]}
            >
              {jobs.map((job, index) => {
                const review = reviewByJob.get(job.id);
                const summary = review?.review;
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
                        ? `${summary.items_accepted}/${summary.total_items}`
                        : reviewQueries[index]?.isLoading
                          ? "…"
                          : "—"}
                    </td>
                    <td className="px-4 py-3">
                      {summary && summary.items_flagged > 0 ? (
                        <Badge tone="amber">{summary.items_flagged}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {review && review.disputes.length > 0 ? (
                        <Badge tone="red">{review.disputes.length}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {summary?.expires_at ? formatDate(summary.expires_at) : "—"}
                    </td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>

        <Card
          title={selectedJob ? `Review — ${selectedJob.reference}` : "Review detail"}
          actions={
            selectedJob ? (
              <Link
                to="/business/stocktaking/$jobId/review"
                params={{ jobId: selectedJob.id }}
                className="text-sm text-ws-gold hover:underline"
              >
                Open review
              </Link>
            ) : undefined
          }
        >
          {!selectedJob ? (
            <p className="py-8 text-center text-sm text-ws-muted">
              Select a job to inspect its published results.
            </p>
          ) : !canReview ? (
            <p className="py-8 text-center text-sm text-ws-muted">
              Reviews require permissions your role does not have.
            </p>
          ) : selectedIndex >= 0 && reviewQueries[selectedIndex]?.isLoading ? (
            <PageLoader label="Loading review…" />
          ) : selectedReview ? (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-ws-line p-3">
                  <p className="text-xs text-ws-faint">Review status</p>
                  <p className="mt-1">
                    <Badge tone={statusTone(selectedReview.review.status)}>
                      {formatStatusLabel(selectedReview.review.status)}
                    </Badge>
                  </p>
                </div>
                <div className="rounded-xl border border-ws-line p-3">
                  <p className="text-xs text-ws-faint">Items</p>
                  <p className="text-lg font-semibold">
                    {selectedReview.review.items_accepted}/{selectedReview.review.total_items}
                  </p>
                  <p className="text-xs text-ws-faint">
                    accepted · {selectedReview.review.items_flagged} flagged
                  </p>
                </div>
              </div>

              {selectedReview.expires_at && (
                <p className="text-xs text-ws-faint">
                  Review window closes {formatDateTime(selectedReview.expires_at)}.
                </p>
              )}
              {selectedReview.review.decision_notes && (
                <p className="rounded-xl bg-ws-sunken/60 p-3 text-xs text-ws-muted">
                  {selectedReview.review.decision_notes}
                </p>
              )}

              {selectedReview.disputes.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ws-faint">
                    Disputes ({selectedReview.disputes.length})
                  </h3>
                  <ul className="space-y-2">
                    {selectedReview.disputes.map((dispute) => (
                      <li key={dispute.id} className="rounded-xl border border-ws-line p-3">
                        <div className="flex items-center justify-between">
                          <p className="font-medium capitalize">
                            {dispute.category.replaceAll("_", " ")}
                          </p>
                          <Badge tone={statusTone(dispute.status)}>
                            {formatStatusLabel(dispute.status)}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-ws-muted">{dispute.reason}</p>
                        <p className="mt-1 text-xs text-ws-faint">
                          Raised {formatDateTime(dispute.raised_at)}
                          {dispute.priority ? ` · ${dispute.priority} priority` : ""}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedReview.reconciliation && (
                <p className="text-xs text-ws-faint">
                  Reconciliation: {selectedReview.reconciliation.items_matched} matched,{" "}
                  {selectedReview.reconciliation.items_with_variance} variances,{" "}
                  {selectedReview.reconciliation.items_unknown} unknown.
                </p>
              )}

              <p className="text-xs text-ws-faint">
                Accept, correction, recount and dispute actions live on the full review page —
                platform payout approvals remain with platform operators.
              </p>
            </div>
          ) : (
            <p className="py-8 text-center text-sm text-ws-muted">
              No published review is available for this job yet.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
