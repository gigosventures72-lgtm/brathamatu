import { useMemo, useState } from "react";
import { Alert, Badge, Button, Field, Select } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import type { PosDiscountRequest } from "../../lib/api/pos";
import {
  useApprovePosDiscountRequest,
  useCancelPosDiscountRequest,
  useCreatePosDiscountRequest,
  usePosDiscountRequests,
  useRejectPosDiscountRequest,
} from "../../lib/pos/hooks";

export interface DiscountCartLine {
  variant_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  options: Array<{ id: string }>;
}

export interface AppliedDiscount {
  id: string;
  amount: number;
  scope: "sale" | "line";
  /** Optional for held orders saved before recalculation support. */
  discount_type?: "percentage" | "fixed";
  value?: number;
  variant_id?: string | null;
  label: string;
}

function money(value: number, currency = "KES"): string {
  return `${currency} ${value.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function isUsable(request: PosDiscountRequest): boolean {
  return (
    request.status === "approved" &&
    request.consumed_at === null &&
    (!request.expires_at || new Date(request.expires_at).getTime() > Date.now())
  );
}

function statusTone(status: string): "green" | "amber" | "red" | "gray" {
  if (status === "approved") return "green";
  if (status === "pending") return "amber";
  if (status === "rejected" || status === "expired") return "red";
  return "gray";
}

interface PosDiscountDialogProps {
  tenantId: string;
  terminalId: string;
  activityId?: string;
  cart: DiscountCartLine[];
  currency?: string;
  canApprove: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  applied: AppliedDiscount | null;
  onApply: (discount: AppliedDiscount) => void;
  onRemoveApplied: () => void;
  /** True when an approved discount is already awaiting its checkout. */
  allowanceExhausted?: boolean;
}

export function PosDiscountDialog({
  tenantId,
  terminalId,
  activityId,
  cart,
  currency = "KES",
  canApprove,
  open,
  onOpenChange,
  applied,
  onApply,
  onRemoveApplied,
  allowanceExhausted = false,
}: PosDiscountDialogProps) {
  const [scope, setScope] = useState<"sale" | "line">("sale");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [variantId, setVariantId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const requestsQuery = usePosDiscountRequests(tenantId, { terminal_id: terminalId }, open);
  const createRequest = useCreatePosDiscountRequest(tenantId);
  const approveRequest = useApprovePosDiscountRequest(tenantId);
  const rejectRequest = useRejectPosDiscountRequest(tenantId);
  const cancelRequest = useCancelPosDiscountRequest(tenantId);

  const lineOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const line of cart) {
      if (!seen.has(line.variant_id)) {
        seen.set(line.variant_id, line.product_name);
      }
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }));
  }, [cart]);

  const requests = requestsQuery.data ?? [];

  function submitRequest() {
    setError(null);
    setNotice(null);
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue <= 0) {
      setError("Enter a discount greater than zero.");
      return;
    }
    if (discountType === "percentage" && numericValue > 100) {
      setError("A percentage discount cannot exceed 100%.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Explain why this discount is being requested.");
      return;
    }
    if (scope === "line" && variantId === "") {
      setError("Select a product line for this discount.");
      return;
    }

    createRequest.mutate(
      {
        terminal_id: terminalId,
        activity_id: activityId || undefined,
        scope,
        discount_type: discountType,
        value: numericValue,
        reason: reason.trim(),
        variant_id: scope === "line" ? variantId : undefined,
        items: cart.map((line) => ({
          variant_id: line.variant_id,
          quantity: line.quantity,
          unit_price: line.unit_price,
          options: line.options.map((option) => option.id),
        })),
      },
      {
        onSuccess: (request) => {
          setValue("");
          setReason("");
          if (request.status === "approved") {
            setNotice(
              `Discount of ${money(request.approved_amount ?? request.discount_amount, currency)} approved. Apply it to this sale below.`,
            );
          } else {
            setNotice("Discount requested. It will appear below once a manager approves it.");
          }
        },
        onError: (err) =>
          setError(
            err instanceof ApiError ? err.message : "Could not submit the discount request.",
          ),
      },
    );
  }

  function applyRequest(request: PosDiscountRequest) {
    const amount = request.approved_amount ?? request.discount_amount;
    onApply({
      id: request.id,
      amount,
      scope: request.scope === "line" ? "line" : "sale",
      discount_type: request.discount_type === "percentage" ? "percentage" : "fixed",
      value: request.value,
      variant_id: request.variant_id,
      label:
        request.scope === "line"
          ? `Line discount on ${request.variant_name ?? "item"}`
          : "Sale discount",
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-ws-line bg-ws-surface text-ws-text">
        <DialogHeader>
          <DialogTitle>Discount</DialogTitle>
          <DialogDescription>
            Request a discount for this cart. Discounts above your authority need manager approval
            and expire 30 minutes after approval.
          </DialogDescription>
        </DialogHeader>

        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="info">{notice}</Alert>}
        {allowanceExhausted && (
          <Alert kind="info">
            A discount is already authorised for an open checkout. Complete that sale first, or wait for the approval to expire.
          </Alert>
        )}

        {applied && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm">
            <span>
              Applied: {applied.label} −{money(applied.amount, currency)}
            </span>
            <Button variant="secondary" onClick={onRemoveApplied}>
              Remove
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Discount applies to"
            name="discount_scope"
            value={scope}
            onChange={(event) => setScope(event.target.value as "sale" | "line")}
          >
            <option value="sale">Whole sale</option>
            <option value="line">Single product line</option>
          </Select>
          {scope === "line" && (
            <Select
              label="Product line"
              name="discount_variant"
              value={variantId}
              onChange={(event) => setVariantId(event.target.value)}
            >
              <option value="">Select a line…</option>
              {lineOptions.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.name}
                </option>
              ))}
            </Select>
          )}
          <Select
            label="Type"
            name="discount_type"
            value={discountType}
            onChange={(event) => setDiscountType(event.target.value as "percentage" | "fixed")}
          >
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed amount ({currency})</option>
          </Select>
          <Field
            label={discountType === "percentage" ? "Percentage" : "Amount"}
            name="discount_value"
            required
            type="number"
            min={0}
            step="0.01"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder={discountType === "percentage" ? "e.g. 10" : "e.g. 200"}
          />
        </div>
        <Field
          label="Reason"
          name="discount_reason"
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Why is this discount being given?"
        />

        <div className="flex justify-end">
          <Button
            onClick={submitRequest}
            loading={createRequest.isPending}
            disabled={cart.length === 0 || allowanceExhausted}
          >
            Request discount
          </Button>
        </div>

        <div className="space-y-2 border-t border-ws-line pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Discount requests</h3>
            <Button variant="secondary" onClick={() => void requestsQuery.refetch()}>
              Refresh
            </Button>
          </div>
          {requests.length === 0 && !requestsQuery.isLoading && (
            <p className="text-xs text-ws-muted">No discount requests on this terminal yet.</p>
          )}
          {requests.map((request) => (
            <div
              key={request.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ws-line px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(request.status)}>{request.status}</Badge>
                  <span className="font-medium">
                    {request.discount_type === "percentage"
                      ? `${request.value}%`
                      : money(request.value, currency)}{" "}
                    {request.scope === "line" ? "line" : "sale"} discount
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-ws-muted">
                  {request.requested_by ?? "Unknown"} · basis{" "}
                  {money(request.basis_amount, currency)}
                  {request.discount_amount !== request.basis_amount &&
                    ` · discount ${money(request.discount_amount, currency)}`}
                  {request.approved_amount !== null &&
                    ` · approved ${money(request.approved_amount, currency)}`}
                  {request.policy ? ` · ${request.policy}` : ""}
                  {request.rejection_reason ? ` · ${request.rejection_reason}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                {request.status === "pending" && canApprove && (
                  <>
                    <Button
                      variant="secondary"
                      loading={approveRequest.isPending}
                      onClick={() =>
                        approveRequest.mutate(request.id, {
                          // Approving applies the discount straight away and
                          // returns to the terminal with it on the checkout.
                          onSuccess: (approved) => applyRequest(approved),
                          onError: (err) =>
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : "Could not approve the discount.",
                            ),
                        })
                      }
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      loading={rejectRequest.isPending}
                      onClick={() =>
                        rejectRequest.mutate(
                          { requestId: request.id },
                          {
                            onError: (err) =>
                              setError(
                                err instanceof ApiError
                                  ? err.message
                                  : "Could not reject the discount.",
                              ),
                          },
                        )
                      }
                    >
                      Reject
                    </Button>
                  </>
                )}
                {isUsable(request) && (
                  <Button variant="secondary" onClick={() => applyRequest(request)}>
                    {applied?.id === request.id ? "Applied" : "Apply"}
                  </Button>
                )}
                {(request.status === "pending" || request.status === "approved") &&
                  request.consumed_at === null &&
                  !canApprove && (
                    <Button
                      variant="secondary"
                      loading={cancelRequest.isPending}
                      onClick={() =>
                        cancelRequest.mutate(request.id, {
                          onError: (err) =>
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : "Could not cancel the discount.",
                            ),
                        })
                      }
                    >
                      Cancel
                    </Button>
                  )}
              </div>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
