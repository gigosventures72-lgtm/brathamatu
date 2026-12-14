import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { ArrowUpRight, HandCoins, UserX } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  Select,
  StatCard,
  Table,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import type { PosCustomer } from "../../lib/api/pos";
import { formatDate, formatMoney } from "../../lib/formatting";
import { usePosCustomers } from "../../lib/pos/hooks";
import { RecordCustomerPaymentDialog } from "./PosCreditDialogs";
import { AppShell } from "../../components/AppShell";
import { RequireTenant } from "../../components/Guards";

function balanceOf(customer: PosCustomer): number {
  return customer.credit_balance ?? 0;
}

function limitOf(customer: PosCustomer): number | null {
  return customer.credit_limit ?? null;
}

function availableCredit(customer: PosCustomer): number | null {
  const limit = limitOf(customer);
  return limit === null ? null : limit - balanceOf(customer);
}

function limitUsage(customer: PosCustomer): number | null {
  const limit = limitOf(customer);
  if (limit === null || limit <= 0) return null;
  return (balanceOf(customer) / limit) * 100;
}

export function PosCreditCustomersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canCollect =
    user?.permissions.includes("pos.sales.create") ||
    user?.permissions.includes("pos.manage") ||
    false;

  const searchParams = useRouteSearch();
  const urlOverLimit = searchParams.overlimit === "1" || searchParams.overlimit === "true";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<"balance" | "name" | "oldest">("balance");
  const [overLimitOnly, setOverLimitOnly] = useState(urlOverLimit);
  const [collecting, setCollecting] = useState<PosCustomer | null>(null);
  const [page, setPage] = useState(1);

  const customersQuery = usePosCustomers(tenantId, {
    filter: "debtors",
    search: debouncedSearch || undefined,
    sort,
    over_limit: overLimitOnly,
    page,
    per_page: 50,
  });

  useEffect(() => {
    setOverLimitOnly(urlOverLimit);
  }, [urlOverLimit]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, sort, overLimitOnly]);

  const debtors = useMemo(() => customersQuery.data?.customers ?? [], [customersQuery.data]);
  const pagination = customersQuery.data?.pagination;
  const stats = customersQuery.data?.stats ?? {};
  const statsNumber = (key: string) => Number(stats[key] ?? 0);

  if (customersQuery.isLoading) {
    return (
      <AppShell>
        <RequireTenant>
          <PageLoader label="Loading customers…" />
        </RequireTenant>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <RequireTenant>
        <div className="space-y-6">
          <PageHeader
            eyebrow="Point of sale"
            title="Customers with debts"
            description="Everyone who owes your business money — balances, credit limits and quick collection actions."
          />

          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="Outstanding credit"
              value={formatMoney(statsNumber("outstanding"))}
              hint={`${statsNumber("debtors")} customer${statsNumber("debtors") === 1 ? "" : "s"} in debt`}
              icon={<HandCoins />}
              to="/pos/credit-customers#debtors"
            />
            <StatCard
              label="Over their credit limit"
              value={statsNumber("over_limit")}
              hint="Balance above the set limit"
              accent={statsNumber("over_limit") > 0}
              to="/pos/credit-customers?overlimit=1#debtors"
            />
            <StatCard
              label="No credit limit set"
              value={statsNumber("no_limit")}
              hint="Balance with no limit on file"
              to="/pos/credit-customers#debtors"
            />
            <StatCard
              label="Largest debt"
              value={formatMoney(Number(stats.largest_balance ?? 0))}
              hint={typeof stats.largest_name === "string" ? stats.largest_name : "—"}
              to="/pos/credit-customers#debtors"
            />
          </div>

          <div id="debtors" style={{ scrollMarginTop: 80 }}>
            <Card title={`Debtors (${statsNumber("debtors")})`}>
              <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                <Field
                  label="Search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Name, phone, email…"
                />
                <Select
                  label="Sort by"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as typeof sort)}
                >
                  <option value="balance">Highest balance</option>
                  <option value="name">Name A–Z</option>
                  <option value="oldest">Longest-standing customer</option>
                </Select>
                <label className="flex items-end gap-2 pb-2.5 text-sm text-ws-muted">
                  <input
                    type="checkbox"
                    checked={overLimitOnly}
                    onChange={(event) => setOverLimitOnly(event.target.checked)}
                    className="h-4 w-4 rounded border-ws-line-strong"
                  />
                  Over credit limit only
                </label>
              </div>

              {customersQuery.isError ? (
                <Alert kind="error">
                  {customersQuery.error instanceof ApiError
                    ? customersQuery.error.message
                    : "Could not load customers."}
                </Alert>
              ) : debtors.length === 0 ? (
                <EmptyState
                  title={search || overLimitOnly ? "No matching debtors" : "No customer debts"}
                  description={
                    search || overLimitOnly
                      ? "Try clearing the search or filters."
                      : "Customers who buy on credit will appear here with their outstanding balances."
                  }
                />
              ) : (
                <Table
                  headers={[
                    "Customer",
                    "Balance",
                    "Credit limit",
                    "Available",
                    "Limit used",
                    "Customer since",
                    "",
                  ]}
                >
                  {debtors.map((customer) => {
                    const balance = balanceOf(customer);
                    const limit = limitOf(customer);
                    const available = availableCredit(customer);
                    const usage = limitUsage(customer);
                    const overLimit = limit !== null && balance > limit + 0.004;
                    return (
                      <tr key={customer.id} className="hover:bg-ws-raised/50">
                        <td className="px-4 py-3">
                          <p className="font-medium text-ws-text">{customer.name}</p>
                          <p className="text-xs text-ws-muted">
                            {[customer.phone, customer.email].filter(Boolean).join(" · ") || "—"}
                          </p>
                          {!customer.active ? (
                            <Badge tone="gray">
                              <UserX className="h-3 w-3" /> Inactive
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-ws-danger">
                            {formatMoney(balance)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-ws-muted">
                          {limit === null ? "No limit" : formatMoney(limit)}
                        </td>
                        <td className="px-4 py-3 text-ws-muted">
                          {available === null ? "—" : formatMoney(available)}
                        </td>
                        <td className="px-4 py-3">
                          {usage === null ? (
                            <span className="text-xs text-ws-faint">—</span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-ws-sunken">
                                <div
                                  className={`h-full rounded-full ${
                                    overLimit ? "bg-ws-danger" : "bg-ws-gold"
                                  }`}
                                  style={{ width: `${Math.min(usage, 100)}%` }}
                                />
                              </div>
                              <span
                                className={`text-xs ${overLimit ? "font-semibold text-ws-danger" : "text-ws-muted"}`}
                              >
                                {Math.round(usage)}%
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-ws-muted">
                          {customer.created_at ? formatDate(customer.created_at) : "—"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            {canCollect ? (
                              <Button
                                variant="secondary"
                                className="h-8 px-2.5 text-xs"
                                onClick={() => setCollecting(customer)}
                              >
                                <HandCoins className="h-3.5 w-3.5" /> Collect
                              </Button>
                            ) : null}
                            <Link
                              to="/pos/customers/$customerId"
                              params={{ customerId: customer.id }}
                              className="inline-flex h-8 items-center gap-1 rounded-full border border-ws-line-strong bg-ws-raised/60 px-2.5 text-xs font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
                            >
                              Profile <ArrowUpRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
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
                    debtors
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
        </div>

        {canCollect && collecting && (
          <RecordCustomerPaymentDialog
            tenantId={tenantId}
            customer={collecting}
            currency="KES"
            onClose={() => setCollecting(null)}
          />
        )}
      </RequireTenant>
    </AppShell>
  );
}
