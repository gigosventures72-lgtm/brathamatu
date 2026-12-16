import { useRouteSearch } from "../../lib/router-search";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Badge,
  Button,
  Card,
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
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { api, ApiError } from "../../lib/api/client";
import type { CatalogueSetupRequest } from "../../lib/api/catalogueSetup";
import { CATALOGUE_SETUP_STATUSES } from "../../lib/api/catalogueSetup";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDate, formatKes } from "../../lib/formatting";
import {
  usePlatformCatalogueSetupAction,
  usePlatformCatalogueSetupRequests,
} from "../../lib/platformAdmin/hooks";

const STATUS_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  submitted: "amber",
  quoted: "blue",
  awaiting_payment: "amber",
  payment_submitted: "blue",
  paid: "blue",
  in_progress: "blue",
  completed: "green",
  rejected: "red",
  cancelled: "gray",
};

const STATUS_LABELS: Record<string, string> = {
  submitted: "Submitted",
  quoted: "Quoted",
  awaiting_payment: "Awaiting payment",
  payment_submitted: "Payment submitted",
  paid: "Paid",
  in_progress: "In progress",
  completed: "Completed",
  rejected: "Rejected",
  cancelled: "Cancelled",
};

const ACTIVE_STATUSES = [
  "submitted",
  "quoted",
  "awaiting_payment",
  "payment_submitted",
  "paid",
  "in_progress",
];

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0]?.[0];
    return first ?? error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The action could not be completed. Try again.";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PlatformCatalogueSetupRequestsPage() {
  const { data: user } = useCurrentUser();
  const canManage = user?.permissions.includes("tenant.update") ?? false;

  const searchParams = useRouteSearch();
  const urlStatus = typeof searchParams.status === "string" ? searchParams.status : "";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(urlStatus);
  const [page, setPage] = useState(1);
  const query = usePlatformCatalogueSetupRequests({ search, status, page });

  useEffect(() => {
    setStatus(urlStatus);
    setPage(1);
  }, [urlStatus]);
  const action = usePlatformCatalogueSetupAction();
  const queryClient = useQueryClient();

  const [selected, setSelected] = useState<CatalogueSetupRequest | null>(null);
  const [quoteFor, setQuoteFor] = useState<CatalogueSetupRequest | null>(null);
  const [rejectFor, setRejectFor] = useState<CatalogueSetupRequest | null>(null);
  const [quotePrice, setQuotePrice] = useState("");
  const [quoteHours, setQuoteHours] = useState("");
  const [quoteNote, setQuoteNote] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const requests = query.data?.requests ?? [];
  const activeCount = requests.filter((r) => ACTIVE_STATUSES.includes(r.status)).length;
  const awaitingCount = requests.filter(
    (r) => r.status === "submitted" || r.status === "payment_submitted",
  ).length;

  function refresh() {
    void queryClient.invalidateQueries({
      queryKey: ["platform-admin", "catalogue-setup-requests"],
    });
  }

  function runAction(request: CatalogueSetupRequest, kind: "mark-paid" | "start" | "complete") {
    setError(null);
    action.mutate(
      { uuid: request.id, action: kind },
      {
        onSuccess: () => {
          setSelected((current) => (current?.id === request.id ? null : current));
          refresh();
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  function submitQuote() {
    if (!quoteFor) return;
    setError(null);
    action.mutate(
      {
        uuid: quoteFor.id,
        action: "quote",
        body: {
          price: Number(quotePrice),
          setup_hours: Number(quoteHours),
          note: quoteNote || undefined,
        },
      },
      {
        onSuccess: () => {
          setQuoteFor(null);
          setQuotePrice("");
          setQuoteHours("");
          setQuoteNote("");
          refresh();
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  function submitReject() {
    if (!rejectFor) return;
    setError(null);
    action.mutate(
      { uuid: rejectFor.id, action: "reject", body: { reason: rejectReason || undefined } },
      {
        onSuccess: () => {
          setRejectFor(null);
          setRejectReason("");
          refresh();
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  async function downloadDocument(
    request: CatalogueSetupRequest,
    documentId: string,
    name: string,
  ) {
    setDownloading(documentId);
    setError(null);
    try {
      const blob = await api.download(
        `/platform/catalogue-setup-requests/${request.id}/documents/${documentId}/download`,
      );
      downloadBlob(blob, name);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Catalogue setup requests"
        description="Tenants request automatic catalogue setup with their documents. Review, quote a price and setup time, then track payment and completion."
      />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="On this page" value={requests.length} to="/platform/catalogue-setup" />
        <StatCard
          label="Active"
          value={activeCount}
          to="/platform/catalogue-setup?status=submitted,quoted,awaiting_payment,payment_submitted,paid,in_progress"
        />
        <StatCard
          label="Needs attention"
          value={awaitingCount}
          to="/platform/catalogue-setup?status=submitted,payment_submitted"
        />
        <StatCard
          label="Total"
          value={query.data?.pagination.total ?? 0}
          to="/platform/catalogue-setup"
        />
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        <div>
          <label htmlFor="setup-search" className="block text-xs font-medium text-gray-500">
            Search
          </label>
          <input
            id="setup-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Tenant or requester name"
            className="mt-1 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="setup-status" className="block text-xs font-medium text-gray-500">
            Status
          </label>
          <select
            id="setup-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            {CATALOGUE_SETUP_STATUSES.map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value] ?? value}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {action.isError && !error && <Alert kind="error">Could not complete the action.</Alert>}
      {query.isError && <Alert kind="error">Could not load setup requests.</Alert>}
      {query.isLoading && <PageLoader label="Loading requests…" />}

      {query.data && (
        <>
          <Table headers={["Tenant", "Requested by", "Items", "Status", "Submitted", "Actions"]}>
            {requests.map((request) => (
              <tr key={request.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium text-gray-900">{request.tenant ?? "—"}</td>
                <td className="px-4 py-3 text-gray-600">{request.requested_by ?? "—"}</td>
                <td className="px-4 py-3 text-gray-600">
                  {request.estimated_items != null ? request.estimated_items.toLocaleString() : "—"}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[request.status] ?? "gray"}>
                    {STATUS_LABELS[request.status] ?? request.status}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-gray-500">
                  {request.created_at ? formatDate(request.created_at) : "—"}
                </td>
                <td className="px-4 py-3">
                  <Button variant="secondary" onClick={() => setSelected(request)}>
                    Open
                  </Button>
                </td>
              </tr>
            ))}
          </Table>

          {requests.length === 0 && (
            <Alert kind="info">No catalogue setup requests match the current filters.</Alert>
          )}

          <div className="flex items-center justify-between text-sm text-gray-600">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} requests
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

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>Catalogue setup — {selected.tenant ?? "Request"}</DialogTitle>
                <DialogDescription>
                  Submitted {selected.created_at ? formatDate(selected.created_at) : "—"} by{" "}
                  {selected.requested_by ?? "—"}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS_TONES[selected.status] ?? "gray"}>
                    {STATUS_LABELS[selected.status] ?? selected.status}
                  </Badge>
                  {selected.estimated_items != null && (
                    <span className="text-sm text-gray-500">
                      ~{selected.estimated_items.toLocaleString()} items
                    </span>
                  )}
                </div>

                {selected.notes && (
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
                      Notes
                    </p>
                    <p className="mt-1 text-sm text-gray-700">{selected.notes}</p>
                  </div>
                )}

                {(selected.quoted_price != null || selected.quoted_setup_hours != null) && (
                  <Card title="Quote" description={selected.quote_note ?? undefined}>
                    <p className="text-sm text-gray-700">
                      {selected.quoted_price != null && (
                        <>
                          Price: <strong>{formatKes(selected.quoted_price)}</strong>
                        </>
                      )}
                      {selected.quoted_setup_hours != null && (
                        <>
                          {" "}
                          · Estimated setup: <strong>{selected.quoted_setup_hours}h</strong>
                        </>
                      )}
                    </p>
                    {selected.quote_issued_at && (
                      <p className="mt-1 text-xs text-gray-400">
                        Issued {formatDate(selected.quote_issued_at)}
                      </p>
                    )}
                  </Card>
                )}

                {selected.payment_method && (
                  <p className="text-sm text-gray-600">
                    Payment: {selected.payment_method}
                    {selected.payment_reference ? ` · ref ${selected.payment_reference}` : ""}
                    {selected.paid_at ? ` · paid ${formatDate(selected.paid_at)}` : ""}
                  </p>
                )}

                {selected.rejection_reason && (
                  <Alert kind="error">Declined: {selected.rejection_reason}</Alert>
                )}

                {selected.documents.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">
                      Documents ({selected.documents.length})
                    </p>
                    <ul className="space-y-1">
                      {selected.documents.map((doc) => (
                        <li key={doc.id}>
                          <button
                            type="button"
                            disabled={downloading === doc.id}
                            onClick={() => void downloadDocument(selected, doc.id, doc.name)}
                            className="text-sm text-brand-700 underline-offset-2 hover:underline disabled:opacity-60"
                          >
                            {doc.name}
                            {doc.size
                              ? ` (${Math.max(1, Math.round((doc.size ?? 0) / 1024))} KB)`
                              : ""}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {canManage && ACTIVE_STATUSES.includes(selected.status) && (
                  <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-4">
                    {selected.status === "submitted" && (
                      <Button onClick={() => setQuoteFor(selected)}>Issue quote</Button>
                    )}
                    {(selected.status === "payment_submitted" ||
                      selected.status === "awaiting_payment") && (
                      <Button
                        disabled={action.isPending}
                        onClick={() => runAction(selected, "mark-paid")}
                      >
                        Mark as paid
                      </Button>
                    )}
                    {selected.status === "paid" && (
                      <Button
                        disabled={action.isPending}
                        onClick={() => runAction(selected, "start")}
                      >
                        Start setup
                      </Button>
                    )}
                    {selected.status === "in_progress" && (
                      <Button
                        disabled={action.isPending}
                        onClick={() => runAction(selected, "complete")}
                      >
                        Mark complete
                      </Button>
                    )}
                    {["submitted", "quoted", "awaiting_payment", "payment_submitted"].includes(
                      selected.status,
                    ) && (
                      <Button variant="secondary" onClick={() => setRejectFor(selected)}>
                        Reject
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={quoteFor !== null} onOpenChange={(open) => !open && setQuoteFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue quote — {quoteFor?.tenant ?? ""}</DialogTitle>
            <DialogDescription>
              Set the setup fee and the estimated time needed to build this catalogue. Base the
              estimate on the number of items the tenant reported.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Price (KES)"
                name="quote_price"
                type="number"
                min={0}
                required
                value={quotePrice}
                onChange={(event) => setQuotePrice(event.target.value)}
              />
              <Field
                label="Estimated setup (hours)"
                name="quote_hours"
                type="number"
                min={1}
                required
                value={quoteHours}
                onChange={(event) => setQuoteHours(event.target.value)}
              />
            </div>
            <Field label="Note to tenant (optional)" name="quote_note">
              <textarea
                id="quote_note"
                rows={3}
                maxLength={1000}
                value={quoteNote}
                onChange={(event) => setQuoteNote(event.target.value)}
                className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setQuoteFor(null)}>
              Cancel
            </Button>
            <Button disabled={action.isPending || !quotePrice || !quoteHours} onClick={submitQuote}>
              Send quote
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rejectFor !== null} onOpenChange={(open) => !open && setRejectFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject request — {rejectFor?.tenant ?? ""}</DialogTitle>
            <DialogDescription>
              The tenant will be notified and can submit a new request later.
            </DialogDescription>
          </DialogHeader>
          <Field label="Reason (optional)" name="reject_reason">
            <textarea
              id="reject_reason"
              rows={3}
              maxLength={500}
              value={rejectReason}
              onChange={(event) => setRejectReason(event.target.value)}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejectFor(null)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={action.isPending} onClick={submitReject}>
              Reject request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
