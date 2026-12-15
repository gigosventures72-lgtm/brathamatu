import { useState } from "react";
import { Alert, Badge, Button, Card, Field, Select, Table } from "../../components/ui";
import { Textarea } from "../../components/ui/textarea";
import { ApiError } from "../../lib/api/client";
import {
  useClosePosShift,
  usePosShiftReconciliation,
  usePosShifts,
  useReconcilePosShift,
} from "../../lib/pos/hooks";
import { useCurrentUser } from "../../lib/auth/hooks";

function money(value: number | null, currency = "KES"): string {
  if (value === null) return "—";
  return `${currency} ${value.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PosShiftsPanel({ tenantId }: { tenantId: string | undefined }) {
  const { data: user } = useCurrentUser();
  const closeShift = useClosePosShift(tenantId);
  const reconcileShift = useReconcilePosShift(tenantId);

  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [selectedShiftId, setSelectedShiftId] = useState("");
  const [actualCash, setActualCash] = useState("");
  const [varianceReason, setVarianceReason] = useState("");
  const [varianceExplanation, setVarianceExplanation] = useState("");
  const [error, setError] = useState<string | null>(null);

  const shiftsQuery = usePosShifts(tenantId, true, {
    status: statusFilter || undefined,
    page,
    per_page: 50,
  });

  const shifts = shiftsQuery.data?.shifts ?? [];
  const pagination = shiftsQuery.data?.pagination ?? {
    current_page: 1,
    per_page: 50,
    total: 0,
    last_page: 1,
  };

  const selectedShift = shifts.find((shift) => shift.id === selectedShiftId);
  const reconciliationQuery = usePosShiftReconciliation(
    tenantId,
    selectedShift?.status === "closed" || selectedShift?.status === "reconciled"
      ? selectedShift.id
      : null,
  );

  const previewVariance =
    selectedShift && actualCash !== ""
      ? Number(actualCash) - (selectedShift.expected_cash ?? 0)
      : null;
  const hasVariance = previewVariance !== null && Math.abs(previewVariance) > 0.01;
  const canCloseSelected = !selectedShift?.opened_by_id || selectedShift.opened_by_id === user?.id;

  function handleClose() {
    if (!selectedShift) return;
    if (hasVariance && (!varianceReason || !varianceExplanation.trim())) {
      setError("A cash difference was detected. Please provide a reason and explanation.");
      return;
    }
    setError(null);
    closeShift.mutate(
      {
        shiftId: selectedShift.id,
        input: {
          actual_cash: Number(actualCash || 0),
          variance_reason: varianceReason || undefined,
          variance_explanation: varianceExplanation.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setActualCash("");
          setVarianceReason("");
          setVarianceExplanation("");
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not close the shift."),
      },
    );
  }

  function handleReconcile() {
    if (!selectedShift) return;
    setError(null);
    reconcileShift.mutate(selectedShift.id, {
      onError: (err) =>
        setError(err instanceof ApiError ? err.message : "Could not reconcile the shift."),
    });
  }

  return (
    <div className="space-y-6">
      {error && <Alert kind="error">{error}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <Card
            title={`Shifts (${pagination.total})`}
            actions={
              <Select
                label=""
                aria-label="Filter shifts"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setPage(1);
                }}
                className="w-40"
              >
                <option value="">All statuses</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="reconciled">Reconciled</option>
              </Select>
            }
          >
            {shifts.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">
                No shifts for this filter. Open a shift from the POS terminal.
              </p>
            ) : (
              <Table
                headers={[
                  "Terminal",
                  "Status",
                  "Opened",
                  "Float",
                  "Expected",
                  "Actual",
                  "Variance",
                ]}
              >
                {shifts.map((shift) => (
                  <tr
                    key={shift.id}
                    onClick={() => setSelectedShiftId(shift.id)}
                    className={`cursor-pointer hover:bg-gray-50 ${
                      selectedShiftId === shift.id ? "bg-brand-50" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{shift.terminal_name ?? "—"}</div>
                      <div className="text-xs text-gray-500">{shift.opened_by ?? "—"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          shift.status === "open"
                            ? "green"
                            : shift.status === "closed"
                              ? "amber"
                              : "gray"
                        }
                      >
                        {shift.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {shift.opened_at ? new Date(shift.opened_at).toLocaleString("en-KE") : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{money(shift.opening_float)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{money(shift.expected_cash)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{money(shift.actual_cash)}</td>
                    <td className="px-4 py-3 font-mono text-xs">{money(shift.cash_variance)}</td>
                  </tr>
                ))}
              </Table>
            )}
            {pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  shifts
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
        </div>

        <div className="space-y-6 lg:col-span-4">
          <Card title="Shift actions">
            {!selectedShift ? (
              <p className="py-6 text-center text-sm text-gray-500">
                Select a shift to close, reconcile, or review its cash position.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="text-sm">
                  <p className="font-medium text-gray-900">{selectedShift.terminal_name}</p>
                  <p className="text-gray-500">
                    {selectedShift.status} · float {money(selectedShift.opening_float)} · cash sales{" "}
                    {money(selectedShift.total_cash_sales)}
                  </p>
                </div>

                {selectedShift.status === "open" && !canCloseSelected && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    This shift was opened by {selectedShift.opened_by ?? "another cashier"} — only
                    they can close it.
                  </p>
                )}

                {selectedShift.status === "open" && canCloseSelected && (
                  <div className="space-y-3 border-t border-gray-100 pt-4">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-500">Expected cash</span>
                      <span className="font-mono">{money(selectedShift.expected_cash)}</span>
                    </div>
                    <Field
                      label="Counted cash"
                      type="number"
                      min={0}
                      step="0.01"
                      value={actualCash}
                      onChange={(event) => setActualCash(event.target.value)}
                      hint="Enter the physical cash in the drawer."
                    />
                    {previewVariance !== null && (
                      <p
                        className={`text-sm font-medium ${
                          hasVariance ? "text-amber-600" : "text-emerald-600"
                        }`}
                      >
                        {hasVariance
                          ? `Variance ${money(previewVariance)} (${previewVariance > 0 ? "overage" : "shortage"}) — a reason and explanation are required.`
                          : "No variance — counted cash matches expected."}
                      </p>
                    )}
                    {hasVariance && (
                      <>
                        <Select
                          label="Reason"
                          value={varianceReason}
                          onChange={(event) => setVarianceReason(event.target.value)}
                          required
                        >
                          <option value="">Select a reason…</option>
                          <option value="float_error">Float / change error</option>
                          <option value="miscount">Miscounted cash</option>
                          <option value="unrecorded_sale">Unrecorded sale</option>
                          <option value="unrecorded_expense">Unrecorded expense</option>
                          <option value="wrong_payment_recorded">Wrong payment recorded</option>
                          <option value="theft_suspected">Suspected theft / loss</option>
                          <option value="other">Other</option>
                        </Select>
                        <Field label="Explanation" required>
                          <Textarea
                            value={varianceExplanation}
                            onChange={(event) => setVarianceExplanation(event.target.value)}
                            rows={3}
                            placeholder="Explain what caused the difference…"
                          />
                        </Field>
                      </>
                    )}
                    <Button onClick={handleClose} loading={closeShift.isPending}>
                      Close shift
                    </Button>
                  </div>
                )}

                {selectedShift.status === "closed" && (
                  <div className="space-y-3 border-t border-gray-100 pt-4">
                    <p className="text-sm text-gray-600">
                      Variance {money(selectedShift.cash_variance)} — reconcile to lock the shift.
                    </p>
                    <Button onClick={handleReconcile} loading={reconcileShift.isPending}>
                      Reconcile shift
                    </Button>
                  </div>
                )}

                {selectedShift.status !== "open" && (
                  <div className="space-y-2 border-t border-gray-100 pt-4 text-sm">
                    {reconciliationQuery.isLoading ? (
                      <p className="text-gray-500">Loading reconciliation…</p>
                    ) : reconciliationQuery.data ? (
                      <>
                        <div className="flex justify-between">
                          <span className="text-gray-500">Transactions</span>
                          <span>{reconciliationQuery.data.transaction_count}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-500">Cash sales</span>
                          <span>{money(reconciliationQuery.data.cash_sales)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-500">Card sales</span>
                          <span>{money(reconciliationQuery.data.card_sales)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-gray-500">M-Pesa sales</span>
                          <span>{money(reconciliationQuery.data.mpesa_sales)}</span>
                        </div>
                        {(reconciliationQuery.data.cash_collections ?? 0) > 0 ||
                        (reconciliationQuery.data.card_collections ?? 0) > 0 ||
                        (reconciliationQuery.data.mpesa_collections ?? 0) > 0 ? (
                          <div className="space-y-2 border-t border-gray-100 pt-2">
                            <p className="text-xs font-medium uppercase tracking-wide text-gray-400">
                              Credit collections
                            </p>
                            <div className="flex justify-between">
                              <span className="text-gray-500">Cash collections</span>
                              <span>{money(reconciliationQuery.data.cash_collections ?? 0)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-gray-500">Card collections</span>
                              <span>{money(reconciliationQuery.data.card_collections ?? 0)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-gray-500">M-Pesa collections</span>
                              <span>{money(reconciliationQuery.data.mpesa_collections ?? 0)}</span>
                            </div>
                          </div>
                        ) : null}
                        <div className="flex justify-between font-medium">
                          <span>Total sales</span>
                          <span>{money(reconciliationQuery.data.total_sales)}</span>
                        </div>
                      </>
                    ) : (
                      <p className="text-gray-500">No reconciliation recorded.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
