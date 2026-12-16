import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCheck,
  CheckCircle,
  Eye,
  Filter,
  TrendingDown,
  TrendingUp,
  Users,
  XCircle,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  StatCard,
  Table,
} from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import {
  useApprovePosCashDifference,
  usePosCashDifferences,
  usePosCashierPerformance,
  useRedeemPosCashDifference,
  useRejectPosCashDifference,
} from "../../lib/pos/hooks";
import type { PosCashDifference } from "../../lib/api/pos";

const RESOLUTION_METHODS = [
  { value: "repaid", label: "Repaid the loss" },
  { value: "lost_and_found", label: "Lost & found recovery" },
  { value: "manager_write_off", label: "Manager write-off" },
  { value: "other", label: "Other" },
] as const;

export function PosCashDifferencesPage() {
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canManage = user?.permissions.includes("pos.manage") ?? false;
  const canViewAll =
    canManage || (user?.permissions.includes("pos.reports.view") ?? false);

  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const urlType = typeof searchParams.type === "string" ? searchParams.type : "";
  const [filters, setFilters] = useState({
    type: (urlType || "") as "" | "overage" | "shortage",
    status: (urlStatus || "") as "" | "pending" | "approved" | "rejected" | "redeemed",
    date_from: "",
    date_to: "",
  });
  const [selectedDifference, setSelectedDifference] = useState<PosCashDifference | null>(null);
  const [viewingDifference, setViewingDifference] = useState<PosCashDifference | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [redeemingDifference, setRedeemingDifference] = useState<PosCashDifference | null>(null);
  const [resolutionMethod, setResolutionMethod] = useState<string>("repaid");
  const [resolutionNote, setResolutionNote] = useState("");
  const [page, setPage] = useState(1);
  const PER_PAGE = 50;

  const differences = usePosCashDifferences(tenantId ?? null, {
    type: filters.type || undefined,
    status: filters.status || undefined,
    date_from: filters.date_from || undefined,
    date_to: filters.date_to || undefined,
    page,
    per_page: PER_PAGE,
  });

  const performance = usePosCashierPerformance(
    canViewAll ? (tenantId ?? null) : null,
    filters.date_from || undefined,
    filters.date_to || undefined,
  );

  const approve = useApprovePosCashDifference(tenantId ?? undefined);
  const reject = useRejectPosCashDifference(tenantId ?? undefined);
  const redeem = useRedeemPosCashDifference(tenantId ?? undefined);

  useEffect(() => {
    setFilters((current) => ({
      ...current,
      status: (urlStatus || "") as typeof current.status,
      type: (urlType || "") as typeof current.type,
    }));
    setPage(1);
  }, [urlStatus, urlType]);

  if (userLoading || differences.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Cash differences" />
        <PageLoader label="Loading cash differences…" />
      </div>
    );
  }

  if (differences.isError || !differences.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Cash differences" />
        <Alert kind="error">
          {differences.error instanceof ApiError
            ? differences.error.message
            : "Could not load cash differences."}
        </Alert>
      </div>
    );
  }

  const differencePage = differences.data;
  const pagination = differencePage?.pagination ?? {
    current_page: 1,
    per_page: PER_PAGE,
    total: 0,
    last_page: 1,
  };
  const differenceStats = differencePage?.stats ?? {
    pending_count: 0,
    total_overage: 0,
    total_shortage: 0,
  };
  const pendingCount = differenceStats.pending_count;
  const totalOverage = differenceStats.total_overage;
  const totalShortage = differenceStats.total_shortage;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cash differences"
        description="Track cashier overages and shortages with explanations"
        actions={
          <Link
            to="/pos/shifts"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <ArrowLeft className="h-4 w-4" /> Shifts
          </Link>
        }
      />

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard
          label="Pending"
          value={String(pendingCount)}
          icon={<AlertTriangle />}
          to="/pos/cash-differences?status=pending"
        />
        <StatCard
          label="Total overage"
          value={formatMoney(totalOverage, "KES")}
          icon={<TrendingUp />}
          to="/pos/cash-differences?type=overage"
        />
        <StatCard
          label="Total shortage"
          value={formatMoney(totalShortage, "KES")}
          icon={<TrendingDown />}
          to="/pos/cash-differences?type=shortage"
        />
        <StatCard
          label="Net variance"
          value={formatMoney(totalOverage - totalShortage, "KES")}
          icon={<Users />}
          to="/pos/cash-differences"
        />
      </div>

      {canViewAll && (
      <Card title="Cashier performance" icon={<Users />}>
        {performance.isLoading ? (
          <PageLoader label="Loading performance…" />
        ) : performance.isError || !performance.data ? (
          <Alert kind="error">Could not load cashier performance.</Alert>
        ) : performance.data.length === 0 ? (
          <EmptyState title="No data" description="No cash differences recorded yet." />
        ) : (
          <Table
            headers={[
              "Cashier",
              "Differences",
              "Overages",
              "Shortages",
              "Net variance",
              "Pending",
              "Last difference",
            ]}
          >
            {performance.data.map((perf) => (
              <tr key={perf.user_id ?? perf.user_name} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">{perf.user_name}</td>
                <td className="px-4 py-3 text-ws-muted">{perf.total_differences}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {perf.overage_count} ({formatMoney(perf.total_overage_amount, "KES")})
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {perf.shortage_count} ({formatMoney(perf.total_shortage_amount, "KES")})
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={perf.net_variance > 0 ? "green" : perf.net_variance < 0 ? "red" : "gray"}
                  >
                    {formatMoney(perf.net_variance, "KES")}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">{perf.pending_count}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {perf.last_difference_at ? formatDateTime(perf.last_difference_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      )}

      <Card title="Cash differences" icon={<Filter />}>
        <div className="mb-4 flex flex-wrap gap-3">
          <select
            value={filters.type}
            onChange={(e) => {
              setFilters({ ...filters, type: e.target.value as any });
              setPage(1);
            }}
            className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All types</option>
            <option value="overage">Overage</option>
            <option value="shortage">Shortage</option>
          </select>
          <select
            value={filters.status}
            onChange={(e) => {
              setFilters({ ...filters, status: e.target.value as any });
              setPage(1);
            }}
            className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="redeemed">Redeemed</option>
          </select>
          <input
            type="date"
            value={filters.date_from}
            onChange={(e) => {
              setFilters({ ...filters, date_from: e.target.value });
              setPage(1);
            }}
            className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
            placeholder="From date"
          />
          <input
            type="date"
            value={filters.date_to}
            onChange={(e) => {
              setFilters({ ...filters, date_to: e.target.value });
              setPage(1);
            }}
            className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
            placeholder="To date"
          />
        </div>

        {(differencePage?.differences.length ?? 0) === 0 ? (
          <EmptyState
            title="No differences"
            description="No cash differences match the current filters."
          />
        ) : (
          <Table
            headers={[
              "Date",
              "Cashier",
              "Terminal",
              "Type",
              "Amount",
              "Variance",
              "Status",
              "Actions",
            ]}
          >
            {differencePage?.differences.map((diff) => (
              <tr key={diff.id} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 text-ws-muted">
                  {diff.created_at ? formatDateTime(diff.created_at) : "—"}
                </td>
                <td className="px-4 py-3 font-medium text-ws-text">{diff.user_name ?? "—"}</td>
                <td className="px-4 py-3 text-ws-muted">{diff.terminal_name ?? "—"}</td>
                <td className="px-4 py-3">
                  <Badge tone={diff.type === "overage" ? "green" : "red"}>
                    {diff.type === "overage" ? "Overage" : "Shortage"}
                  </Badge>
                </td>
                <td className="px-4 py-3 font-medium text-ws-text">
                  {formatMoney(diff.amount, "KES")}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={diff.variance > 0 ? "green" : "red"}>
                    {formatMoney(diff.variance, "KES")}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      diff.status === "redeemed"
                        ? "blue"
                        : diff.status === "approved"
                          ? "green"
                          : diff.status === "rejected"
                            ? "red"
                            : "amber"
                    }
                  >
                    {diff.status}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setViewingDifference(diff)}
                      aria-label="View details"
                    >
                      <Eye className="h-4 w-4" />
                    </Button>
                    {(diff.status === "pending" || diff.status === "approved") && canManage && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setRedeemingDifference(diff);
                          setResolutionMethod("repaid");
                          setResolutionNote("");
                        }}
                      >
                        <CheckCheck className="h-4 w-4" /> Redeem
                      </Button>
                    )}
                    {diff.status === "pending" && canManage && (
                      <>
                        <Button
                          variant="secondary"
                          onClick={() => approve.mutate(diff.id)}
                          loading={approve.isPending}
                        >
                          <CheckCircle className="h-4 w-4" /> Approve
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setSelectedDifference(diff);
                            setRejectReason("");
                          }}
                        >
                          <XCircle className="h-4 w-4" /> Reject
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}
        {pagination.last_page > 1 && (
          <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
            <span>
              Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
              differences
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={pagination.current_page <= 1}
                onClick={() => setPage(pagination.current_page - 1)}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={pagination.current_page >= pagination.last_page}
                onClick={() => setPage(pagination.current_page + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {viewingDifference && (
        <Dialog open onOpenChange={(next) => !next && setViewingDifference(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Cash difference details</DialogTitle>
              <DialogDescription>
                {viewingDifference.created_at ? formatDateTime(viewingDifference.created_at) : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-ws-faint">Cashier</p>
                  <p className="font-medium text-ws-text">{viewingDifference.user_name ?? "—"}</p>
                </div>
                <div>
                  <p className="text-ws-faint">Terminal</p>
                  <p className="font-medium text-ws-text">
                    {viewingDifference.terminal_name ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-ws-faint">Type</p>
                  <Badge tone={viewingDifference.type === "overage" ? "green" : "red"}>
                    {viewingDifference.type === "overage" ? "Overage" : "Shortage"}
                  </Badge>
                </div>
                <div>
                  <p className="text-ws-faint">Status</p>
                  <Badge
                    tone={
                      viewingDifference.status === "redeemed"
                        ? "blue"
                        : viewingDifference.status === "approved"
                          ? "green"
                          : viewingDifference.status === "rejected"
                            ? "red"
                            : "amber"
                    }
                  >
                    {viewingDifference.status}
                  </Badge>
                </div>
                <div>
                  <p className="text-ws-faint">Expected</p>
                  <p className="font-mono text-ws-text">
                    {formatMoney(viewingDifference.expected_amount, "KES")}
                  </p>
                </div>
                <div>
                  <p className="text-ws-faint">Counted</p>
                  <p className="font-mono text-ws-text">
                    {formatMoney(viewingDifference.actual_amount, "KES")}
                  </p>
                </div>
                <div>
                  <p className="text-ws-faint">Difference</p>
                  <p
                    className={`font-mono font-medium ${
                      viewingDifference.variance > 0 ? "text-emerald-600" : "text-red-600"
                    }`}
                  >
                    {formatMoney(viewingDifference.variance, "KES")}
                  </p>
                </div>
              </div>
              <div className="rounded-lg bg-ws-sunken p-3">
                <p className="text-ws-faint">Reason</p>
                <p className="font-medium text-ws-text">
                  {viewingDifference.reason?.replace(/_/g, " ") ?? "—"}
                </p>
              </div>
              <div className="rounded-lg bg-ws-sunken p-3">
                <p className="text-ws-faint">Explanation</p>
                <p className="whitespace-pre-wrap text-ws-text">
                  {viewingDifference.explanation ?? "—"}
                </p>
              </div>
              {viewingDifference.status === "redeemed" && (
                <div className="rounded-lg border border-ws-info/25 bg-ws-info-soft p-3">
                  <p className="text-ws-faint">Resolution</p>
                  <p className="font-medium text-ws-text">
                    {RESOLUTION_METHODS.find((m) => m.value === viewingDifference.resolution_method)
                      ?.label ?? viewingDifference.resolution_method ?? "—"}
                  </p>
                  {viewingDifference.resolution_note && (
                    <p className="mt-1 whitespace-pre-wrap text-ws-text">
                      {viewingDifference.resolution_note}
                    </p>
                  )}
                  {viewingDifference.redeemed_by && (
                    <p className="mt-1 text-xs text-ws-faint">
                      Redeemed by {viewingDifference.redeemed_by}
                      {viewingDifference.redeemed_at
                        ? ` · ${formatDateTime(viewingDifference.redeemed_at)}`
                        : ""}
                    </p>
                  )}
                </div>
              )}
              {viewingDifference.approved_by && (
                <p className="text-xs text-ws-faint">
                  {viewingDifference.status === "approved" ? "Approved" : "Reviewed"} by{" "}
                  {viewingDifference.approved_by}
                  {viewingDifference.approved_at
                    ? ` · ${formatDateTime(viewingDifference.approved_at)}`
                    : ""}
                </p>
              )}
            </div>
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => setViewingDifference(null)}>
                Close
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {selectedDifference && (
        <Dialog open onOpenChange={(next) => !next && setSelectedDifference(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Reject cash difference</DialogTitle>
              <DialogDescription>
                Provide a reason for rejecting this cash difference.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="rounded-lg bg-ws-sunken p-3 text-sm">
                <p className="font-medium text-ws-text">{selectedDifference.user_name}</p>
                <p className="text-ws-muted">
                  {selectedDifference.type} of {formatMoney(selectedDifference.amount, "KES")}
                </p>
              </div>
              <Field
                label="Reason"
                name="reason"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain why this difference is being rejected"
                required
              />
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setSelectedDifference(null)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    reject.mutate(
                      { differenceId: selectedDifference.id, reason: rejectReason },
                      {
                        onSuccess: () => {
                          setSelectedDifference(null);
                          setRejectReason("");
                        },
                      },
                    );
                  }}
                  loading={reject.isPending}
                >
                  Reject
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {redeemingDifference && (
        <Dialog open onOpenChange={(next) => !next && setRedeemingDifference(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Redeem cash difference</DialogTitle>
              <DialogDescription>
                Confirm the cause has been resolved — e.g. the loss was repaid or the money was
                found.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="rounded-lg bg-ws-sunken p-3 text-sm">
                <p className="font-medium text-ws-text">{redeemingDifference.user_name}</p>
                <p className="text-ws-muted">
                  {redeemingDifference.type} of {formatMoney(redeemingDifference.amount, "KES")}
                </p>
              </div>
              <Field label="Resolution" name="resolution_method" required>
                <select
                  id="resolution_method"
                  name="resolution_method"
                  value={resolutionMethod}
                  onChange={(e) => setResolutionMethod(e.target.value)}
                  className="w-full rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
                >
                  {RESOLUTION_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="space-y-1.5">
                <label
                  htmlFor="resolution_note"
                  className="block text-[13px] font-medium text-ws-muted ws-required"
                >
                  Details
                </label>
                <textarea
                  id="resolution_note"
                  name="resolution_note"
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="e.g. Repay KES 200 to the till from my own pocket on 24/12"
                  rows={3}
                  className="w-full rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setRedeemingDifference(null)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    redeem.mutate(
                      {
                        differenceId: redeemingDifference.id,
                        resolution_method: resolutionMethod,
                        resolution_note: resolutionNote,
                      },
                      {
                        onSuccess: () => setRedeemingDifference(null),
                      },
                    );
                  }}
                  loading={redeem.isPending}
                  disabled={resolutionNote.trim().length === 0}
                >
                  Redeem
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
