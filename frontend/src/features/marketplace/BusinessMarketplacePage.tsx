import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bike, MapPin, Megaphone, Package, Plus, Receipt, Store, Trash2 } from "lucide-react";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import type {
  MarketplaceDeliverer,
  MarketplaceEnrollment,
  MarketplaceListing,
  MarketplaceOrder,
  MarketplaceZone,
} from "../../lib/api/marketplace";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import { ApiError } from "../../lib/api/client";
import {
  useClaimListingPayment,
  useCreateDeliverer,
  useCreateDeliveryZone,
  useCreateMarketplaceListing,
  useDeleteDeliverer,
  useDeleteDeliveryZone,
  useMarketplaceDeliverySetup,
  useMarketplaceSellerStatus,
  useRequestMarketplaceActivation,
  useSellerListings,
  useSellerMarketplaceOrders,
  useUpdateDeliverer,
  useUpdateDeliveryZone,
  useUpdateMarketplaceListing,
  useUpdateSellerMarketplaceOrder,
  useWithdrawMarketplaceListing,
} from "../../lib/marketplace/hooks";
import { AppShell } from "../../components/AppShell";

type Tab = "listings" | "orders" | "delivery";

const LISTING_STATUS_TONE: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  pending_payment: "amber",
  pending_review: "blue",
  active: "green",
  rejected: "red",
  withdrawn: "gray",
  suspended: "red",
};

const ORDER_STATUS_TONE: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  placed: "amber",
  confirmed: "blue",
  fulfilled: "green",
  cancelled: "red",
};

const ORDER_STATUSES = ["placed", "confirmed", "fulfilled", "cancelled"] as const;

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

export function BusinessMarketplacePage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const [tab, setTab] = useState<Tab>("listings");

  const status = useMarketplaceSellerStatus(tenantId);
  const enrollment = status.data?.enrollment ?? null;
  const active = status.data?.active ?? false;

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          eyebrow="Marketplace"
          title="Sell on the marketplace"
          description="Advertise paid listings to every business on BrathaMatu and fulfil marketplace orders."
        />

        {status.isLoading ? (
          <PageLoader label="Loading marketplace status…" />
        ) : status.isError ? (
          <Alert kind="error">
            {errorMessage(status.error, "Could not load your marketplace status.")}
          </Alert>
        ) : !active ? (
          <ActivationCard tenantId={tenantId} enrollment={enrollment} />
        ) : (
          <>
            {(status.data?.zones_count ?? 0) === 0 || (status.data?.deliverers_count ?? 0) === 0 ? (
              <Alert kind="info">
                Delivery setup incomplete: {status.data?.zones_count ?? 0} zone(s),{" "}
                {status.data?.deliverers_count ?? 0} deliverer(s). Add them under the Delivery tab.
              </Alert>
            ) : null}

            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["listings", "My listings", Package],
                  ["orders", "Marketplace orders", Receipt],
                  ["delivery", "Delivery setup", Bike],
                ] as Array<[Tab, string, typeof Package]>
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${
                    tab === key
                      ? "border-ws-gold/50 bg-ws-gold-soft text-ws-gold"
                      : "border-ws-line bg-ws-surface text-ws-muted hover:text-ws-text"
                  }`}
                >
                  <Icon className="h-4 w-4" /> {label}
                </button>
              ))}
            </div>

            {tab === "listings" ? <ListingsPanel tenantId={tenantId} /> : null}
            {tab === "orders" ? <OrdersPanel tenantId={tenantId} /> : null}
            {tab === "delivery" ? <DeliveryPanel tenantId={tenantId} /> : null}
          </>
        )}
      </div>
    </AppShell>
  );
}

function ActivationCard({
  tenantId,
  enrollment,
}: {
  tenantId: string | null;
  enrollment: MarketplaceEnrollment | null;
}) {
  const requestActivation = useRequestMarketplaceActivation(tenantId ?? undefined);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (enrollment?.status === "pending") {
    return (
      <Card title="Activation request pending" icon={<Store />}>
        <Alert kind="info">
          Your request to sell on the marketplace was submitted on{" "}
          {enrollment.created_at ? formatDateTime(enrollment.created_at) : "—"}. A platform
          administrator will review it — you will be notified once it is approved or declined.
        </Alert>
        {enrollment.message ? (
          <p className="mt-3 text-sm text-ws-muted">Your note: {enrollment.message}</p>
        ) : null}
      </Card>
    );
  }

  if (enrollment?.status === "rejected") {
    return (
      <Card title="Activation request declined" icon={<Store />}>
        <Alert kind="error">
          {enrollment.decision_reason ?? "Your marketplace activation request was declined."}
          {enrollment.reviewed_at ? ` (${formatDateTime(enrollment.reviewed_at)})` : ""}
        </Alert>
        <div className="mt-4 space-y-3">
          <Field
            label="Message to the platform team (optional)"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Tell us why you would like to sell on the marketplace…"
          />
          <Button
            onClick={() =>
              requestActivation.mutate(message || undefined, {
                onSuccess: () => setMessage(""),
                onError: (err) => setError(errorMessage(err, "Could not submit the request.")),
              })
            }
            loading={requestActivation.isPending}
          >
            Re-request activation
          </Button>
          {error ? <Alert kind="error">{error}</Alert> : null}
        </div>
      </Card>
    );
  }

  return (
    <Card title="Sell on the BrathaMatu marketplace" icon={<Megaphone />}>
      <div className="space-y-4">
        <p className="text-sm text-ws-muted">
          Reach every business using BrathaMatu. Create paid product and featured advertisements —
          once a platform administrator approves your activation, you can list products, receive
          orders and configure delivery zones and deliverers.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["1. Request", "Tell the platform team you want to sell."],
            ["2. Get approved", "An admin verifies your business before listings go live."],
            ["3. Sell", "List products, fulfil orders, set delivery zones."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-xl border border-ws-line bg-ws-sunken/40 p-4">
              <p className="text-sm font-semibold text-ws-text">{title}</p>
              <p className="mt-1 text-xs text-ws-muted">{body}</p>
            </div>
          ))}
        </div>
        <div className="space-y-3">
          <Field
            label="Message to the platform team (optional)"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="What would you like to sell? Any details that help the review…"
          />
          <Button
            onClick={() =>
              requestActivation.mutate(message || undefined, {
                onSuccess: () => setMessage(""),
                onError: (err) => setError(errorMessage(err, "Could not submit the request.")),
              })
            }
            loading={requestActivation.isPending}
          >
            Request marketplace activation
          </Button>
          {error ? <Alert kind="error">{error}</Alert> : null}
        </div>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------
// Listings
// ------------------------------------------------------------------

function ListingsPanel({ tenantId }: { tenantId: string | null }) {
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const listings = useSellerListings(tenantId, statusFilter, page, Boolean(tenantId));
  const [createOpen, setCreateOpen] = useState(false);
  const [editListing, setEditListing] = useState<MarketplaceListing | null>(null);
  const [payListing, setPayListing] = useState<MarketplaceListing | null>(null);

  const pagination = listings.data?.pagination;
  const counts = listings.data?.counts;

  return (
    <div className="space-y-4">
      <Card
        title="My marketplace listings"
        icon={<Package />}
        description="Paid advertisements reviewed by the platform team before they go live."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New listing
          </Button>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ws-muted">
          {counts ? (
            <>
              <Badge tone="gray">{counts.total ?? 0} total</Badge>
              <Badge tone="green">{counts.active ?? 0} live</Badge>
              <Badge tone="amber">{counts.pending_payment ?? 0} awaiting payment</Badge>
              <Badge tone="blue">{counts.pending_review ?? 0} in review</Badge>
            </>
          ) : null}
          <div className="ml-auto">
            <Select
              label=""
              value={statusFilter ?? ""}
              onChange={(event) => {
                setStatusFilter(event.target.value || undefined);
                setPage(1);
              }}
              className="!w-auto py-1.5 text-xs"
            >
              <option value="">All statuses</option>
              <option value="pending_payment">Awaiting payment</option>
              <option value="pending_review">In review</option>
              <option value="active">Live</option>
              <option value="rejected">Rejected</option>
              <option value="withdrawn">Withdrawn</option>
              <option value="suspended">Suspended</option>
            </Select>
          </div>
        </div>

        {listings.isLoading ? (
          <PageLoader label="Loading listings…" />
        ) : listings.isError ? (
          <Alert kind="error">
            {errorMessage(listings.error, "Could not load your listings.")}
          </Alert>
        ) : (listings.data?.listings.length ?? 0) === 0 ? (
          <EmptyState
            title="No listings yet"
            description="Create your first marketplace listing — pay the advertisement fee and the platform team will review it."
          />
        ) : (
          <Table headers={["Listing", "Price", "Status", "Payment", "Orders", "Created", ""]}>
            {(listings.data?.listings ?? []).map((listing) => (
              <tr key={listing.id} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3">
                  <p className="font-medium text-ws-text">{listing.title}</p>
                  <p className="text-xs text-ws-muted">
                    {listing.product?.name ?? "Custom listing"}
                    {listing.variant?.name ? ` · ${listing.variant.name}` : ""}
                    {listing.is_featured ? " · featured" : ""}
                  </p>
                  {listing.decision_reason ? (
                    <p className="text-xs text-ws-danger">{listing.decision_reason}</p>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-ws-text">
                  {formatMoney(listing.price, listing.currency)}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={LISTING_STATUS_TONE[listing.status] ?? "gray"}>
                    {listing.status.replace(/_/g, " ")}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {listing.payment_status === "verified"
                    ? "Verified"
                    : listing.payment_status === "claimed"
                      ? "Reference submitted"
                      : listing.advertisement_fee && listing.advertisement_fee > 0
                        ? `${formatMoney(listing.advertisement_fee, listing.fee_currency ?? listing.currency)} due`
                        : "Free"}
                </td>
                <td className="px-4 py-3 text-ws-muted">{listing.orders_count ?? 0}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {listing.created_at ? formatDateTime(listing.created_at) : "—"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    {listing.status === "pending_payment" ? (
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => setPayListing(listing)}
                      >
                        Submit payment
                      </Button>
                    ) : null}
                    {["pending_payment", "pending_review", "rejected"].includes(listing.status) ? (
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => setEditListing(listing)}
                      >
                        Edit
                      </Button>
                    ) : null}
                    {["pending_payment", "pending_review", "rejected"].includes(listing.status) ? (
                      <WithdrawButton tenantId={tenantId} listing={listing} />
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </Table>
        )}

        {pagination && pagination.last_page > 1 ? (
          <div className="mt-3 flex items-center justify-center gap-3">
            <Button
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </Button>
            <span className="text-sm text-ws-muted">
              Page {pagination.current_page} of {pagination.last_page}
            </span>
            <Button
              variant="secondary"
              disabled={page >= pagination.last_page}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        ) : null}
      </Card>

      <ListingFormDialog open={createOpen} onOpenChange={setCreateOpen} tenantId={tenantId} />
      <ListingFormDialog
        open={editListing !== null}
        onOpenChange={(next) => !next && setEditListing(null)}
        tenantId={tenantId}
        listing={editListing}
      />
      <PaymentDialog
        open={payListing !== null}
        onOpenChange={(next) => !next && setPayListing(null)}
        tenantId={tenantId}
        listing={payListing}
      />
    </div>
  );
}

function WithdrawButton({
  tenantId,
  listing,
}: {
  tenantId: string | null;
  listing: MarketplaceListing;
}) {
  const withdraw = useWithdrawMarketplaceListing(tenantId ?? undefined);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        className="h-8 px-2.5 text-xs text-ws-danger"
        loading={withdraw.isPending}
        onClick={() =>
          withdraw.mutate(listing.id, {
            onError: (err) => setError(errorMessage(err, "Could not withdraw the listing.")),
          })
        }
      >
        Withdraw
      </Button>
      {error ? (
        <span className="text-xs text-ws-danger" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}

function ListingFormDialog({
  open,
  onOpenChange,
  tenantId,
  listing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string | null;
  listing?: MarketplaceListing | null;
}) {
  const isEdit = Boolean(listing);
  const create = useCreateMarketplaceListing(tenantId ?? undefined);
  const update = useUpdateMarketplaceListing(tenantId ?? undefined);
  const queryClient = useQueryClient();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("KES");
  const [stock, setStock] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [fee, setFee] = useState("");
  const [feeCurrency, setFeeCurrency] = useState("KES");
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  // Populate the form when the dialog opens for a listing.
  const listingId = listing?.id ?? null;
  if (open && listingId !== loadedFor) {
    setLoadedFor(listingId);
    setTitle(listing?.title ?? "");
    setDescription(listing?.description ?? "");
    setPrice(listing ? String(listing.price) : "");
    setCurrency(listing?.currency ?? "KES");
    setStock(listing?.stock_quantity != null ? String(listing.stock_quantity) : "");
    setImageUrl(listing?.image_url ?? "");
    setFee(listing?.advertisement_fee ? String(listing.advertisement_fee) : "");
    setFeeCurrency(listing?.fee_currency ?? "KES");
    setError(null);
  }
  if (!open && loadedFor !== null) {
    setLoadedFor(null);
  }

  const pending = create.isPending || update.isPending;

  function submit() {
    setError(null);
    const payload = {
      title: title.trim(),
      description: description.trim() || undefined,
      image_url: imageUrl.trim() || undefined,
      price: Number(price),
      currency: currency.trim() || "KES",
      stock_quantity: stock.trim() === "" ? null : Number(stock),
      advertisement_fee: fee.trim() === "" ? undefined : Number(fee),
      fee_currency: feeCurrency.trim() || "KES",
    };
    if (!payload.title || !(payload.price > 0)) {
      setError("A title and a price greater than zero are required.");
      return;
    }
    const onSuccess = () => {
      onOpenChange(false);
      void queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    };
    const onError = (err: unknown) => setError(errorMessage(err, "Could not save the listing."));
    if (isEdit && listing) {
      update.mutate({ listingId: listing.id, input: payload }, { onSuccess, onError });
    } else {
      create.mutate(payload, { onSuccess, onError });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit listing" : "New marketplace listing"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update the listing before it is reviewed."
              : "Describe the product or advertisement buyers will see on the marketplace."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Field
              label="Title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              maxLength={160}
            />
          </div>
          <div className="col-span-2">
            <Field
              label="Description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What buyers should know…"
            />
          </div>
          <Field
            label="Price"
            type="number"
            min="0"
            step="any"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            required
          />
          <Field
            label="Currency"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
            maxLength={3}
          />
          <Field
            label="Stock (blank = made to order)"
            type="number"
            min="0"
            step="any"
            value={stock}
            onChange={(event) => setStock(event.target.value)}
          />
          <Field
            label="Image URL (optional)"
            value={imageUrl}
            onChange={(event) => setImageUrl(event.target.value)}
            placeholder="https://…"
          />
          <Field
            label="Advertisement fee (optional)"
            type="number"
            min="0"
            step="any"
            value={fee}
            onChange={(event) => setFee(event.target.value)}
            hint="Charged by the platform — leave blank if free."
          />
          <Field
            label="Fee currency"
            value={feeCurrency}
            onChange={(event) => setFeeCurrency(event.target.value)}
            maxLength={3}
          />
        </div>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={pending}>
            {isEdit ? "Save changes" : "Create listing"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({
  open,
  onOpenChange,
  tenantId,
  listing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string | null;
  listing: MarketplaceListing | null;
}) {
  const claim = useClaimListingPayment(tenantId ?? undefined);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);

  const listingId = listing?.id ?? null;
  if (open && listingId !== loadedFor) {
    setLoadedFor(listingId);
    setReference("");
    setError(null);
  }
  if (!open && loadedFor !== null) {
    setLoadedFor(null);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Submit payment — {listing?.title}</DialogTitle>
          <DialogDescription>
            Pay the advertisement fee to the platform, then enter the payment reference (M-Pesa
            code, bank reference, etc.) so the platform team can verify it.
          </DialogDescription>
        </DialogHeader>
        {listing ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl bg-ws-sunken px-4 py-3">
              <span className="text-sm text-ws-muted">Advertisement fee</span>
              <span className="font-semibold text-ws-text">
                {formatMoney(
                  listing.advertisement_fee ?? 0,
                  listing.fee_currency ?? listing.currency,
                )}
              </span>
            </div>
            <Field
              label="Payment reference"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              placeholder="e.g. QGH7X2KLP9"
              required
            />
            {error ? <Alert kind="error">{error}</Alert> : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                loading={claim.isPending}
                disabled={reference.trim().length < 4}
                onClick={() =>
                  claim.mutate(
                    { listingId: listing.id, reference: reference.trim() },
                    {
                      onSuccess: () => onOpenChange(false),
                      onError: (err) =>
                        setError(errorMessage(err, "Could not submit the payment reference.")),
                    },
                  )
                }
              >
                Submit for verification
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------
// Orders
// ------------------------------------------------------------------

function OrdersPanel({ tenantId }: { tenantId: string | null }) {
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const orders = useSellerMarketplaceOrders(tenantId, statusFilter, page, Boolean(tenantId));
  const setup = useMarketplaceDeliverySetup(tenantId, Boolean(tenantId));
  const updateOrder = useUpdateSellerMarketplaceOrder(tenantId ?? undefined);
  const [error, setError] = useState<string | null>(null);

  const deliverers = (setup.data?.deliverers ?? []).filter((d) => d.active);
  const pagination = orders.data?.pagination;
  const counts = orders.data?.counts;

  return (
    <Card
      title="Marketplace orders"
      icon={<Receipt />}
      description="Orders buyers placed on your listings — confirm, fulfil or cancel them."
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ws-muted">
        {counts ? (
          <>
            <Badge tone="gray">{counts.total ?? 0} total</Badge>
            <Badge tone="amber">{counts.open ?? 0} open</Badge>
          </>
        ) : null}
        <div className="ml-auto">
          <Select
            label=""
            value={statusFilter ?? ""}
            onChange={(event) => {
              setStatusFilter(event.target.value || undefined);
              setPage(1);
            }}
            className="!w-auto py-1.5 text-xs"
          >
            <option value="">All statuses</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {orders.isLoading ? (
        <PageLoader label="Loading orders…" />
      ) : orders.isError ? (
        <Alert kind="error">
          {errorMessage(orders.error, "Could not load marketplace orders.")}
        </Alert>
      ) : (orders.data?.orders.length ?? 0) === 0 ? (
        <EmptyState
          title="No marketplace orders yet"
          description="When a buyer purchases one of your listings, the order appears here."
        />
      ) : (
        <Table
          headers={[
            "Reference",
            "Listing",
            "Buyer",
            "Qty",
            "Delivery",
            "Total",
            "Status",
            "Deliverer",
            "Update",
          ]}
        >
          {(orders.data?.orders ?? []).map((order) => (
            <OrderRow
              key={order.id}
              order={order}
              deliverers={deliverers}
              pending={updateOrder.isPending}
              onUpdate={(input) =>
                updateOrder.mutate(
                  { orderId: order.id, ...input },
                  {
                    onError: (err) => setError(errorMessage(err, "Could not update the order.")),
                  },
                )
              }
            />
          ))}
        </Table>
      )}
      {error ? (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      ) : null}

      {pagination && pagination.last_page > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-3">
          <Button
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Previous
          </Button>
          <span className="text-sm text-ws-muted">
            Page {pagination.current_page} of {pagination.last_page}
          </span>
          <Button
            variant="secondary"
            disabled={page >= pagination.last_page}
            onClick={() => setPage((value) => value + 1)}
          >
            Next
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function OrderRow({
  order,
  deliverers,
  pending,
  onUpdate,
}: {
  order: MarketplaceOrder;
  deliverers: MarketplaceDeliverer[];
  pending: boolean;
  onUpdate: (input: {
    status?: string;
    deliverer_id?: string | null;
    seller_note?: string;
  }) => void;
}) {
  const [delivererId, setDelivererId] = useState(order.deliverer?.id ?? "");
  const [note, setNote] = useState(order.seller_note ?? "");
  const closed = order.status === "fulfilled" || order.status === "cancelled";

  return (
    <tr className="hover:bg-ws-raised/50">
      <td className="px-4 py-3">
        <p className="font-medium text-ws-text">{order.reference}</p>
        {order.buyer_note ? (
          <p className="max-w-48 truncate text-xs text-ws-muted" title={order.buyer_note}>
            “{order.buyer_note}”
          </p>
        ) : null}
        <p className="text-xs text-ws-faint">
          {order.created_at ? formatDateTime(order.created_at) : ""}
        </p>
      </td>
      <td className="px-4 py-3 text-ws-muted">{order.listing?.title ?? "—"}</td>
      <td className="px-4 py-3 text-ws-muted">
        {order.buyer?.name ?? "—"}
        {order.buyer_tenant?.name ? (
          <span className="block text-xs text-ws-faint">{order.buyer_tenant.name}</span>
        ) : null}
      </td>
      <td className="px-4 py-3 text-ws-muted">{order.quantity}</td>
      <td className="px-4 py-3 text-ws-muted">
        {order.delivery_zone?.name ?? "Pickup"}
        {order.delivery_zone && order.delivery_zone.fee > 0
          ? ` (+${formatMoney(order.delivery_zone.fee, order.delivery_zone.currency)})`
          : ""}
      </td>
      <td className="px-4 py-3 font-medium text-ws-text">
        {formatMoney(order.total_amount, order.currency)}
      </td>
      <td className="px-4 py-3">
        <Badge tone={ORDER_STATUS_TONE[order.status] ?? "gray"}>{order.status}</Badge>
      </td>
      <td className="px-4 py-3">
        {closed ? (
          <span className="text-xs text-ws-muted">{order.deliverer?.name ?? "—"}</span>
        ) : deliverers.length > 0 ? (
          <Select
            label=""
            value={delivererId}
            onChange={(event) => {
              setDelivererId(event.target.value);
              onUpdate({ deliverer_id: event.target.value || null });
            }}
            className="!w-auto py-1.5 text-xs"
          >
            <option value="">Unassigned</option>
            {deliverers.map((deliverer) => (
              <option key={deliverer.id} value={deliverer.id}>
                {deliverer.name}
              </option>
            ))}
          </Select>
        ) : (
          <span className="text-xs text-ws-faint">No deliverers</span>
        )}
      </td>
      <td className="px-4 py-3">
        {closed ? (
          <span className="text-xs text-ws-faint">Closed</span>
        ) : (
          <div className="flex items-center gap-1.5">
            <Select
              label=""
              value={order.status}
              onChange={(event) => onUpdate({ status: event.target.value })}
              className="!w-auto py-1.5 text-xs"
              disabled={pending}
            >
              {ORDER_STATUSES.map((s) => (
                <option
                  key={s}
                  value={s}
                  disabled={s === "fulfilled" && order.status === "cancelled"}
                >
                  {s}
                </option>
              ))}
            </Select>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Note…"
              className="w-24 rounded-lg border border-ws-line-strong bg-ws-surface px-2 py-1.5 text-xs text-ws-text"
            />
            <Button
              variant="secondary"
              className="h-8 px-2 text-xs"
              disabled={pending}
              onClick={() => onUpdate({ seller_note: note })}
            >
              Save
            </Button>
          </div>
        )}
      </td>
    </tr>
  );
}

// ------------------------------------------------------------------
// Delivery setup
// ------------------------------------------------------------------

function DeliveryPanel({ tenantId }: { tenantId: string | null }) {
  const setup = useMarketplaceDeliverySetup(tenantId, Boolean(tenantId));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ZonesCard tenantId={tenantId} zones={setup.data?.zones ?? []} loading={setup.isLoading} />
      <DeliverersCard
        tenantId={tenantId}
        deliverers={setup.data?.deliverers ?? []}
        loading={setup.isLoading}
      />
    </div>
  );
}

function ZonesCard({
  tenantId,
  zones,
  loading,
}: {
  tenantId: string | null;
  zones: MarketplaceZone[];
  loading: boolean;
}) {
  const create = useCreateDeliveryZone(tenantId ?? undefined);
  const update = useUpdateDeliveryZone(tenantId ?? undefined);
  const remove = useDeleteDeliveryZone(tenantId ?? undefined);
  const [name, setName] = useState("");
  const [coverage, setCoverage] = useState("");
  const [fee, setFee] = useState("0");
  const [error, setError] = useState<string | null>(null);

  function add() {
    setError(null);
    if (!name.trim()) {
      setError("Zone name is required.");
      return;
    }
    create.mutate(
      {
        name: name.trim(),
        coverage: coverage.trim() || undefined,
        fee: Number(fee) || 0,
      },
      {
        onSuccess: () => {
          setName("");
          setCoverage("");
          setFee("0");
        },
        onError: (err) => setError(errorMessage(err, "Could not add the zone.")),
      },
    );
  }

  return (
    <Card
      title="Delivery zones"
      icon={<MapPin />}
      description="Areas buyers can choose for delivery, with optional fees."
    >
      {loading ? (
        <PageLoader label="Loading zones…" />
      ) : (
        <>
          {zones.length === 0 ? (
            <EmptyState
              title="No delivery zones"
              description="Add the areas you deliver to so buyers can pick one at checkout."
            />
          ) : (
            <Table headers={["Zone", "Coverage", "Fee", "Status", ""]}>
              {zones.map((zone) => (
                <tr key={zone.id} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 font-medium text-ws-text">{zone.name}</td>
                  <td className="px-4 py-3 text-ws-muted">{zone.coverage ?? "—"}</td>
                  <td className="px-4 py-3 text-ws-muted">
                    {zone.fee > 0 ? formatMoney(zone.fee, zone.currency) : "Free"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={zone.active ? "green" : "gray"}>
                      {zone.active ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() =>
                          update.mutate({
                            zoneId: zone.id,
                            input: { active: !zone.active },
                          })
                        }
                      >
                        {zone.active ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2 text-xs text-ws-danger"
                        onClick={() => remove.mutate(zone.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-ws-line pt-4">
            <Field
              label="Zone name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Westlands"
            />
            <Field
              label="Delivery fee"
              type="number"
              min="0"
              step="any"
              value={fee}
              onChange={(event) => setFee(event.target.value)}
            />
            <div className="col-span-2">
              <Field
                label="Coverage (optional)"
                value={coverage}
                onChange={(event) => setCoverage(event.target.value)}
                placeholder="e.g. Within 5 km of town centre"
              />
            </div>
          </div>
          {error ? (
            <div className="mt-3">
              <Alert kind="error">{error}</Alert>
            </div>
          ) : null}
          <div className="mt-3 flex justify-end">
            <Button onClick={add} loading={create.isPending}>
              <Plus className="h-4 w-4" /> Add zone
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

function DeliverersCard({
  tenantId,
  deliverers,
  loading,
}: {
  tenantId: string | null;
  deliverers: MarketplaceDeliverer[];
  loading: boolean;
}) {
  const create = useCreateDeliverer(tenantId ?? undefined);
  const update = useUpdateDeliverer(tenantId ?? undefined);
  const remove = useDeleteDeliverer(tenantId ?? undefined);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add() {
    setError(null);
    if (!name.trim()) {
      setError("Deliverer name is required.");
      return;
    }
    create.mutate(
      {
        name: name.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      },
      {
        onSuccess: () => {
          setName("");
          setPhone("");
          setEmail("");
        },
        onError: (err) => setError(errorMessage(err, "Could not add the deliverer.")),
      },
    );
  }

  return (
    <Card
      title="Deliverers"
      icon={<Bike />}
      description="People or riders you assign to fulfil marketplace deliveries."
    >
      {loading ? (
        <PageLoader label="Loading deliverers…" />
      ) : (
        <>
          {deliverers.length === 0 ? (
            <EmptyState
              title="No deliverers yet"
              description="Add your delivery riders or partners so orders can be assigned."
            />
          ) : (
            <Table headers={["Name", "Phone", "Email", "Status", ""]}>
              {deliverers.map((deliverer) => (
                <tr key={deliverer.id} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 font-medium text-ws-text">{deliverer.name}</td>
                  <td className="px-4 py-3 text-ws-muted">{deliverer.phone ?? "—"}</td>
                  <td className="px-4 py-3 text-ws-muted">{deliverer.email ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Badge tone={deliverer.active ? "green" : "gray"}>
                      {deliverer.active ? "Active" : "Inactive"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() =>
                          update.mutate({
                            delivererId: deliverer.id,
                            input: { active: !deliverer.active },
                          })
                        }
                      >
                        {deliverer.active ? "Disable" : "Enable"}
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2 text-xs text-ws-danger"
                        onClick={() => remove.mutate(deliverer.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </Table>
          )}
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-ws-line pt-4 sm:grid-cols-3">
            <Field
              label="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. John the rider"
            />
            <Field
              label="Phone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="07xx xxx xxx"
            />
            <Field
              label="Email (optional)"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@example.com"
            />
          </div>
          {error ? (
            <div className="mt-3">
              <Alert kind="error">{error}</Alert>
            </div>
          ) : null}
          <div className="mt-3 flex justify-end">
            <Button onClick={add} loading={create.isPending}>
              <Plus className="h-4 w-4" /> Add deliverer
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
