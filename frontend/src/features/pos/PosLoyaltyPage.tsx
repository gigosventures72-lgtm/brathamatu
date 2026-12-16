import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Coins, Gift, Search, Settings2, Star, Users } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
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
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import type { PosCustomer, PosLoyaltyConfig } from "../../lib/api/pos";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatMoney } from "../../lib/formatting";
import {
  useAdjustPosLoyaltyPoints,
  usePosCustomers,
  usePosLoyalty,
  useUpdatePosLoyaltyConfig,
} from "../../lib/pos/hooks";
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";

function errorText(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export function PosLoyaltyPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canView = permissions.includes("pos.sales.create") || permissions.includes("pos.manage");
  const canManage = permissions.includes("pos.manage");
  const displayPhone = (value: string | null | undefined): string =>
    (isPosCashier(user) ? maskPhoneNumber(value) : value) || "—";
  const displayEmail = (value: string | null | undefined): string =>
    (isPosCashier(user) ? maskEmail(value) : value) || "—";

  const loyalty = usePosLoyalty(canView ? tenantId : undefined);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  const members = usePosCustomers(canView ? tenantId : undefined, {
    search: debouncedSearch || undefined,
    filter: "reward",
    sort: "name",
    page,
    per_page: 50,
  });

  const [configOpen, setConfigOpen] = useState(false);
  const [adjusting, setAdjusting] = useState<PosCustomer | null>(null);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Loyalty program"
          description="Reward members earn points on every sale and redeem them for discounts at the till."
        />
        <EmptyState
          title="No access"
          description="You do not have permission to view the loyalty programme. Ask a manager for access."
        />
      </div>
    );
  }

  const config = loyalty.data?.config;
  const stats = loyalty.data?.stats;
  const rows = useMemo(() => members.data?.customers ?? [], [members.data]);
  const pagination = members.data?.pagination;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Point of sale"
        title="Loyalty program"
        description="Reward members earn points on every completed sale and redeem them for discounts at checkout."
        actions={
          canManage ? (
            <Button variant="secondary" onClick={() => setConfigOpen(true)}>
              <Settings2 className="h-4 w-4" /> Programme settings
            </Button>
          ) : undefined
        }
      />

      {!config?.enabled && (
        <Alert kind="info">
          The loyalty programme is currently <strong>disabled</strong>. Enable it in Programme
          settings to start earning and redeeming points — only reward-scheme members
          participate.
        </Alert>
      )}

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Reward members"
          value={stats?.members ?? 0}
          icon={<Users />}
          loading={loyalty.isLoading}
          hint="Enrolled in the reward scheme"
        />
        <StatCard
          label="Points issued"
          value={stats?.points_issued ?? 0}
          icon={<Star />}
          loading={loyalty.isLoading}
          hint="Earned + manual credits"
        />
        <StatCard
          label="Points redeemed"
          value={stats?.points_redeemed ?? 0}
          icon={<Coins />}
          loading={loyalty.isLoading}
          hint="Spent at checkout + manual debits"
        />
        <StatCard
          label="Points outstanding"
          value={stats?.points_outstanding ?? 0}
          icon={<Gift />}
          accent
          loading={loyalty.isLoading}
          hint={`Worth ${formatMoney(stats?.outstanding_value ?? 0)} in discounts`}
        />
      </div>

      {config?.enabled && (
        <Card
          title="How it works"
          description="Current programme rules for this business."
        >
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ws-faint">
                Earn rate
              </dt>
              <dd className="mt-1 text-ws-text">
                1 point per {formatMoney(config.earn_amount)} spent
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ws-faint">
                Point value
              </dt>
              <dd className="mt-1 text-ws-text">{formatMoney(config.point_value)} per point</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-ws-faint">
                Minimum redemption
              </dt>
              <dd className="mt-1 text-ws-text">{config.min_redeem_points} points</dd>
            </div>
          </dl>
        </Card>
      )}

      <Card
        title="Reward members"
        description="Every enrolled customer and their points balance."
        actions={
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-faint" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search members…"
              aria-label="Search reward members"
              className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
            />
          </div>
        }
      >
        {members.isLoading ? (
          <PageLoader label="Loading members…" />
        ) : members.isError ? (
          <Alert kind="error">
            {errorText(members.error, "Could not load reward members.")}
          </Alert>
        ) : rows.length === 0 ? (
          <EmptyState
            title="No reward members yet"
            description="Enrol customers as reward members at the till or from their profile to start earning points."
          />
        ) : (
          <>
            <Table
              headers={["Member", "Contact", "Points", "", ""]}
              empty={
                <EmptyState
                  title="No matches"
                  description="No reward members match your search."
                />
              }
            >
              {rows.map((customer) => (
                <tr key={customer.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-ws-text">{customer.name}</div>
                    {customer.customer_number && (
                      <div className="text-xs text-ws-faint">{customer.customer_number}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {customer.phone ? displayPhone(customer.phone) : displayEmail(customer.email)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={customer.points_balance > 0 ? "green" : "gray"}>
                      {customer.points_balance.toLocaleString()} pts
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to="/pos/customers/$customerId"
                      params={{ customerId: customer.id }}
                      className="text-sm font-medium text-ws-info hover:underline"
                    >
                      Profile
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManage && (
                      <Button
                        variant="ghost"
                        onClick={() => setAdjusting(customer)}
                      >
                        Adjust
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
            {pagination && pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-sm text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} ·{" "}
                  {pagination.total.toLocaleString()} members
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page >= pagination.last_page}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {config && (
        <LoyaltyConfigDialog
          open={configOpen}
          onOpenChange={setConfigOpen}
          config={config}
          tenantId={tenantId}
        />
      )}
      {adjusting && tenantId && (
        <AdjustPointsDialog
          customer={adjusting}
          tenantId={tenantId}
          onClose={() => setAdjusting(null)}
        />
      )}
    </div>
  );
}

function LoyaltyConfigDialog({
  open,
  onOpenChange,
  config,
  tenantId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: PosLoyaltyConfig;
  tenantId: string | undefined;
}) {
  const update = useUpdatePosLoyaltyConfig(tenantId);
  const [enabled, setEnabled] = useState(config.enabled);
  const [earnAmount, setEarnAmount] = useState(String(config.earn_amount));
  const [pointValue, setPointValue] = useState(String(config.point_value));
  const [minRedeem, setMinRedeem] = useState(String(config.min_redeem_points));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setEnabled(config.enabled);
      setEarnAmount(String(config.earn_amount));
      setPointValue(String(config.point_value));
      setMinRedeem(String(config.min_redeem_points));
      setError(null);
    }
  }, [open, config]);

  function save() {
    setError(null);
    const earn = Number(earnAmount);
    const value = Number(pointValue);
    const min = Number(minRedeem);
    if (!Number.isFinite(earn) || earn <= 0) {
      setError("Enter a valid spend amount per point.");
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a valid cash value per point.");
      return;
    }
    if (!Number.isInteger(min) || min < 1) {
      setError("Minimum redemption must be a whole number of at least 1 point.");
      return;
    }
    update.mutate(
      { enabled, earn_amount: earn, point_value: value, min_redeem_points: min },
      {
        onSuccess: () => onOpenChange(false),
        onError: (err) => setError(errorText(err, "Could not save the programme settings.")),
      },
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Loyalty programme settings</DialogTitle>
          <DialogDescription>
            Configure how members earn and redeem points across the whole business.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <label className="flex items-center gap-3 text-sm text-ws-text">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="h-4 w-4 rounded border-ws-line-strong accent-ws-gold"
            />
            Programme enabled
          </label>
          <Field
            label="Spend per point"
            type="number"
            min="0.01"
            step="0.01"
            value={earnAmount}
            onChange={(event) => setEarnAmount(event.target.value)}
            hint="Amount a member must spend to earn 1 point."
          />
          <Field
            label="Cash value per point"
            type="number"
            min="0.01"
            step="0.01"
            value={pointValue}
            onChange={(event) => setPointValue(event.target.value)}
            hint="Discount applied when a point is redeemed at checkout."
          />
          <Field
            label="Minimum redemption"
            type="number"
            min="1"
            step="1"
            value={minRedeem}
            onChange={(event) => setMinRedeem(event.target.value)}
            hint="Fewest points a member may redeem in one sale."
          />
          {error && <Alert kind="error">{error}</Alert>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save settings"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AdjustPointsDialog({
  customer,
  tenantId,
  onClose,
}: {
  customer: PosCustomer;
  tenantId: string | undefined;
  onClose: () => void;
}) {
  const adjust = useAdjustPosLoyaltyPoints(tenantId);
  const [points, setPoints] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    const parsed = Number(points);
    if (!Number.isInteger(parsed) || parsed === 0) {
      setError("Enter a non-zero whole number of points (negative to deduct).");
      return;
    }
    adjust.mutate(
      { customerId: customer.id, points: parsed, note: note.trim() || undefined },
      {
        onSuccess: onClose,
        onError: (err) => setError(errorText(err, "Could not adjust the points.")),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adjust points — {customer.name}</DialogTitle>
          <DialogDescription>
            Current balance: {customer.points_balance.toLocaleString()} points. Positive numbers
            credit the member, negative numbers deduct.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field
            label="Points"
            type="number"
            step="1"
            value={points}
            onChange={(event) => setPoints(event.target.value)}
            placeholder="e.g. 50 or -20"
          />
          <Field
            label="Note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Reason for the adjustment"
            maxLength={500}
          />
          {error && <Alert kind="error">{error}</Alert>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={adjust.isPending}>
              {adjust.isPending ? "Saving…" : "Apply adjustment"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
