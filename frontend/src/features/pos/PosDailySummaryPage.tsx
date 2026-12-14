import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Banknote,
  Calendar,
  ChevronDown,
  ChevronRight,
  CreditCard,
  FileText,
  Printer,
  Smartphone,
  TrendingUp,
  Users,
} from "lucide-react";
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
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { usePosDailySummary } from "../../lib/pos/hooks";
import type { PosDailySummaryShift } from "../../lib/api/pos";

export function PosDailySummaryPage() {
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canView =
    user?.permissions.includes("pos.manage") || user?.permissions.includes("pos.reports.view");

  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split("T")[0]);
  const [expandedTerminals, setExpandedTerminals] = useState<Set<string>>(new Set());
  const [expandedShifts, setExpandedShifts] = useState<Set<string>>(new Set());

  const summary = usePosDailySummary(tenantId ?? null, selectedDate);

  if (userLoading || summary.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Daily summary" />
        <PageLoader label="Loading daily summary…" />
      </div>
    );
  }

  if (summary.isError || !summary.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Daily summary" />
        <Alert kind="error">
          {summary.error instanceof ApiError
            ? summary.error.message
            : "Could not load daily summary."}
        </Alert>
      </div>
    );
  }

  const { date, terminals, grand_totals } = summary.data;

  const toggleTerminal = (terminalId: string) => {
    setExpandedTerminals((prev) => {
      const next = new Set(prev);
      if (next.has(terminalId)) {
        next.delete(terminalId);
      } else {
        next.add(terminalId);
      }
      return next;
    });
  };

  const toggleShift = (shiftId: string) => {
    setExpandedShifts((prev) => {
      const next = new Set(prev);
      if (next.has(shiftId)) {
        next.delete(shiftId);
      } else {
        next.add(shiftId);
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Daily summary"
        description="End-of-day reconciliation for all terminals"
        actions={
          <div className="flex items-center gap-3">
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
            />
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print
            </Button>
          </div>
        }
      />

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total sales"
          value={formatMoney(grand_totals.total_sales, "KES")}
          icon={<TrendingUp />}
          to="/pos/daily-summary"
        />
        <StatCard
          label="Transactions"
          value={String(grand_totals.total_transactions)}
          icon={<FileText />}
          to="/pos/daily-summary"
        />
        <StatCard
          label="Cash variance"
          value={formatMoney(grand_totals.total_variance, "KES")}
          icon={<AlertTriangle />}
          to="/pos/cash-differences"
        />
        <StatCard
          label="Terminals with variance"
          value={String(grand_totals.terminals_with_variance)}
          icon={<Users />}
          to="/pos/cash-differences"
        />
      </div>

      <Card title="Payment breakdown" icon={<Banknote />}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <h4 className="text-sm font-medium text-ws-text">Cash</h4>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-ws-muted">Sales</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_cash_sales, "KES")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ws-muted">Collections</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_cash_collections, "KES")}
                </span>
              </div>
              <div className="flex justify-between border-t border-ws-line pt-1 font-medium">
                <span className="text-ws-text">Total</span>
                <span className="text-ws-text">
                  {formatMoney(
                    grand_totals.total_cash_sales + grand_totals.total_cash_collections,
                    "KES",
                  )}
                </span>
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-medium text-ws-text">M-Pesa</h4>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-ws-muted">Sales</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_mpesa_sales, "KES")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ws-muted">Collections</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_mpesa_collections, "KES")}
                </span>
              </div>
              <div className="flex justify-between border-t border-ws-line pt-1 font-medium">
                <span className="text-ws-text">Total</span>
                <span className="text-ws-text">
                  {formatMoney(
                    grand_totals.total_mpesa_sales + grand_totals.total_mpesa_collections,
                    "KES",
                  )}
                </span>
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <h4 className="text-sm font-medium text-ws-text">Card</h4>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-ws-muted">Sales</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_card_sales, "KES")}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ws-muted">Collections</span>
                <span className="text-ws-text">
                  {formatMoney(grand_totals.total_card_collections, "KES")}
                </span>
              </div>
              <div className="flex justify-between border-t border-ws-line pt-1 font-medium">
                <span className="text-ws-text">Total</span>
                <span className="text-ws-text">
                  {formatMoney(
                    grand_totals.total_card_sales + grand_totals.total_card_collections,
                    "KES",
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {terminals.length === 0 ? (
        <EmptyState
          title="No activity on this date"
          description="No shifts were opened on the selected date."
        />
      ) : (
        <div className="space-y-4">
          {terminals.map((terminal) => {
            const isExpanded = expandedTerminals.has(terminal.terminal_id);
            return (
              <Card key={terminal.terminal_id} title={terminal.terminal_name}>
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-ws-muted">{terminal.totals.shifts_count} shifts</span>
                      <span className="text-ws-muted">
                        {terminal.totals.total_transactions} transactions
                      </span>
                      <span className="text-ws-muted">
                        {formatMoney(terminal.totals.total_sales, "KES")}
                      </span>
                      {terminal.totals.total_variance > 0.01 && (
                        <Badge tone="red">
                          Variance: {formatMoney(terminal.totals.total_variance, "KES")}
                        </Badge>
                      )}
                    </div>
                    <Button variant="ghost" onClick={() => toggleTerminal(terminal.terminal_id)}>
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </Button>
                  </div>

                  {isExpanded && (
                    <div className="space-y-3">
                      {terminal.shifts.map((shift) => (
                        <ShiftSummary
                          key={shift.shift_id}
                          shift={shift}
                          isExpanded={expandedShifts.has(shift.shift_id)}
                          onToggle={() => toggleShift(shift.shift_id)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ShiftSummary({
  shift,
  isExpanded,
  onToggle,
}: {
  shift: PosDailySummaryShift;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const hasVariance =
    shift.cash_variance !== null &&
    shift.cash_variance !== undefined &&
    Math.abs(shift.cash_variance) > 0.01;

  return (
    <div className="rounded-lg border border-ws-line bg-ws-sunken/50 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4 text-sm">
          <span className="font-medium text-ws-text">
            {shift.opened_by ?? "Unknown"} → {shift.closed_by ?? "Unknown"}
          </span>
          <span className="text-ws-muted">{formatDateTime(shift.opened_at ?? "")}</span>
          <Badge
            tone={
              shift.status === "reconciled" ? "green" : shift.status === "closed" ? "amber" : "gray"
            }
          >
            {shift.status}
          </Badge>
          {hasVariance && (
            <Badge tone="red">Variance: {formatMoney(shift.cash_variance ?? 0, "KES")}</Badge>
          )}
        </div>
        <Button variant="ghost" onClick={onToggle}>
          {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </Button>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
        <div>
          <span className="text-ws-muted">Total sales</span>
          <p className="font-medium text-ws-text">{formatMoney(shift.total_sales, "KES")}</p>
        </div>
        <div>
          <span className="text-ws-muted">Transactions</span>
          <p className="font-medium text-ws-text">{shift.transaction_count}</p>
        </div>
        <div>
          <span className="text-ws-muted">Expected cash</span>
          <p className="font-medium text-ws-text">{formatMoney(shift.expected_cash, "KES")}</p>
        </div>
        <div>
          <span className="text-ws-muted">Actual cash</span>
          <p className="font-medium text-ws-text">{formatMoney(shift.actual_cash ?? 0, "KES")}</p>
        </div>
      </div>

      {isExpanded && (
        <div className="mt-4 space-y-4 border-t border-ws-line pt-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-ws-text">Cash</h4>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-ws-muted">Sales</span>
                  <span className="text-ws-text">{formatMoney(shift.cash_sales, "KES")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ws-muted">Collections</span>
                  <span className="text-ws-text">{formatMoney(shift.cash_collections, "KES")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ws-muted">Refunds</span>
                  <span className="text-ws-text">{formatMoney(shift.cash_refunds, "KES")}</span>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-ws-text">M-Pesa</h4>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-ws-muted">Sales</span>
                  <span className="text-ws-text">{formatMoney(shift.mpesa_sales, "KES")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ws-muted">Collections</span>
                  <span className="text-ws-text">
                    {formatMoney(shift.mpesa_collections, "KES")}
                  </span>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <h4 className="text-sm font-medium text-ws-text">Card</h4>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-ws-muted">Sales</span>
                  <span className="text-ws-text">{formatMoney(shift.card_sales, "KES")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ws-muted">Collections</span>
                  <span className="text-ws-text">{formatMoney(shift.card_collections, "KES")}</span>
                </div>
              </div>
            </div>
          </div>

          {shift.variance_explanation && (
            <Alert kind="warning">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium">Variance explanation</p>
                  <p className="text-sm">{shift.variance_explanation}</p>
                </div>
              </div>
            </Alert>
          )}

          {shift.sales_by_user.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-medium text-ws-text">Sales by user</h4>
              <Table headers={["User", "Sales", "Total", "Cash", "M-Pesa", "Card"]}>
                {shift.sales_by_user.map((user) => (
                  <tr key={user.user_id ?? user.user_name} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-2 text-ws-text">{user.user_name}</td>
                    <td className="px-4 py-2 text-ws-muted">{user.sale_count}</td>
                    <td className="px-4 py-2 font-medium text-ws-text">
                      {formatMoney(user.total_amount, "KES")}
                    </td>
                    <td className="px-4 py-2 text-ws-muted">
                      {formatMoney(user.cash_amount, "KES")}
                    </td>
                    <td className="px-4 py-2 text-ws-muted">
                      {formatMoney(user.mpesa_amount, "KES")}
                    </td>
                    <td className="px-4 py-2 text-ws-muted">
                      {formatMoney(user.card_amount, "KES")}
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          )}

          {shift.top_products.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-medium text-ws-text">Top products</h4>
              <Table headers={["Product", "Quantity", "Total"]}>
                {shift.top_products.map((product) => (
                  <tr key={product.product_name} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-2 text-ws-text">{product.product_name}</td>
                    <td className="px-4 py-2 text-ws-muted">{product.quantity}</td>
                    <td className="px-4 py-2 font-medium text-ws-text">
                      {formatMoney(product.total_amount, "KES")}
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
