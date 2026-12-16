import { useRouteSearch } from "../../lib/router-search";
import { useEffect, useMemo, useState } from "react";
import { ShieldAlert, ShieldCheck, Clock, AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  PageLoader,
  StatCard,
  Table,
} from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime } from "../../lib/formatting";
import {
  useAcknowledgePosFraudIncident,
  useDismissPosFraudIncident,
  usePosFraudIncidents,
  useResolvePosFraudIncident,
} from "../../lib/pos/hooks";
import type { PosFraudIncident, PosFraudSeverity, PosFraudStatus } from "../../lib/api/pos";

const SEVERITY_TONES: Record<PosFraudSeverity, "gray" | "amber" | "red"> = {
  low: "gray",
  medium: "amber",
  high: "red",
  critical: "red",
};

const STATUS_TONES: Record<PosFraudStatus, "gray" | "green" | "amber" | "blue"> = {
  open: "amber",
  acknowledged: "blue",
  resolved: "green",
  dismissed: "gray",
};

const PAGE_SIZE = 50;

export function PosFraudPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canManage = user?.permissions.includes("pos.manage") ?? false;

  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const urlSeverity = typeof searchParams.severity === "string" ? searchParams.severity : "";
  const [statusFilter, setStatusFilter] = useState<"" | PosFraudStatus>(
    (urlStatus || "open") as "" | PosFraudStatus,
  );
  const [severityFilter, setSeverityFilter] = useState<"" | PosFraudSeverity>(
    (urlSeverity || "") as "" | PosFraudSeverity,
  );
  const [ruleFilter, setRuleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<PosFraudIncident | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filters = useMemo(
    () => ({
      status: statusFilter || undefined,
      severity: severityFilter || undefined,
      rule_key: ruleFilter || undefined,
      q: debouncedSearch || undefined,
      page,
      per_page: PAGE_SIZE,
    }),
    [statusFilter, severityFilter, ruleFilter, debouncedSearch, page],
  );

  const incidents = usePosFraudIncidents(canManage ? tenantId : undefined, filters, canManage);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setStatusFilter((urlStatus || "open") as "" | PosFraudStatus);
    setSeverityFilter((urlSeverity || "") as "" | PosFraudSeverity);
    setPage(1);
  }, [urlStatus, urlSeverity]);
  const acknowledge = useAcknowledgePosFraudIncident(canManage ? tenantId : undefined);
  const resolve = useResolvePosFraudIncident(canManage ? tenantId : undefined);
  const dismiss = useDismissPosFraudIncident(canManage ? tenantId : undefined);

  const summary = incidents.data?.summary;
  const rules = incidents.data?.rules ?? {};
  const pagination = incidents.data?.pagination;

  const setFilter =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };

  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="POS suspicious activity"
          description="Suspicious till activity flagged for review by managers."
        />
        <EmptyState
          title="No access"
          description="Suspicious activity alerts require the POS management permission. Ask a manager for access."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="POS oversight"
        title="POS suspicious activity"
        description="Automatic alerts for suspicious till activity — discounts, refunds, cash variances, price overrides and after-hours access."
      />

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Open incidents"
          value={summary?.open ?? 0}
          icon={<ShieldAlert />}
          loading={incidents.isLoading}
          hint={summary ? `${summary.acknowledged} acknowledged` : undefined}
          to="/pos/fraud?status=open"
        />
        <StatCard
          label="High / critical open"
          value={summary?.high_or_critical_open ?? 0}
          icon={<AlertTriangle />}
          loading={incidents.isLoading}
          hint="Needs immediate review"
          to="/pos/fraud?status=open"
        />
        <StatCard
          label="Critical open"
          value={summary?.critical_open ?? 0}
          icon={<ShieldCheck />}
          loading={incidents.isLoading}
          to="/pos/fraud?severity=critical"
        />
        <StatCard
          label="Flagged today"
          value={summary?.today ?? 0}
          icon={<Clock />}
          loading={incidents.isLoading}
          hint={`${summary?.resolved ?? 0} resolved · ${summary?.dismissed ?? 0} dismissed`}
          to="/pos/fraud"
        />
      </div>

      <Card
        title="Incidents"
        description="Every flagged event, deduplicated — repeat occurrences are counted, not duplicated."
        actions={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select
              value={statusFilter}
              onChange={(event) =>
                setFilter(setStatusFilter)(event.target.value as PosFraudStatus | "")
              }
              aria-label="Filter by status"
              className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
            >
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
            </select>
            <select
              value={severityFilter}
              onChange={(event) =>
                setFilter(setSeverityFilter)(event.target.value as PosFraudSeverity | "")
              }
              aria-label="Filter by severity"
              className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
            >
              <option value="">All severities</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
            <select
              value={ruleFilter}
              onChange={(event) => setFilter(setRuleFilter)(event.target.value)}
              aria-label="Filter by rule"
              className="rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
            >
              <option value="">All rules</option>
              {Object.entries(rules).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search title, staff…"
              aria-label="Search incidents"
              className="w-full rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25 sm:w-52"
            />
          </div>
        }
      >
        {actionError && (
          <div className="mb-3">
            <Alert kind="error">{actionError}</Alert>
          </div>
        )}
        {incidents.isLoading ? (
          <PageLoader label="Loading suspicious activity…" />
        ) : incidents.isError ? (
          <Alert kind="error">
            {incidents.error instanceof ApiError
              ? incidents.error.message
              : "Could not load suspicious activity."}
          </Alert>
        ) : (incidents.data?.incidents.length ?? 0) === 0 ? (
          <EmptyState
            title="No incidents match"
            description="Suspicious POS activity will appear here automatically — nothing flagged yet."
          />
        ) : (
          <>
            <Table headers={["Severity", "Incident", "Staff / terminal", "Seen", "Status"]}>
              {(incidents.data?.incidents ?? []).map((incident) => (
                <tr
                  key={incident.id}
                  className="cursor-pointer hover:bg-ws-raised/50"
                  onClick={() => {
                    setActionError(null);
                    setSelected(incident);
                  }}
                >
                  <td className="px-4 py-3">
                    <Badge tone={SEVERITY_TONES[incident.severity]}>{incident.severity}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-ws-text">{incident.title}</p>
                    <p className="mt-0.5 text-xs text-ws-muted">
                      {incident.rule_label}
                      {incident.occurrence_count > 1 && ` · ×${incident.occurrence_count}`}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    <p>{incident.actor?.name ?? "System"}</p>
                    <p className="text-xs text-ws-faint">{incident.terminal?.name ?? "—"}</p>
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {incident.last_seen_at ? formatDateTime(incident.last_seen_at) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={STATUS_TONES[incident.status]}>{incident.status}</Badge>
                  </td>
                </tr>
              ))}
            </Table>
            {pagination && pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-sm text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  incident{pagination.total === 1 ? "" : "s"}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((value) => Math.max(1, value - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={page >= pagination.last_page}
                    onClick={() => setPage((value) => value + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {selected && (
        <IncidentDialog
          incident={selected}
          onClose={() => setSelected(null)}
          onError={setActionError}
          acknowledge={acknowledge}
          resolve={resolve}
          dismiss={dismiss}
        />
      )}
    </div>
  );
}

function IncidentDialog({
  incident,
  onClose,
  onError,
  acknowledge,
  resolve,
  dismiss,
}: {
  incident: PosFraudIncident;
  onClose: () => void;
  onError: (message: string | null) => void;
  acknowledge: ReturnType<typeof useAcknowledgePosFraudIncident>;
  resolve: ReturnType<typeof useResolvePosFraudIncident>;
  dismiss: ReturnType<typeof useDismissPosFraudIncident>;
}) {
  const [note, setNote] = useState("");
  const busy = acknowledge.isPending || resolve.isPending || dismiss.isPending;

  const errorMessage = (err: unknown, fallback: string) =>
    err instanceof ApiError ? err.message : fallback;

  const references = Object.entries(incident.references ?? {}).filter(
    ([, value]) => value && typeof value === "object",
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {incident.title}
            <Badge tone={SEVERITY_TONES[incident.severity]}>{incident.severity}</Badge>
            <Badge tone={STATUS_TONES[incident.status]}>{incident.status}</Badge>
          </DialogTitle>
          <DialogDescription>{incident.rule_label}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          {incident.summary && <p className="text-ws-muted">{incident.summary}</p>}

          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
            <Meta label="Staff member" value={incident.actor?.name ?? "System / unknown"} />
            <Meta label="Email" value={incident.actor?.email ?? "—"} />
            <Meta label="Terminal" value={incident.terminal?.name ?? "—"} />
            <Meta label="Occurrences" value={String(incident.occurrence_count)} />
            <Meta
              label="First seen"
              value={incident.first_seen_at ? formatDateTime(incident.first_seen_at) : "—"}
            />
            <Meta
              label="Last seen"
              value={incident.last_seen_at ? formatDateTime(incident.last_seen_at) : "—"}
            />
            {incident.acknowledged_by && (
              <Meta
                label="Acknowledged"
                value={`${incident.acknowledged_by}${incident.acknowledged_at ? ` · ${formatDateTime(incident.acknowledged_at)}` : ""}`}
              />
            )}
            {incident.resolved_by && (
              <Meta
                label={incident.status === "dismissed" ? "Dismissed" : "Resolved"}
                value={`${incident.resolved_by}${incident.resolved_at ? ` · ${formatDateTime(incident.resolved_at)}` : ""}`}
              />
            )}
          </dl>

          {incident.resolution_note && (
            <Alert kind="info">Resolution note: {incident.resolution_note}</Alert>
          )}

          {references.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ws-faint">
                Related records
              </h3>
              <div className="space-y-1">
                {references.map(([key, value]) => {
                  const record = value as Record<string, unknown>;
                  const label = key.replace(/_/g, " ");
                  const parts = [record.reference, record.uuid].filter(Boolean).map(String);
                  return (
                    <p key={key} className="text-sm text-ws-muted">
                      <span className="font-medium capitalize text-ws-text">{label}:</span>{" "}
                      {parts.join(" · ") || "—"}
                    </p>
                  );
                })}
              </div>
            </div>
          )}

          {incident.details && Object.keys(incident.details).length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ws-faint">
                Evidence
              </h3>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {Object.entries(incident.details).map(([key, value]) => (
                  <div key={key} className="min-w-0">
                    <dt className="text-xs text-ws-faint">{key.replace(/_/g, " ")}</dt>
                    <dd className="truncate text-sm text-ws-text" title={formatDetail(value)}>
                      {formatDetail(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {(incident.status === "open" || incident.status === "acknowledged") && (
            <div className="space-y-2 border-t border-ws-line pt-4">
              <label className="block text-xs font-medium text-ws-muted" htmlFor="fraud-note">
                Note (optional — recorded with resolve / dismiss)
              </label>
              <textarea
                id="fraud-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                rows={2}
                maxLength={1000}
                placeholder="e.g. Verified with the customer; stock count matches."
                className="w-full rounded-xl border border-ws-line bg-ws-sunken px-3 py-2 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
              />
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          {incident.status === "open" && (
            <Button
              variant="secondary"
              loading={acknowledge.isPending}
              onClick={() => {
                onError(null);
                acknowledge.mutate(incident.id, {
                  onError: (err) => onError(errorMessage(err, "Could not acknowledge.")),
                });
              }}
            >
              Acknowledge
            </Button>
          )}
          {incident.status !== "resolved" && incident.status !== "dismissed" && (
            <>
              <Button
                variant="secondary"
                loading={dismiss.isPending}
                onClick={() => {
                  onError(null);
                  dismiss.mutate(
                    { incidentId: incident.id, note: note || undefined },
                    {
                      onError: (err) => onError(errorMessage(err, "Could not dismiss.")),
                      onSuccess: onClose,
                    },
                  );
                }}
              >
                Dismiss
              </Button>
              <Button
                loading={resolve.isPending}
                onClick={() => {
                  onError(null);
                  resolve.mutate(
                    { incidentId: incident.id, note: note || undefined },
                    {
                      onError: (err) => onError(errorMessage(err, "Could not resolve.")),
                      onSuccess: onClose,
                    },
                  );
                }}
              >
                <CheckCircle2 className="mr-1 h-4 w-4" /> Mark resolved
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-ws-faint">{label}</dt>
      <dd className="truncate text-sm text-ws-text" title={value}>
        {value}
      </dd>
    </div>
  );
}

function formatDetail(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return value.toLocaleString("en-KE", { maximumFractionDigits: 2 });
  if (typeof value === "string") return value;
  if (typeof value === "boolean") return value ? "yes" : "no";
  return JSON.stringify(value);
}
