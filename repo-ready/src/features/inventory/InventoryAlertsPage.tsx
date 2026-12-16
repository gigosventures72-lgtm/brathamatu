import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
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
  Table,
} from "../../components/ui";
import {
  useCurrentUser,
  useBranches,
  useStockLocations,
  useWarehouses,
} from "../../lib/auth/hooks";
import type { InventoryBalance } from "../../lib/api/inventory";
import { useInventoryBalances, type BalanceFilters } from "../../lib/inventory/hooks";
import { formatDate } from "../../lib/formatting";

type AlertCategory = "all" | "out_of_stock" | "low_stock" | "expiring_soon" | "expired";

const CATEGORY_OPTIONS: { value: AlertCategory; label: string }[] = [
  { value: "all", label: "All alerts" },
  { value: "out_of_stock", label: "Out of stock" },
  { value: "low_stock", label: "Low stock / reorder" },
  { value: "expiring_soon", label: "Expiring soon (30 days)" },
  { value: "expired", label: "Expired" },
];

const PAGE_SIZE = 50;

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function alertOf(balance: InventoryBalance): Exclude<AlertCategory, "all"> | null {
  const days = balance.days_to_expiry;
  if (days !== null && days !== undefined && balance.expires_on && balance.expires_on < today()) {
    return "expired";
  }
  if (days !== null && days !== undefined && days >= 0 && days <= 30 && balance.expires_on) {
    return "expiring_soon";
  }
  if (balance.available_quantity <= 0) return "out_of_stock";
  if (
    balance.reorder_level !== null &&
    balance.reorder_level !== undefined &&
    balance.quantity <= balance.reorder_level
  ) {
    return "low_stock";
  }
  return null;
}

function alertLabel(category: AlertCategory | null): string {
  return CATEGORY_OPTIONS.find((o) => o.value === category)?.label ?? "—";
}

function alertTone(category: AlertCategory | null): "gray" | "green" | "red" | "amber" {
  if (category === "expired" || category === "out_of_stock") return "red";
  if (category === "low_stock" || category === "expiring_soon") return "amber";
  return "gray";
}

export function InventoryAlertsContent() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const isPosTenant = user?.current_tenant?.operating_mode === "brathamatu_pos";

  const [category, setCategory] = useState<AlertCategory>("all");
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("");
  const [warehouse, setWarehouse] = useState("");
  const [location, setLocation] = useState("");
  const [expiresFrom, setExpiresFrom] = useState("");
  const [expiresTo, setExpiresTo] = useState("");
  const [page, setPage] = useState(1);

  const branches = useBranches(tenantId);
  const warehouses = useWarehouses(tenantId);
  const locations = useStockLocations(tenantId);

  const common: BalanceFilters = {
    search: search || undefined,
    branch: branch || undefined,
    warehouse: warehouse || undefined,
    stock_location: location || undefined,
    expires_from: expiresFrom || undefined,
    expires_to: expiresTo || undefined,
  };

  const wantAll = category === "all";
  const outQuery = useInventoryBalances(
    tenantId,
    { ...common, stock_status: "out_of_stock", page: wantAll ? 1 : page },
    wantAll || category === "out_of_stock",
  );
  const lowQuery = useInventoryBalances(
    tenantId,
    { ...common, stock_alert: "low", page: wantAll ? 1 : page },
    wantAll || category === "low_stock",
  );
  const soonQuery = useInventoryBalances(
    tenantId,
    { ...common, expiry: "expiring_soon", page: wantAll ? 1 : page },
    wantAll || category === "expiring_soon",
  );
  const expiredQuery = useInventoryBalances(
    tenantId,
    { ...common, expiry: "expired", page: wantAll ? 1 : page },
    wantAll || category === "expired",
  );

  const activeQueries = [outQuery, lowQuery, soonQuery, expiredQuery];
  const isLoadingAlerts = activeQueries.some((q) => q.isLoading);
  const isError = activeQueries.some((q) => q.isError);

  const rows = useMemo(() => {
    if (!wantAll) {
      const source =
        category === "out_of_stock"
          ? outQuery
          : category === "low_stock"
            ? lowQuery
            : category === "expiring_soon"
              ? soonQuery
              : expiredQuery;
      const balances = source.data?.balances ?? [];
      // The server-side "low" alert includes zero/negative stock; keep the
      // dedicated low-stock tab to items still above zero.
      if (category === "low_stock") {
        return balances.filter((b) => b.available_quantity > 0);
      }
      return balances;
    }
    const merged = new Map<string, InventoryBalance>();
    for (const q of [outQuery, lowQuery, soonQuery, expiredQuery]) {
      for (const balance of q.data?.balances ?? []) {
        if (!merged.has(balance.id)) merged.set(balance.id, balance);
      }
    }
    return [...merged.values()]
      .map((balance) => ({ balance, alert: alertOf(balance) }))
      .filter(
        (row): row is { balance: InventoryBalance; alert: NonNullable<typeof row.alert> } =>
          row.alert !== null,
      )
      .map((row) => row.balance);
  }, [wantAll, category, outQuery, lowQuery, soonQuery, expiredQuery]);

  const serverPagination = wantAll
    ? null
    : (category === "out_of_stock"
        ? outQuery
        : category === "low_stock"
          ? lowQuery
          : category === "expiring_soon"
            ? soonQuery
            : expiredQuery
      ).data?.pagination;

  const pageCount = wantAll
    ? Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
    : (serverPagination?.last_page ?? 1);
  const currentPage = Math.min(page, pageCount);
  const visibleRows = wantAll
    ? rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
    : rows;

  function resetPage() {
    setPage(1);
  }

  function clearFilters() {
    setSearch("");
    setBranch("");
    setWarehouse("");
    setLocation("");
    setExpiresFrom("");
    setExpiresTo("");
    setPage(1);
  }

  if (isLoading) return <PageLoader label="Loading…" />;

  return (
    <div className="space-y-6">
      <Card
        title="Stock alerts"
        actions={
          <Button variant="secondary" onClick={clearFilters}>
            Clear filters
          </Button>
        }
      >
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Select
            label="Alert"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as AlertCategory);
              resetPage();
            }}
          >
            {CATEGORY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Field
            label="Search"
            type="search"
            value={search}
            placeholder="Product, SKU or barcode"
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
          />
          <Select
            label="Branch"
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value);
              resetPage();
            }}
          >
            <option value="">All branches</option>
            {(branches.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <Select
            label="Warehouse"
            value={warehouse}
            onChange={(e) => {
              setWarehouse(e.target.value);
              resetPage();
            }}
          >
            <option value="">All warehouses</option>
            {(warehouses.data ?? []).map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </Select>
          <Select
            label="Stock location"
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              resetPage();
            }}
          >
            <option value="">All locations</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Expiry from"
              type="date"
              value={expiresFrom}
              onChange={(e) => {
                setExpiresFrom(e.target.value);
                resetPage();
              }}
            />
            <Field
              label="Expiry to"
              type="date"
              value={expiresTo}
              onChange={(e) => {
                setExpiresTo(e.target.value);
                resetPage();
              }}
            />
          </div>
        </div>

        {isLoadingAlerts ? (
          <PageLoader label="Loading alerts…" />
        ) : isError ? (
          <Alert kind="error">Inventory alerts could not be loaded.</Alert>
        ) : visibleRows.length === 0 ? (
          <EmptyState
            title="No stock alerts"
            description="Nothing is out of stock, below reorder level, or expiring soon for this filter."
          />
        ) : (
          <>
            <Table
              headers={[
                "Product",
                "SKU / barcode",
                "Location",
                "Alert",
                "On hand",
                "Reorder level",
                "Expires",
                "Last movement",
              ]}
            >
              {visibleRows.map((balance) => {
                const alert = alertOf(balance);
                return (
                  <tr key={balance.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{balance.product_name ?? "—"}</div>
                      <div className="text-xs text-ws-faint">
                        {[balance.variant_name, balance.unit].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {balance.sku ?? balance.batch_number ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div>{balance.stock_location?.name ?? "—"}</div>
                      <div className="text-xs text-ws-faint">{balance.branch?.name ?? ""}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={alertTone(alert)}>{alertLabel(alert)}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {balance.available_quantity}
                      {balance.reserved_quantity > 0 && (
                        <span className="text-xs text-ws-faint">
                          {" "}
                          ({balance.reserved_quantity} reserved)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">{balance.reorder_level ?? "—"}</td>
                    <td className="px-4 py-3">
                      {balance.expires_on ? (
                        <span className={alert === "expired" ? "text-ws-danger" : ""}>
                          {formatDate(balance.expires_on)}
                          {balance.days_to_expiry !== null &&
                            balance.days_to_expiry !== undefined && (
                              <span className="ml-1 text-xs text-ws-faint">
                                (
                                {balance.days_to_expiry < 0
                                  ? `${Math.abs(balance.days_to_expiry)}d ago`
                                  : `in ${balance.days_to_expiry}d`}
                                )
                              </span>
                            )}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">
                      {balance.last_movement_at ? formatDate(balance.last_movement_at) : "—"}
                    </td>
                  </tr>
                );
              })}
            </Table>

            {pageCount > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-ws-muted">
                <span>
                  Page {currentPage} of {pageCount}
                  {wantAll
                    ? ` · ${rows.length} alerts`
                    : ` · ${serverPagination?.total ?? rows.length} rows`}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={currentPage >= pageCount}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link to="/business/inventory" className="text-ws-gold hover:underline">
                Open inventory
              </Link>
              {isPosTenant && (
                <Link to="/pos/purchases" className="text-ws-gold hover:underline">
                  Record a purchase
                </Link>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

export function InventoryAlertsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory alerts"
        description="Stock that is out, below reorder level, or close to expiry — backed by live inventory balances."
      />
      <InventoryAlertsContent />
    </div>
  );
}
