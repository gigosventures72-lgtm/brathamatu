import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { ArrowLeft, Search, Star, UserPlus, Users } from "lucide-react";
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
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import type { PosCustomer } from "../../lib/api/pos";
import { usePosCustomers, useUpdatePosCustomer } from "../../lib/pos/hooks";
import { NewCustomerForm } from "./posQuickActions";

const DAY_MS = 24 * 60 * 60 * 1000;

export function PosCustomersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canView = permissions.includes("pos.sales.create") || permissions.includes("pos.manage");
  // Customer edits and credit limits are tenant-admin actions.
  const canAdminister = permissions.includes("tenant.users.manage");

  const searchParams = useRouteSearch();
  const urlShow = typeof searchParams.show === "string" ? searchParams.show : "";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showFilter, setShowFilter] = useState(urlShow);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<PosCustomer | null>(null);
  const [creditLimit, setCreditLimit] = useState("");
  const [limitError, setLimitError] = useState<string | null>(null);

  const updateCustomer = useUpdatePosCustomer(canAdminister ? tenantId : undefined);

  function openLimitEditor(customer: PosCustomer) {
    setEditingCustomer(customer);
    setCreditLimit(
      customer.credit_limit !== null && customer.credit_limit !== undefined
        ? String(customer.credit_limit)
        : "",
    );
    setLimitError(null);
  }

  function saveLimit() {
    if (!editingCustomer) return;
    setLimitError(null);
    const trimmed = creditLimit.trim();
    const parsed = trimmed === "" ? null : Number(trimmed);
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setLimitError("Enter a credit limit of zero or more, or leave blank for no limit.");
      return;
    }
    updateCustomer.mutate(
      { customerId: editingCustomer.id, input: { credit_limit: parsed } },
      {
        onSuccess: () => setEditingCustomer(null),
        onError: (err) =>
          setLimitError(
            err instanceof ApiError ? err.message : "Could not update the credit limit.",
          ),
      },
    );
  }

  const customers = usePosCustomers(canView ? tenantId : undefined, debouncedSearch || undefined);

  const rows = useMemo(() => customers.data ?? [], [customers.data]);

  const stats = useMemo(() => {
    const now = Date.now();
    const monthAgo = now - 30 * DAY_MS;
    return {
      total: rows.length,
      active: rows.filter((customer) => customer.active).length,
      reward: rows.filter((customer) => customer.reward_member).length,
      recent: rows.filter((customer) => {
        if (!customer.created_at) return false;
        const created = new Date(customer.created_at).getTime();
        return Number.isFinite(created) && created >= monthAgo;
      }).length,
    };
  }, [rows]);

  const monthAgo = useMemo(() => Date.now() - 30 * DAY_MS, []);
  const sorted = useMemo(
    () =>
      [...rows]
        .filter((customer) => {
          if (showFilter === "active" && !customer.active) return false;
          if (showFilter === "reward" && !customer.reward_member) return false;
          if (showFilter === "recent" && customer.created_at) {
            const created = new Date(customer.created_at).getTime();
            if (!Number.isFinite(created) || created < monthAgo) return false;
          } else if (showFilter === "recent") {
            return false;
          }
          return true;
        })
        .sort((a, b) => {
          const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
          const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
          return bTime - aTime;
        }),
    [rows, showFilter, monthAgo],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setShowFilter(urlShow);
  }, [urlShow]);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Customers"
          description="Customer records captured at the till, with contact details and loyalty references."
        />
        <EmptyState
          title="No access"
          description="You do not have permission to view POS customers. Ask a manager for access."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Point of sale"
        title="Customers"
        description="Customer records captured at the till, with contact details and loyalty references."
        actions={
          <Link
            to="/pos/back-office"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <ArrowLeft className="h-4 w-4" /> Back office
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total customers"
          value={stats.total}
          icon={<Users />}
          loading={customers.isLoading}
          to="/pos/customers"
        />
        <StatCard
          label="Active customers"
          value={stats.active}
          icon={<Users />}
          loading={customers.isLoading}
          to="/pos/customers?show=active"
        />
        <StatCard
          label="Reward scheme members"
          value={stats.reward}
          icon={<Star />}
          loading={customers.isLoading}
          to="/pos/customers?show=reward"
        />
        <StatCard
          label="Added in last 30 days"
          value={stats.recent}
          icon={<UserPlus />}
          loading={customers.isLoading}
          to="/pos/customers?show=recent"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card
            title="Customer directory"
            description="Search by name, phone or email."
            actions={
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-faint" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search customers…"
                  aria-label="Search customers"
                  className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                />
              </div>
            }
          >
            {showFilter && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-ws-info/30 bg-ws-info-soft px-3 py-2 text-xs text-ws-info">
                <span>
                  Showing{" "}
                  {showFilter === "active"
                    ? "active"
                    : showFilter === "reward"
                      ? "reward scheme"
                      : "recently added"}{" "}
                  customers only
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilter("")}
                  className="font-medium underline"
                >
                  Show all
                </button>
              </div>
            )}
            {customers.isLoading ? (
              <PageLoader label="Loading customers…" />
            ) : customers.isError ? (
              <Alert kind="error">
                {customers.error instanceof ApiError
                  ? customers.error.message
                  : "Could not load customers."}
              </Alert>
            ) : sorted.length === 0 ? (
              <EmptyState
                title={debouncedSearch ? "No matching customers" : "No customers yet"}
                description={
                  debouncedSearch
                    ? "Try a different name, phone number or email."
                    : "Customers added at the POS terminal or through quick actions will appear here."
                }
              />
            ) : (
              <Table headers={["Name", "Phone", "Email", "Credit", "Loyalty", "Added", "Status"]}>
                {sorted.map((customer) => {
                  const balance = customer.credit_balance ?? 0;
                  const limit = customer.credit_limit;
                  return (
                    <tr key={customer.id} className="hover:bg-ws-raised/50">
                      <td className="px-4 py-3 font-medium text-ws-text">
                        <Link
                          to="/pos/customers/$customerId"
                          params={{ customerId: customer.id }}
                          className="hover:text-ws-info hover:underline"
                        >
                          {customer.name}
                        </Link>
                        {customer.customer_number && (
                          <div className="text-xs font-normal text-ws-faint">
                            {customer.customer_number}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ws-muted">{customer.phone ?? "—"}</td>
                      <td className="px-4 py-3 text-ws-muted">{customer.email ?? "—"}</td>
                      <td className="px-4 py-3">
                        {balance > 0.004 ? (
                          <div>
                            <span className="font-medium text-ws-danger">
                              {formatMoney(balance)} due
                            </span>
                            <div className="text-xs text-ws-faint">
                              {limit !== null && limit !== undefined
                                ? `limit ${formatMoney(limit)}`
                                : "no limit"}
                            </div>
                          </div>
                        ) : (
                          <span className="text-ws-muted">
                            {limit === 0
                              ? "no credit"
                              : limit !== null && limit !== undefined
                                ? `limit ${formatMoney(limit)}`
                                : "—"}
                          </span>
                        )}
                        {canAdminister && (
                          <button
                            type="button"
                            onClick={() => openLimitEditor(customer)}
                            className="mt-1 text-xs font-medium text-ws-gold hover:underline"
                          >
                            Edit limit
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ws-muted">
                        {customer.reward_member && <Badge tone="green">Reward</Badge>}
                        {customer.loyalty_id ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-ws-muted">
                        {customer.created_at ? formatDateTime(customer.created_at) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={customer.active ? "green" : "gray"}>
                          {customer.active ? "active" : "inactive"}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>

        <div className="lg:col-span-4">
          <Card
            title="Add customer"
            description="Create a customer record for the till and directory."
            icon={<UserPlus />}
          >
            {notice && (
              <div className="mb-4">
                <Alert kind="success">{notice}</Alert>
              </div>
            )}
            <NewCustomerForm tenantId={tenantId} onSuccess={setNotice} />
          </Card>
        </div>
      </div>

      <Dialog
        open={editingCustomer !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingCustomer(null);
            setLimitError(null);
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Credit limit — {editingCustomer?.name}</DialogTitle>
            <DialogDescription>
              The maximum amount this customer can owe across all credit sales. Leave blank for no
              limit.
            </DialogDescription>
          </DialogHeader>
          {limitError && <Alert kind="error">{limitError}</Alert>}
          <Field
            label="Credit limit"
            name="credit_limit"
            type="number"
            min={0}
            step="any"
            value={creditLimit}
            onChange={(event) => setCreditLimit(event.target.value)}
            placeholder="No limit"
          />
          {editingCustomer && (editingCustomer.credit_balance ?? 0) > 0 && (
            <p className="text-xs text-ws-faint">
              Currently owes {formatMoney(editingCustomer.credit_balance ?? 0)}.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditingCustomer(null)}>
              Cancel
            </Button>
            <Button onClick={saveLimit} loading={updateCustomer.isPending}>
              Save limit
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
