import { useState } from "react";
import { Alert, Badge, Button, Card, EmptyState, PageLoader, Table } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import type { PortalSupplierOverview } from "../../lib/api/portal";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import { usePortalOverview } from "../../lib/portal/hooks";
import { Truck } from "lucide-react";
import { PortalLayout } from "./PortalLayout";

type PortalPurchase = PortalSupplierOverview["purchases"][number];

export function PortalOrdersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const overview = usePortalOverview(tenantId);
  const [openPurchase, setOpenPurchase] = useState<PortalPurchase | null>(null);

  const overviewData = overview.data;
  const supplierData =
    overviewData?.type === "supplier" ? (overviewData as PortalSupplierOverview) : null;

  return (
    <PortalLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">Orders</h1>
          <p className="mt-1 text-sm text-ws-muted">
            Purchase orders and deliveries from {overview.data?.tenant.name ?? "the shop"}.
          </p>
        </div>

        {overview.isLoading ? (
          <PageLoader label="Loading orders…" />
        ) : overview.isError ? (
          <Alert kind="error">Could not load your portal.</Alert>
        ) : !supplierData ? (
          <EmptyState
            title="Orders are for suppliers"
            description="Customer accounts see the product shop and statement instead."
          />
        ) : (
          <Card title="Purchase orders" icon={<Truck />}>
            {(supplierData.purchases.length ?? 0) === 0 ? (
              <EmptyState
                title="No purchase orders yet"
                description="Orders the shop places with you will appear here."
              />
            ) : (
              <Table headers={["Reference", "Date", "Items", "Total", "Status", ""]}>
                {(supplierData.purchases ?? []).map((purchase) => (
                  <tr key={purchase.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 font-medium text-ws-text">{purchase.reference}</td>
                    <td className="px-4 py-3 text-ws-muted">
                      {purchase.created_at ? formatDateTime(purchase.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">{purchase.items.length} lines</td>
                    <td className="px-4 py-3 font-medium text-ws-text">
                      {formatMoney(purchase.total_amount, purchase.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        tone={
                          purchase.status === "received"
                            ? "green"
                            : purchase.status === "ordered" || purchase.status === "partial"
                              ? "amber"
                              : "gray"
                        }
                      >
                        {purchase.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => setOpenPurchase(purchase)}
                      >
                        Details
                      </Button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        )}
      </div>

      <Dialog open={openPurchase !== null} onOpenChange={(next) => !next && setOpenPurchase(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Order {openPurchase?.reference}</DialogTitle>
            <DialogDescription>
              {openPurchase?.created_at ? formatDateTime(openPurchase.created_at) : ""}
              {openPurchase?.notes ? ` — ${openPurchase.notes}` : ""}
            </DialogDescription>
          </DialogHeader>
          {openPurchase && (
            <>
              <Table headers={["Item", "Qty", "Unit", "Unit cost", "Total"]}>
                {openPurchase.items.map((item, index) => (
                  <tr key={`${item.product_name}-${index}`}>
                    <td className="px-3 py-2 text-sm text-ws-text">
                      {item.product_name}
                      {item.sku ? <span className="text-ws-faint"> · {item.sku}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-sm">{item.quantity}</td>
                    <td className="px-3 py-2 text-sm text-ws-muted">{item.unit}</td>
                    <td className="px-3 py-2 text-sm">
                      {formatMoney(item.unit_cost, openPurchase.currency)}
                    </td>
                    <td className="px-3 py-2 text-sm font-medium">
                      {formatMoney(item.line_total, openPurchase.currency)}
                    </td>
                  </tr>
                ))}
              </Table>
              <dl className="ml-auto w-fit space-y-1 text-sm">
                <div className="flex justify-between gap-6">
                  <dt className="text-ws-muted">Subtotal</dt>
                  <dd>{formatMoney(openPurchase.subtotal, openPurchase.currency)}</dd>
                </div>
                <div className="flex justify-between gap-6">
                  <dt className="text-ws-muted">Tax</dt>
                  <dd>{formatMoney(openPurchase.tax_amount, openPurchase.currency)}</dd>
                </div>
                <div className="flex justify-between gap-6 font-semibold">
                  <dt>Total</dt>
                  <dd>{formatMoney(openPurchase.total_amount, openPurchase.currency)}</dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </PortalLayout>
  );
}
