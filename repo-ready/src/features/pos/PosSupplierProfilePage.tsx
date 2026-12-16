import { useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  Building2,
  Edit,
  FileText,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Printer,
  Share2,
  Truck,
  User,
} from "lucide-react";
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
import type { PosSupplier } from "../../lib/api/pos";
import { usePosSupplierProfile, useUpdatePosSupplier } from "../../lib/pos/hooks";
import { PortalAccessDialog } from "./PortalAccessDialog";

export function PosSupplierProfilePage() {
  const params = useParams({ strict: false }) as { supplierId?: string };
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canManage = user?.permissions.includes("pos.manage") ?? false;

  const [editOpen, setEditOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);

  const profile = usePosSupplierProfile(tenantId ?? null, params.supplierId ?? null);
  const update = useUpdatePosSupplier(tenantId ?? null, params.supplierId ?? null);

  const data = profile.data;

  if (userLoading || profile.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Supplier profile" />
        <PageLoader label="Loading supplier profile…" />
      </div>
    );
  }

  if (profile.isError || !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Supplier profile" />
        <Alert kind="error">
          {profile.error instanceof ApiError
            ? profile.error.message
            : "Could not load supplier profile."}
        </Alert>
      </div>
    );
  }

  const { supplier, purchases, stats } = data;

  function handleEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    update.mutate(
      {
        name: formData.get("name") as string,
        contact_person: (formData.get("contact_person") as string) || undefined,
        phone: (formData.get("phone") as string) || undefined,
        email: (formData.get("email") as string) || undefined,
        address: (formData.get("address") as string) || undefined,
        tax_pin: (formData.get("tax_pin") as string) || undefined,
        active: formData.get("active") === "true",
      },
      {
        onSuccess: () => setEditOpen(false),
      },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Supplier profile"
        description="Manage supplier details and view purchase history."
        actions={
          <Link
            to="/pos/suppliers"
            className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
          >
            <ArrowLeft className="h-4 w-4" /> Suppliers
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <StatCard
          label="Total orders"
          value={String(stats.total_orders)}
          icon={<Truck />}
          to="#orders"
        />
        <StatCard label="Open orders" value={String(stats.open_orders)} to="#orders" />
        <StatCard
          label="Total purchases"
          value={formatMoney(stats.total_purchases, "KES")}
          to="#orders"
        />
      </div>

      <Card title="Supplier details" icon={<Building2 />}>
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold text-ws-text">{supplier.name}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ws-muted">
                {supplier.contact_person && <span>{supplier.contact_person}</span>}
                {supplier.phone && <span>· {supplier.phone}</span>}
                {supplier.email && <span>· {supplier.email}</span>}
              </div>
            </div>
            <Badge tone={supplier.active ? "green" : "gray"}>
              {supplier.active ? "Active" : "Inactive"}
            </Badge>
          </div>
          {supplier.address && (
            <div className="flex items-start gap-2 text-sm text-ws-muted">
              <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{supplier.address}</span>
            </div>
          )}
          {supplier.tax_pin && (
            <div className="flex items-start gap-2 text-sm text-ws-muted">
              <KeyRound className="h-4 w-4 shrink-0 mt-0.5" />
              <span>Tax PIN: {supplier.tax_pin}</span>
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            {canManage && (
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <Edit className="h-4 w-4" /> Edit details
              </Button>
            )}
            {canManage && (
              <Button variant="secondary" onClick={() => setPortalOpen(true)}>
                <User className="h-4 w-4" /> Portal access
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div id="orders" style={{ scrollMarginTop: 80 }}>
        <Card title="Purchase orders" icon={<Truck />}>
          {purchases.length === 0 ? (
            <EmptyState
              title="No purchases yet"
              description="Stock purchases from this supplier will appear here."
            />
          ) : (
            <Table headers={["Reference", "Date", "Items", "Total", "Status"]}>
              {purchases.map((purchase) => (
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
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {editOpen && (
        <Dialog open onOpenChange={(next) => !next && setEditOpen(false)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Edit supplier</DialogTitle>
              <DialogDescription>Update supplier contact information.</DialogDescription>
            </DialogHeader>
            {update.isError && (
              <Alert kind="error">
                {update.error instanceof ApiError
                  ? update.error.message
                  : "Could not update supplier."}
              </Alert>
            )}
            <form onSubmit={handleEdit} className="space-y-4">
              <Field label="Name" name="name" defaultValue={supplier.name} required />
              <Field
                label="Contact person"
                name="contact_person"
                defaultValue={supplier.contact_person ?? ""}
              />
              <Field label="Phone" name="phone" defaultValue={supplier.phone ?? ""} />
              <Field label="Email" name="email" type="email" defaultValue={supplier.email ?? ""} />
              <Field label="Address" name="address" defaultValue={supplier.address ?? ""} />
              <Field label="Tax PIN" name="tax_pin" defaultValue={supplier.tax_pin ?? ""} />
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="active"
                  name="active"
                  defaultChecked={supplier.active}
                  className="h-4 w-4 rounded border-ws-line-strong bg-ws-sunken text-ws-gold focus:ring-2 focus:ring-ws-gold/25"
                />
                <label htmlFor="active" className="text-sm text-ws-text">
                  Active
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setEditOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" loading={update.isPending}>
                  Save
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {portalOpen && (
        <PortalAccessDialog
          kind="supplier"
          tenantId={tenantId ?? undefined}
          recordId={supplier.id}
          recordName={supplier.name}
          recordEmail={supplier.email}
          hasAccess={supplier.portal_access ?? false}
          onClose={() => setPortalOpen(false)}
        />
      )}
    </div>
  );
}
