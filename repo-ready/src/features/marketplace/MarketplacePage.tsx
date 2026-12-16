import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PackageSearch, Receipt, Star, Store } from "lucide-react";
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
import type { MarketplaceListing, MarketplaceOrder } from "../../lib/api/marketplace";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";
import {
  useMarketplaceListing,
  useMarketplaceListings,
  useMyMarketplaceOrders,
  usePlaceMarketplaceOrder,
} from "../../lib/marketplace/hooks";
import { AppShell } from "../../components/AppShell";

function orderStatusTone(status: string): "gray" | "green" | "red" | "amber" | "blue" {
  if (["delivered", "completed"].includes(status)) return "green";
  if (["in_transit", "ready", "processing"].includes(status)) return "blue";
  if (["cancelled", "rejected"].includes(status)) return "red";
  if (["pending", "confirmed", "new"].includes(status)) return "amber";
  return "gray";
}

function MarketplaceBrowse() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showOrders, setShowOrders] = useState(false);

  const listings = useMarketplaceListings({
    search: search || undefined,
    featured: featuredOnly || undefined,
    page,
  });
  const detail = useMarketplaceListing(selectedId);
  const myOrders = useMyMarketplaceOrders();
  const placeOrder = usePlaceMarketplaceOrder();

  const [quantity, setQuantity] = useState("1");
  const [zoneId, setZoneId] = useState("");
  const [buyerNote, setBuyerNote] = useState("");
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderSuccess, setOrderSuccess] = useState<string | null>(null);

  const pagination = listings.data?.pagination;
  const canOrder = Boolean(tenantId);

  function openListing(listing: MarketplaceListing) {
    setSelectedId(listing.id);
    setQuantity("1");
    setZoneId("");
    setBuyerNote("");
    setOrderError(null);
    setOrderSuccess(null);
  }

  function submitOrder() {
    if (!selectedId) return;
    setOrderError(null);
    setOrderSuccess(null);
    placeOrder.mutate(
      {
        listingId: selectedId,
        quantity: Number(quantity),
        delivery_zone_id: zoneId || undefined,
        buyer_note: buyerNote || undefined,
      },
      {
        onSuccess: (order: MarketplaceOrder) => {
          setOrderSuccess(`Order ${order.reference} placed — the seller will fulfil it.`);
          setQuantity("1");
          setZoneId("");
          setBuyerNote("");
          void queryClient.invalidateQueries({ queryKey: ["marketplace", "listings"] });
        },
        onError: (error) => {
          setOrderError(error instanceof Error ? error.message : "Could not place the order.");
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Marketplace"
        title="Marketplace"
        description="Products and featured advertisements from businesses on BrathaMatu."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant={showOrders ? "primary" : "secondary"}
              onClick={() => setShowOrders((value) => !value)}
            >
              <Receipt className="h-4 w-4" /> My orders
            </Button>
            {canOrder ? null : <Badge tone="amber">Select a business workspace to buy</Badge>}
          </div>
        }
      />

      {showOrders ? (
        <Card title="My marketplace orders" icon={<Receipt />}>
          {myOrders.isLoading ? (
            <PageLoader label="Loading orders…" />
          ) : myOrders.isError ? (
            <Alert kind="error">Could not load your orders.</Alert>
          ) : (myOrders.data?.orders.length ?? 0) === 0 ? (
            <EmptyState
              title="No marketplace orders yet"
              description="Orders you place from the marketplace will appear here."
            />
          ) : (
            <Table headers={["Reference", "Listing", "Seller", "Qty", "Total", "Status", "Date"]}>
              {(myOrders.data?.orders ?? []).map((order) => (
                <tr key={order.id} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 font-medium text-ws-text">{order.reference}</td>
                  <td className="px-4 py-3 text-ws-muted">{order.listing?.title ?? "—"}</td>
                  <td className="px-4 py-3 text-ws-muted">
                    {order.tenant?.name ?? order.listing?.tenant?.name ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">{order.quantity}</td>
                  <td className="px-4 py-3 font-medium text-ws-text">
                    {formatMoney(order.total_amount, order.currency)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={orderStatusTone(order.status)}>{order.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {order.created_at ? formatDateTime(order.created_at) : "—"}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-56 flex-1">
              <Field
                label="Search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search listings…"
              />
            </div>
            <label className="flex items-center gap-2 pb-2 text-sm text-ws-muted">
              <input
                type="checkbox"
                checked={featuredOnly}
                onChange={(event) => {
                  setFeaturedOnly(event.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-ws-line-strong"
              />
              Featured only
            </label>
          </div>

          {listings.isLoading ? (
            <PageLoader label="Loading marketplace…" />
          ) : listings.isError ? (
            <Alert kind="error">Could not load the marketplace.</Alert>
          ) : (listings.data?.listings.length ?? 0) === 0 ? (
            <Card>
              <EmptyState
                title="No listings yet"
                description="Businesses that are activated on the marketplace will advertise their products here."
              />
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(listings.data?.listings ?? []).map((listing) => (
                <button
                  key={listing.id}
                  type="button"
                  onClick={() => openListing(listing)}
                  className="rounded-2xl border border-ws-line bg-ws-surface p-4 text-left transition-colors hover:border-ws-gold/50 hover:bg-ws-raised/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-display text-base font-semibold text-ws-text">
                      {listing.title}
                    </p>
                    {listing.is_featured ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ws-gold-soft px-2 py-0.5 text-[11px] font-semibold text-ws-gold">
                        <Star className="h-3 w-3" /> Featured
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-ws-muted">
                    <Store className="h-3.5 w-3.5" />
                    {listing.tenant?.name ?? "BrathaMatu seller"}
                  </p>
                  {listing.description ? (
                    <p className="mt-2 line-clamp-2 text-sm text-ws-muted">{listing.description}</p>
                  ) : null}
                  <div className="mt-3 flex items-center justify-between">
                    <span className="font-semibold text-ws-text">
                      {formatMoney(listing.price, listing.currency)}
                    </span>
                    <span className="text-xs text-ws-faint">
                      {listing.stock_quantity != null
                        ? `${listing.stock_quantity} in stock`
                        : "Made to order"}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {pagination && pagination.last_page > 1 ? (
            <div className="flex items-center justify-center gap-3">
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
        </>
      )}

      <Dialog open={selectedId !== null} onOpenChange={(next) => !next && setSelectedId(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{detail.data?.title ?? "Listing"}</DialogTitle>
            <DialogDescription>
              {detail.data?.tenant?.name ?? ""}
              {detail.data?.variant?.name ? ` · ${detail.data.variant.name}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detail.isLoading ? (
            <PageLoader label="Loading listing…" />
          ) : detail.isError || !detail.data ? (
            <Alert kind="error">Could not load this listing.</Alert>
          ) : (
            <div className="space-y-4">
              {detail.data.description ? (
                <p className="text-sm text-ws-muted">{detail.data.description}</p>
              ) : null}
              <div className="flex items-center justify-between rounded-xl bg-ws-sunken px-4 py-3">
                <span className="text-sm text-ws-muted">Price</span>
                <span className="font-display text-lg font-semibold text-ws-text">
                  {formatMoney(detail.data.price, detail.data.currency)}
                </span>
              </div>
              {detail.data.stock_quantity != null ? (
                <p className="text-xs text-ws-faint">
                  {detail.data.stock_quantity} available from the seller.
                </p>
              ) : null}

              {canOrder && detail.data.purchasable !== false ? (
                <div className="space-y-3 border-t border-ws-line pt-4">
                  <div className="grid grid-cols-2 gap-3">
                    <Field
                      label="Quantity"
                      type="number"
                      min="0.001"
                      step="any"
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                      required
                    />
                    {detail.data.delivery_zones.length > 0 ? (
                      <Select
                        label="Delivery zone"
                        value={zoneId}
                        onChange={(event) => setZoneId(event.target.value)}
                      >
                        <option value="">No delivery</option>
                        {detail.data.delivery_zones.map((zone) => (
                          <option key={zone.id} value={zone.id}>
                            {zone.name}
                            {zone.fee > 0 ? ` (+${formatMoney(zone.fee, zone.currency)})` : ""}
                          </option>
                        ))}
                      </Select>
                    ) : null}
                  </div>
                  <Field
                    label="Note to seller (optional)"
                    value={buyerNote}
                    onChange={(event) => setBuyerNote(event.target.value)}
                    placeholder="Delivery instructions, questions…"
                  />
                  {orderError ? <Alert kind="error">{orderError}</Alert> : null}
                  {orderSuccess ? <Alert kind="success">{orderSuccess}</Alert> : null}
                  <Button
                    className="w-full"
                    onClick={submitOrder}
                    loading={placeOrder.isPending}
                    disabled={!(Number(quantity) > 0)}
                  >
                    Place order ·{" "}
                    {formatMoney(detail.data.price * (Number(quantity) || 0), detail.data.currency)}
                  </Button>
                  <p className="text-center text-xs text-ws-faint">
                    The order is sent to {detail.data.tenant?.name ?? "the seller"} for fulfilment.
                  </p>
                </div>
              ) : (
                <Alert kind="info">
                  {canOrder
                    ? "This listing is not currently available for purchase."
                    : "Select a business workspace to place marketplace orders."}
                </Alert>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function MarketplacePage() {
  return (
    <AppShell>
      <MarketplaceBrowse />
    </AppShell>
  );
}
