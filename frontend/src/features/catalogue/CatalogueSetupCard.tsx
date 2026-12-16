import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, FileSpreadsheet, Sparkles, UploadCloud, XCircle } from "lucide-react";
import { Alert, Badge, Button, Field, Select } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { api, ApiError } from "../../lib/api/client";
import {
  acceptCatalogueSetupQuote,
  cancelCatalogueSetupRequest,
  catalogueSetupDocumentPath,
  fetchCatalogueSetupRequests,
  submitCatalogueSetupPayment,
  submitCatalogueSetupRequest,
  type CatalogueSetupRequest,
} from "../../lib/api/catalogueSetup";
import { formatDate, formatKes } from "../../lib/formatting";

const TERMINAL_STATUSES = ["completed", "rejected", "cancelled"];

const STATUS_META: Record<
  string,
  { label: string; tone: "gray" | "green" | "red" | "amber" | "blue" }
> = {
  submitted: { label: "Submitted — awaiting review", tone: "amber" },
  quoted: { label: "Quote ready", tone: "blue" },
  awaiting_payment: { label: "Awaiting payment", tone: "amber" },
  payment_submitted: { label: "Payment under review", tone: "blue" },
  paid: { label: "Paid — queued", tone: "blue" },
  in_progress: { label: "Setup in progress", tone: "blue" },
  completed: { label: "Completed", tone: "green" },
  rejected: { label: "Declined", tone: "red" },
  cancelled: { label: "Cancelled", tone: "gray" },
};

const ACCEPTED_FILE_TYPES = ".csv,.txt,.xlsx,.xls,.pdf,.jpg,.jpeg,.png,.webp";

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0]?.[0];
    return first ?? error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The request could not be completed. Try again.";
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

function formatSize(bytes?: number | null): string {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CatalogueSetupCard({
  tenantId,
  canRequest,
  canAccept,
  canPay,
}: {
  tenantId: string;
  canRequest: boolean;
  canAccept: boolean;
  canPay: boolean;
}) {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [estimatedItems, setEstimatedItems] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [payMethod, setPayMethod] = useState<"mpesa" | "card" | "bank" | "manual">("mpesa");
  const [payReference, setPayReference] = useState("");
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const queryKey = ["tenants", tenantId, "catalogue-setup-requests"] as const;
  const requests = useQuery({
    queryKey,
    queryFn: () => fetchCatalogueSetupRequests(tenantId),
    retry: false,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const submit = useMutation({
    mutationFn: () =>
      submitCatalogueSetupRequest(tenantId, {
        estimated_items: estimatedItems ? Number(estimatedItems) : undefined,
        notes: notes || undefined,
        files,
      }),
    onSuccess: () => {
      setDialogOpen(false);
      setEstimatedItems("");
      setNotes("");
      setFiles([]);
      if (fileInput.current) fileInput.current.value = "";
      setNotice("Request submitted — our team will review your documents and send a quote.");
      setError(null);
      void invalidate();
    },
    onError: (err) => setError(describeError(err)),
  });

  const act = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: "accept" | "pay" | "cancel" }) => {
      if (kind === "accept") return acceptCatalogueSetupQuote(tenantId, id);
      if (kind === "pay")
        return submitCatalogueSetupPayment(tenantId, id, {
          method: payMethod,
          reference: payReference || undefined,
        });
      return cancelCatalogueSetupRequest(tenantId, id);
    },
    onSuccess: (_result, variables) => {
      setConfirmCancel(null);
      setNotice(
        variables.kind === "accept"
          ? "Quote accepted — submit your payment to start the setup."
          : variables.kind === "pay"
            ? "Payment details submitted — we will confirm receipt shortly."
            : "Request cancelled.",
      );
      setError(null);
      void invalidate();
    },
    onError: (err) => setError(describeError(err)),
  });

  async function downloadDocument(
    request: CatalogueSetupRequest,
    documentId: string,
    name: string,
  ) {
    setDownloading(documentId);
    setError(null);
    try {
      const blob = await api.download(catalogueSetupDocumentPath(tenantId, request.id, documentId));
      downloadBlob(blob, name);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloading(null);
    }
  }

  const active = (requests.data ?? []).find((r) => !TERMINAL_STATUSES.includes(r.status));

  if (requests.isLoading) return null;

  const hasNotices = Boolean(notice || error);

  return (
    <section className="ws-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-ws-gold/10 text-ws-gold">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-ws-text">Automatic catalogue setup</h2>
            <p className="truncate text-xs text-ws-muted">
              {active
                ? "We are building your catalogue — track progress below."
                : "Send us price lists, books or photos — we set up your catalogue for you."}
            </p>
          </div>
        </div>
        {!active && canRequest && (
          <Button className="px-3 py-1.5 text-xs" onClick={() => setDialogOpen(true)}>
            Request setup
          </Button>
        )}
      </div>

      {(hasNotices || active) && (
        <div className="mt-3 space-y-3 border-t border-ws-line pt-3">
          {notice ? <Alert kind="success">{notice}</Alert> : null}
          {error ? <Alert kind="error">{error}</Alert> : null}

          {active && (
            <SetupRequestStatus
              request={active}
              canAccept={canAccept}
              canPay={canPay}
              canCancel={canRequest}
              payMethod={payMethod}
              payReference={payReference}
              onPayMethod={setPayMethod}
              onPayReference={setPayReference}
              onAction={(kind) => act.mutate({ id: active.id, kind })}
              onCancelRequest={() => setConfirmCancel(active.id)}
              onDownload={(documentId, name) => void downloadDocument(active, documentId, name)}
              downloading={downloading}
              busy={act.isPending}
            />
          )}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request automatic catalogue setup</DialogTitle>
            <DialogDescription>
              Tell us roughly how many items you sell and attach your product lists — Excel, CSV,
              PDF, photos of books or shelves. We review everything and send you a quote.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Field
              label="Estimated number of items"
              name="estimated_items"
              type="number"
              min={1}
              placeholder="e.g. 350"
              value={estimatedItems}
              onChange={(event) => setEstimatedItems(event.target.value)}
              hint="Used to estimate the setup time in your quote."
            />
            <Field label="Notes for our team" name="setup_notes">
              <textarea
                id="setup_notes"
                rows={3}
                maxLength={2000}
                placeholder="Anything we should know — brands, units, varieties…"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="block w-full rounded-xl border border-ws-line-strong bg-ws-sunken px-3.5 py-2.5 text-sm text-ws-text shadow-[inset_0_1px_2px_oklch(0.2_0.02_168/0.06)] transition-colors placeholder:text-ws-faint hover:border-ws-line-strong focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
              />
            </Field>
            <Field label="Documents" name="setup_files" hint="Up to 10 files, 20 MB each.">
              <input
                ref={fileInput}
                id="setup_files"
                type="file"
                multiple
                accept={ACCEPTED_FILE_TYPES}
                onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
                className="block w-full rounded-xl border border-ws-line-strong bg-ws-sunken px-3.5 py-2.5 text-sm text-ws-text file:mr-3 file:rounded-lg file:border-0 file:bg-ws-raised file:px-3 file:py-1.5 file:text-xs file:font-medium"
              />
            </Field>
            {files.length > 0 && (
              <ul className="space-y-1 text-xs text-ws-muted">
                {files.map((file) => (
                  <li key={`${file.name}-${file.size}`} className="flex items-center gap-2">
                    <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                    {file.name} <span className="text-ws-faint">({formatSize(file.size)})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={submit.isPending || files.length > 10}
              onClick={() => submit.mutate()}
            >
              {submit.isPending ? "Submitting…" : "Submit request"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmCancel !== null}
        onOpenChange={(open) => !open && setConfirmCancel(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this setup request?</DialogTitle>
            <DialogDescription>
              The request will be withdrawn. You can submit a new one later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmCancel(null)}>
              Keep request
            </Button>
            <Button
              variant="danger"
              disabled={act.isPending}
              onClick={() => confirmCancel && act.mutate({ id: confirmCancel, kind: "cancel" })}
            >
              Cancel request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function SetupRequestStatus({
  request,
  canAccept,
  canPay,
  canCancel,
  payMethod,
  payReference,
  onPayMethod,
  onPayReference,
  onAction,
  onCancelRequest,
  onDownload,
  downloading,
  busy,
}: {
  request: CatalogueSetupRequest;
  canAccept: boolean;
  canPay: boolean;
  canCancel: boolean;
  payMethod: "mpesa" | "card" | "bank" | "manual";
  payReference: string;
  onPayMethod: (value: "mpesa" | "card" | "bank" | "manual") => void;
  onPayReference: (value: string) => void;
  onAction: (kind: "accept" | "pay" | "cancel") => void;
  onCancelRequest: () => void;
  onDownload: (documentId: string, name: string) => void;
  downloading: string | null;
  busy: boolean;
}) {
  const meta = STATUS_META[request.status] ?? { label: request.status, tone: "gray" as const };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={meta.tone}>{meta.label}</Badge>
        <span className="text-xs text-ws-faint">
          Requested {request.created_at ? formatDate(request.created_at) : "—"}
          {request.requested_by ? ` by ${request.requested_by}` : ""}
        </span>
      </div>

      {request.status === "quoted" && (
        <div className="rounded-xl border border-ws-line bg-ws-raised/60 p-4">
          <p className="text-sm font-semibold text-ws-text">Your quote is ready</p>
          <p className="mt-1 text-sm text-ws-muted">
            {request.quoted_price != null && (
              <>
                Setup fee:{" "}
                <strong className="text-ws-text">{formatKes(request.quoted_price)}</strong>
                {" · "}
              </>
            )}
            Estimated setup time:{" "}
            <strong className="text-ws-text">{request.quoted_setup_hours ?? "—"}h</strong>
          </p>
          {request.quote_note && <p className="mt-2 text-sm text-ws-muted">{request.quote_note}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {canAccept && (
              <Button disabled={busy} onClick={() => onAction("accept")}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Accept quote
              </Button>
            )}
            {canCancel && (
              <Button variant="secondary" disabled={busy} onClick={onCancelRequest}>
                Decline
              </Button>
            )}
          </div>
        </div>
      )}

      {request.status === "awaiting_payment" && (
        <div className="rounded-xl border border-ws-line bg-ws-raised/60 p-4">
          <p className="text-sm font-semibold text-ws-text">Complete your payment</p>
          <p className="mt-1 text-sm text-ws-muted">
            Quote: {request.quoted_price != null ? formatKes(request.quoted_price) : "—"} ·
            Estimated {request.quoted_setup_hours ?? "—"}h setup. Pay via M-Pesa, card, bank
            transfer or manual deposit, then submit your payment reference below.
          </p>
          {canPay ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-[160px_1fr_auto]">
              <Select
                label="Payment method"
                name="pay_method"
                value={payMethod}
                onChange={(event) =>
                  onPayMethod(event.target.value as "mpesa" | "card" | "bank" | "manual")
                }
              >
                <option value="mpesa">M-Pesa</option>
                <option value="card">Card</option>
                <option value="bank">Bank transfer</option>
                <option value="manual">Manual / cash</option>
              </Select>
              <Field
                label="Payment reference"
                name="pay_reference"
                placeholder="e.g. M-Pesa code or transaction ref"
                value={payReference}
                onChange={(event) => onPayReference(event.target.value)}
              />
              <div className="flex items-end">
                <Button disabled={busy} onClick={() => onAction("pay")}>
                  Submit payment
                </Button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-ws-faint">
              A user with payment permissions must submit the payment details.
            </p>
          )}
          {canCancel && (
            <Button variant="ghost" className="mt-2" disabled={busy} onClick={onCancelRequest}>
              Cancel request
            </Button>
          )}
        </div>
      )}

      {request.status === "payment_submitted" && (
        <Alert kind="info">
          Your payment reference{" "}
          {request.payment_reference ? <code>{request.payment_reference}</code> : ""} is being
          verified. We will start your catalogue setup once it is confirmed.
        </Alert>
      )}

      {(request.status === "paid" || request.status === "in_progress") && (
        <Alert kind="info">
          <span className="inline-flex items-center gap-2">
            {request.status === "in_progress" ? (
              <Clock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            )}
            {request.status === "paid"
              ? "Payment confirmed — your catalogue setup is queued."
              : `Setup is in progress${request.quoted_setup_hours ? ` — estimated ${request.quoted_setup_hours}h total` : ""}. We will notify you when it is complete.`}
          </span>
        </Alert>
      )}

      {request.status === "submitted" && (
        <Alert kind="info">
          Your request and documents are with our team. We will send a quote with a price and
          estimated setup time shortly.
        </Alert>
      )}

      {request.documents.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-ws-faint">
            Uploaded documents
          </p>
          <ul className="space-y-1">
            {request.documents.map((doc) => (
              <li key={doc.id}>
                <button
                  type="button"
                  disabled={downloading === doc.id}
                  onClick={() => onDownload(doc.id, doc.name)}
                  className="inline-flex items-center gap-1.5 text-sm text-ws-text underline-offset-2 hover:text-ws-info hover:underline disabled:opacity-60"
                >
                  <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                  {doc.name}
                  {doc.size ? (
                    <span className="text-xs text-ws-faint">({formatSize(doc.size)})</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {request.rejection_reason && (
        <Alert kind="error">
          <span className="inline-flex items-center gap-2">
            <XCircle className="h-4 w-4" aria-hidden="true" />
            {request.rejection_reason}
          </span>
        </Alert>
      )}
    </div>
  );
}
