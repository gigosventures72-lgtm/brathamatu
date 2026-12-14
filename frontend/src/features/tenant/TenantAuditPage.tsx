import { useState } from "react";
import { Alert, Button, EmptyState, PageHeader, PageLoader, Table } from "../../components/ui";
import { useCurrentUser, useTenantAuditLogs } from "../../lib/auth/hooks";
import { formatDateTime } from "../../lib/formatting";

export function TenantAuditPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const [action, setAction] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const query = useTenantAuditLogs(tenantId, { action, actor, from, to, page });

  const field =
    "mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm sm:w-56";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Activity log"
        description="Every recorded action in this business — who did what, when, and to which record."
      />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="audit-action" className="block text-xs font-medium text-gray-500">
            Action
          </label>
          <input
            id="audit-action"
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
            placeholder="e.g. pos.sale or stocktake"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="audit-actor" className="block text-xs font-medium text-gray-500">
            Actor
          </label>
          <input
            id="audit-actor"
            value={actor}
            onChange={(event) => {
              setActor(event.target.value);
              setPage(1);
            }}
            placeholder="User name"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="audit-from" className="block text-xs font-medium text-gray-500">
            From
          </label>
          <input
            id="audit-from"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(1);
            }}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="audit-to" className="block text-xs font-medium text-gray-500">
            To
          </label>
          <input
            id="audit-to"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(1);
            }}
            className={field}
          />
        </div>
        {(action || actor || from || to) && (
          <Button
            variant="secondary"
            onClick={() => {
              setAction("");
              setActor("");
              setFrom("");
              setTo("");
              setPage(1);
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {query.isError && <Alert kind="error">Could not load activity logs.</Alert>}
      {query.isLoading && <PageLoader label="Loading activity logs…" />}

      {query.data && (
        <>
          {query.data.logs.length === 0 ? (
            <EmptyState
              title="No activity yet"
              description="Actions appear here as your team sells, counts stock and changes settings."
            />
          ) : (
            <Table headers={["When", "Action", "Actor", "Subject", "Reason", "Request"]}>
              {query.data.logs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {log.created_at ? formatDateTime(log.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-900">{log.action}</td>
                  <td className="px-4 py-3 text-gray-600">{log.actor ?? "System"}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {log.subject_type
                      ? `${log.subject_type.split("\\").pop()} #${log.subject_id ?? "—"}`
                      : "—"}
                  </td>
                  <td className="max-w-56 truncate px-4 py-3 text-gray-500">{log.reason ?? "—"}</td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-500">
                    {log.request_id ?? "—"}
                  </td>
                </tr>
              ))}
            </Table>
          )}

          <div className="flex items-center justify-between text-sm text-gray-600">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} events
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
