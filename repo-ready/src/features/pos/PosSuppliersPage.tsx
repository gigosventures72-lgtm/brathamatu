import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useRouteSearch } from "../../lib/router-search";
import { ArrowLeft, Building2, KeyRound, Search, Truck, UserCheck } from "lucide-react";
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
import { formatDateTime } from "../../lib/formatting";
import type { PosSupplier } from "../../lib/api/pos";
import { usePosSuppliers } from "../../lib/pos/hooks";
import { NewSupplierForm } from "./posQuickActions";
import { PortalAccessDialog } from "./PortalAccessDialog";

export function PosSuppliersPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canManage = user?.permissions.includes("pos.manage") ?? false;

  const searchParams = useRouteSearch();
  const urlShow = typeof searchParams.show === "string" ? searchParams.show : "";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [showFilter, setShowFilter] = useState(urlShow);
  const [notice, setNotice] = useState<string | null>(null);
  const [portalSupplier, setPortalSupplier] = useState<PosSupplier | null>(null);
  const [page, setPage] = useState(1);

  const suppliers = usePosSuppliers(canManage ? tenantId : undefined, {
    search: debouncedSearch || undefined,
    filter: showFilter === "contact" ? "contact" : undefined,
    page,
    per_page: 50,
  });

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setShowFilter(urlShow);
  }, [urlShow]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, showFilter]);

  const rows = useMemo(() => suppliers.data?.suppliers ?? [], [suppliers.data]);
  const pagination = suppliers.data?.pagination;
  const stats = suppliers.data?.stats;

  const filtered = rows;

  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Suppliers"
          description="Supplier records used when recording stock purchases."
        />
        <EmptyState
          title="No access"
          description="Managing suppliers requires the POS management permission. Ask a manager for access."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Products & inventory"
        title="Suppliers"
        description="Supplier records used when recording stock purchases."
        actions={
          <Link
            to="/pos/back-office"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <ArrowLeft className="h-4 w-4" /> Back office
          </Link>
        }
      />

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total suppliers"
          value={stats?.total ?? 0}
          icon={<Truck />}
          loading={suppliers.isLoading}
          to="/pos/suppliers"
        />
        <StatCard
          label="Inactive suppliers"
          value={stats?.inactive ?? 0}
          icon={<UserCheck />}
          loading={suppliers.isLoading}
          to="/pos/suppliers"
        />
        <StatCard
          label="With contact details"
          value={stats?.with_contact ?? 0}
          icon={<Building2 />}
          loading={suppliers.isLoading}
          to="/pos/suppliers?show=contact"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <Card
            title="Supplier directory"
            description="Search by name, contact person, phone or email."
            actions={
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ws-faint" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search suppliers…"
                  aria-label="Search suppliers"
                  className="w-full rounded-xl border border-ws-line bg-ws-sunken py-2 pl-9 pr-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                />
              </div>
            }
          >
            {showFilter && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-ws-info/30 bg-ws-info-soft px-3 py-2 text-xs text-ws-info">
                <span>
                  Showing {showFilter === "active" ? "active" : "contactable"} suppliers only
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
            {suppliers.isLoading ? (
              <PageLoader label="Loading suppliers…" />
            ) : suppliers.isError ? (
              <Alert kind="error">
                {suppliers.error instanceof ApiError
                  ? suppliers.error.message
                  : "Could not load suppliers."}
              </Alert>
            ) : filtered.length === 0 ? (
              <EmptyState
                title={debouncedSearch ? "No matching suppliers" : "No suppliers yet"}
                description={
                  debouncedSearch
                    ? "Try a different name, contact person, phone or email."
                    : "Add a supplier to start recording purchases against them."
                }
              />
            ) : (
              <Table
                headers={[
                  "Name",
                  "Contact",
                  "Phone",
                  "Email",
                  "Tax PIN",
                  "Added",
                  "Status",
                  "Portal",
                ]}
              >
                {filtered.map((supplier) => (
                  <tr key={supplier.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        to="/pos/suppliers/$supplierId"
                        params={{ supplierId: supplier.id }}
                        className="text-ws-info hover:text-ws-info transition-colors"
                      >
                        {supplier.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-ws-muted">{supplier.contact_person ?? "—"}</td>
                    <td className="px-4 py-3 text-ws-muted">{supplier.phone ?? "—"}</td>
                    <td className="px-4 py-3 text-ws-muted">{supplier.email ?? "—"}</td>
                    <td className="px-4 py-3 text-ws-muted">{supplier.tax_pin ?? "—"}</td>
                    <td className="px-4 py-3 text-ws-muted">
                      {supplier.created_at ? formatDateTime(supplier.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={supplier.active ? "green" : "gray"}>
                        {supplier.active ? "active" : "inactive"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setPortalSupplier(supplier)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                          supplier.portal_access
                            ? "border-ws-info/30 bg-ws-info-soft text-ws-info hover:border-ws-info/50"
                            : "border-ws-line-strong bg-ws-raised/60 text-ws-muted hover:border-ws-info/40 hover:text-ws-text"
                        }`}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {supplier.portal_access ? "Portal live" : "Invite"}
                      </button>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
            {pagination && pagination.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between border-t border-ws-line pt-3 text-sm text-ws-muted">
                <span>
                  Page {pagination.current_page} of {pagination.last_page} · {pagination.total}{" "}
                  suppliers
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
            title="Add supplier"
            description="Create a supplier record for purchase orders."
            icon={<Truck />}
          >
            {notice && (
              <div className="mb-4">
                <Alert kind="success">{notice}</Alert>
              </div>
            )}
            <NewSupplierForm tenantId={tenantId} onSuccess={setNotice} />
          </Card>
        </div>
      </div>

      {portalSupplier && (
        <PortalAccessDialog
          kind="supplier"
          tenantId={tenantId}
          recordId={portalSupplier.id}
          recordName={portalSupplier.name}
          recordEmail={portalSupplier.email}
          hasAccess={portalSupplier.portal_access === true}
          onClose={() => setPortalSupplier(null)}
        />
      )}
    </div>
  );
}
