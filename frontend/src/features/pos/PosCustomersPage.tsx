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
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";
import { NewCustomerForm } from "./posQuickActions";
import { PosCreditCustomersPanel } from "./PosCreditCustomersPage";

type CustomersTab = "directory" | "debts";

export function PosCustomersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canView = permissions.includes("pos.sales.create") || permissions.includes("pos.manage");
  // Customer edits and credit limits are tenant-admin actions.
  const canAdminister = permissions.includes("tenant.users.manage");
  const displayPhone = (value: string | null | undefined) =>
    isPosCashier(user) ? maskPhoneNumber(value) || "—" : (value ?? "—");
  const displayEmail = (value: string | null | undefined) =>
    isPosCashier(user) ? maskEmail(value) || "—" : (value ?? "—");

  const searchParams = useRouteSearch();
  const urlShow = typeof searchParams.show === "string" ? searchParams.show : "";
  const urlTab = typeof searchParams.tab === "string" ? searchParams.tab : "";
  const [tab, setTab] = useState<CustomersTab>(urlTab === "debts" ? "debts" : "directory");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showFilter, setShowFilter] = useState(urlShow);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<PosCustomer | null>(null);
  const [creditLimit, setCreditLimit] = useState("");
  const [limitError, setLimitError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const updateCustomer = useUpdatePosCustomer(canAdminister ? tenantId : undefined);

  const serverFilter =
    showFilter === "active" || showFilter === "reward" || showFilter === "recent"
      ? showFilter
      : undefined;

  const customers = usePosCustomers(canView ? tenantId : undefined, {
    search: debouncedSearch || undefined,
    filter: serverFilter,
    sort: "newest",
    page,
    per_page: 50,
  });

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

  const rows = useMemo(() => customers.data?.customers ?? [], [customers.data]);
  const pagination = customers.data?.pagination;
  const stats = customers.data?.stats;
  const sorted = rows;

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, showFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setShowFilter(urlShow);
  }, [urlShow]);

  useEffect(() => {
    setTab(urlTab === "debts" ? "debts" : "directory");
  }, [urlTab]);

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

      <div
        className="flex flex-wrap gap-2 border-b border-ws-line pb-2"
        role="tablist"
        aria-label="Customer sections"
      >
        {(
          [
            { key: "directory", label: "Directory" },
            { key: "debts", label: "Customers with debts" },
          ] as { key: CustomersTab; label: string }[]
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === item.key
                ? "bg-brand-700 text-white"
                : "text-ws-muted hover:bg-ws-raised hover:text-ws-text"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "debts" ? (
        <PosCreditCustomersPanel />
      ) : (
        <>
      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total customers"
          value={stats?.total ?? 0}
          icon={<Users />}
          loading={customers.isLoading}
          to="/pos/customers"
        />
        <StatCard
          label="Active customers"
          value={stats?.active ?? 0}
          icon={<Users />}
          loading={customers.isLoading}
          to="/pos/customers?show=active"
        />
        <StatCard
          label="Reward scheme members"
          value={stats?.reward ?? 0}
          icon={<Star />}
          loading={customers.isLoading}
          to="/pos/customers?show=reward"
        />
        <StatCard
          label="Added in last 30 days"
          value={stats?.recent ?? 0}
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
                      <td className="px-4 py-3 text-ws-muted">{displayPhone(customer.phone)}</td>
                      <td className="px-4 py-3 text-ws-muted">{displayEmail(customer.email)}</td>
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
            {pagination && pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between border-t border-ws-line pt-3 text-sm text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  customers
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page <= 1}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={pagination.current_page >= pagination.last_page}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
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
        </>
      )}
    </div>
  );
}
