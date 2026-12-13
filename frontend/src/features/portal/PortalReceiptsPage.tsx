import { useState } from "react";
import { Receipt } from "lucide-react";
import { Alert, Badge, Button, Card, EmptyState, PageLoader, Table } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import type { PortalReceipt } from "../../lib/api/portal";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import { usePortalReceipts } from "../../lib/portal/hooks";
import { PortalLayout } from "./PortalLayout";

function statusTone(status: string): "gray" | "green" | "red" | "amber" | "blue" {
  if (["completed", "received", "paid"].includes(status)) return "green";
  if (["partially_returned", "partially_paid", "partial", "ordered"].includes(status))
    return "amber";
  if (["returned", "cancelled", "void"].includes(status)) return "red";
  if (["pending", "draft"].includes(status)) return "blue";
  return "gray";
}

export function PortalReceiptsPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const receipts = usePortalReceipts(tenantId);
  const [openReceipt, setOpenReceipt] = useState<PortalReceipt | null>(null);

  const data = receipts.data;

  return (
    <PortalLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">Receipts & records</h1>
          <p className="mt-1 text-sm text-ws-muted">
            {data
              ? `Your ${data.type === "customer" ? "sale receipts and payments" : "purchase orders and deliveries"} from ${data.tenant.name}.`
              : "Your receipts and records from the business."}
          </p>
        </div>

        {receipts.isLoading ? (
          <PageLoader label="Loading receipts…" />
        ) : receipts.isError ? (
          <Alert kind="error">Could not load your receipts.</Alert>
        ) : !data || data.receipts.length === 0 ? (
          <Card title="Receipts" icon={<Receipt />}>
            <EmptyState
              title="No receipts yet"
              description={
                data?.type === "customer"
                  ? "Sale receipts and payment records will appear here."
                  : "Purchase orders and delivery records will appear here."
              }
            />
          </Card>
        ) : (
          <Card
            title={data.type === "customer" ? "Sale receipts" : "Purchase orders"}
            icon={<Receipt />}
          >
            <Table
              headers={[
                "Reference",
                "Date",
                "Description",
                "Total",
                "Status",
                ...(data.type === "customer" ? ["Payments"] : ["Subtotal", "Tax"]),
                "",
              ]}
            >
              {data.receipts.map((receipt) => (
                <tr key={`${receipt.kind}-${receipt.id}`} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 font-medium text-ws-text">{receipt.reference}</td>
                  <td className="px-4 py-3 text-ws-muted">
                    {receipt.date ? formatDateTime(receipt.date) : "—"}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">{receipt.description}</td>
                  <td className="px-4 py-3 font-medium text-ws-text">
                    {formatMoney(receipt.total, receipt.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(receipt.status)}>{receipt.status}</Badge>
                  </td>
                  {data.type === "customer" ? (
                    <td className="px-4 py-3 text-ws-muted">
                      {receipt.payments.length > 0
                        ? receipt.payments
                            .map((payment) => formatMoney(payment.amount, receipt.currency))
                            .join(" + ")
                        : "—"}
                    </td>
                  ) : (
                    <>
                      <td className="px-4 py-3 text-ws-muted">
                        {formatMoney(receipt.subtotal ?? 0, receipt.currency)}
                      </td>
                      <td className="px-4 py-3 text-ws-muted">
                        {formatMoney(receipt.tax ?? 0, receipt.currency)}
                      </td>
                    </>
                  )}
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => setOpenReceipt(receipt)}
                    >
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
      </div>

      <Dialog open={openReceipt !== null} onOpenChange={(next) => !next && setOpenReceipt(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {openReceipt?.kind === "sale" ? "Sale receipt" : "Purchase order"}{" "}
              {openReceipt?.reference}
            </DialogTitle>
            <DialogDescription>
              {openReceipt?.date ? formatDateTime(openReceipt.date) : ""}
              {openReceipt?.order_reference ? ` · Order ${openReceipt.order_reference}` : ""}
            </DialogDescription>
          </DialogHeader>
          {openReceipt && (
            <>
              {openReceipt.notes ? (
                <p className="text-sm text-ws-muted">{openReceipt.notes}</p>
              ) : null}
              <Table headers={["Item", "Qty", "Unit", "Unit price", "Total"]}>
                {openReceipt.items.map((item, index) => (
                  <tr key={`${item.name}-${index}`}>
                    <td className="px-3 py-2 text-sm text-ws-text">
                      {item.name}
                      {item.sku ? <span className="text-ws-faint"> · {item.sku}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-sm">{item.quantity}</td>
                    <td className="px-3 py-2 text-sm text-ws-muted">{item.unit ?? "—"}</td>
                    <td className="px-3 py-2 text-sm">
                      {formatMoney(item.unit_price, openReceipt.currency)}
                    </td>
                    <td className="px-3 py-2 text-sm font-medium">
                      {formatMoney(item.line_total, openReceipt.currency)}
                    </td>
                  </tr>
                ))}
              </Table>
              {openReceipt.payments.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ws-faint">
                    Payments
                  </p>
                  {openReceipt.payments.map((payment, index) => (
                    <div key={index} className="flex justify-between text-sm text-ws-muted">
                      <span>
                        {payment.method}
                        {payment.reference ? ` · ${payment.reference}` : ""}
                        {payment.date ? ` · ${formatDateTime(payment.date)}` : ""}
                      </span>
                      <span>{formatMoney(payment.amount, openReceipt.currency)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {openReceipt.returns.length > 0 ? (
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ws-faint">
                    Returns
                  </p>
                  {openReceipt.returns.map((ret, index) => (
                    <div key={index} className="flex justify-between text-sm text-ws-muted">
                      <span>
                        {ret.reference}
                        {ret.date ? ` · ${formatDateTime(ret.date)}` : ""}
                      </span>
                      <span>{formatMoney(ret.total, openReceipt.currency)}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              <dl className="ml-auto w-fit space-y-1 text-sm">
                {openReceipt.subtotal !== undefined ? (
                  <div className="flex justify-between gap-6">
                    <dt className="text-ws-muted">Subtotal</dt>
                    <dd>{formatMoney(openReceipt.subtotal, openReceipt.currency)}</dd>
                  </div>
                ) : null}
                {openReceipt.tax !== undefined ? (
                  <div className="flex justify-between gap-6">
                    <dt className="text-ws-muted">Tax</dt>
                    <dd>{formatMoney(openReceipt.tax, openReceipt.currency)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-6 font-semibold">
                  <dt>Total</dt>
                  <dd>{formatMoney(openReceipt.total, openReceipt.currency)}</dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </PortalLayout>
  );
}
