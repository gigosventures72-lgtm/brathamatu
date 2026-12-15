import { useState } from "react";
import type { ReactNode } from "react";
import { BadgePercent, Timer, Undo2 } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "../../components/ui/accordion";
import { Alert, Badge, Card, EmptyState, IconTile, PageHeader, Table } from "../../components/ui";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { usePosReturns } from "../../lib/pos/hooks";
import { PosDiscountsPanel } from "./PosDiscountsPanel";
import { PosShiftsPanel } from "./PosShiftsPanel";
import { ProcessReturnForm } from "./posQuickActions";

type PanelId = "shift" | "return" | "discounts";

const BACK_OFFICE_TITLE = "POS Back Office";
const BACK_OFFICE_SUBTITLE = "Oversee shifts, process returns and approve discount requests.";

export function PosBackOfficePage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canManage = permissions.includes("pos.manage");
  const canApproveDiscounts =
    canManage ||
    permissions.includes("pos.discount.approve") ||
    permissions.includes("pos.sales.create");
  const canReturn = permissions.includes("pos.refund.create") || permissions.includes("pos.manage");
  const canViewShifts =
    permissions.includes("pos.shift.open") || permissions.includes("pos.shift.close") || canManage;

  const [openPanel, setOpenPanel] = useState<PanelId | "">("");
  const [notice, setNotice] = useState<string | null>(null);

  function handleSuccess(message: string) {
    setNotice(message);
    setOpenPanel("");
  }

  const panels: Array<{
    id: PanelId;
    icon: ReactNode;
    title: string;
    description: string;
    visible: boolean;
    content: ReactNode;
  }> = [
    {
      id: "shift",
      icon: <Timer />,
      title: "Shifts",
      description: "Close open shifts, reconcile takings and review cash variance.",
      visible: canViewShifts,
      content: <PosShiftsPanel tenantId={tenantId} />,
    },
    {
      id: "return",
      icon: <Undo2 />,
      title: "Process return",
      description: "Return items from a completed sale and issue a refund.",
      visible: canReturn,
      content: (
        <div className="space-y-6">
          <ProcessReturnForm
            tenantId={tenantId}
            onSuccess={handleSuccess}
            onCancel={() => setOpenPanel("")}
          />
          <RecentReturns tenantId={canReturn ? tenantId : undefined} />
        </div>
      ),
    },
    {
      id: "discounts",
      icon: <BadgePercent />,
      title: "Discounts & approvals",
      description: "Manage discount policies and approve cashier discount requests.",
      visible: canApproveDiscounts,
      content: <PosDiscountsPanel tenantId={tenantId} />,
    },
  ];

  const visiblePanels = panels.filter((panel) => panel.visible);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Point of sale"
        title={BACK_OFFICE_TITLE}
        description={BACK_OFFICE_SUBTITLE}
      />

      {notice && (
        <Alert kind="success">
          <span className="flex items-center justify-between gap-3">
            {notice}
            <button
              type="button"
              className="text-xs font-medium underline-offset-2 hover:underline"
              onClick={() => setNotice(null)}
            >
              Dismiss
            </button>
          </span>
        </Alert>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ws-text">Back office tools</h2>
          <p className="mt-0.5 text-xs text-ws-muted">
            Expand a tool to manage shifts, returns and discount approvals.
          </p>
        </div>

        {visiblePanels.length === 0 ? (
          <EmptyState
            title="No back office tools available"
            description="Your role does not include POS operational permissions. Contact a manager if you need access."
          />
        ) : (
          <Accordion
            type="single"
            collapsible
            value={openPanel}
            onValueChange={(value) => setOpenPanel(value as PanelId | "")}
            className="space-y-3"
          >
            {visiblePanels.map((panel) => (
              <AccordionItem
                key={panel.id}
                value={panel.id}
                className="ws-card overflow-hidden rounded-2xl border-b-0"
              >
                <AccordionTrigger className="px-5 py-4 hover:no-underline">
                  <span className="flex min-w-0 items-center gap-3 text-left">
                    <IconTile>{panel.icon}</IconTile>
                    <span className="min-w-0">
                      <span className="block text-[15px] font-semibold text-ws-text">
                        {panel.title}
                      </span>
                      <span className="mt-0.5 block truncate text-xs font-normal text-ws-muted">
                        {panel.description}
                      </span>
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="px-5 pb-5">{panel.content}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}
      </section>
    </div>
  );
}

function RecentReturns({ tenantId }: { tenantId: string | undefined }) {
  const returns = usePosReturns(tenantId);
  const recent = (returns.data?.returns ?? []).slice(0, 8);

  return (
    <div className="border-t border-ws-line pt-5">
      <Card title="Recent returns" description="Latest processed returns for this business.">
        {returns.isLoading ? (
          <p className="text-sm text-ws-muted">Loading returns…</p>
        ) : recent.length === 0 ? (
          <EmptyState title="No returns yet" description="Processed returns will appear here." />
        ) : (
          <Table headers={["Reference", "Sale", "Refund", "Status", "Returned"]}>
            {recent.map((row) => (
              <tr key={row.id} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 font-medium text-ws-text">{row.reference}</td>
                <td className="px-4 py-3 text-ws-muted">{row.sale_reference ?? "—"}</td>
                <td className="px-4 py-3 text-ws-text">
                  {formatMoney(row.total_amount, row.currency)}
                </td>
                <td className="px-4 py-3">
                  <Badge tone="green">{row.status}</Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">{formatDateTime(row.returned_at ?? "")}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
