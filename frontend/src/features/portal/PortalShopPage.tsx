import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageLoader,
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
import type { PortalProduct } from "../../lib/api/portal";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatMoney } from "../../lib/formatting";
import {
  useCreatePortalOrderRequest,
  usePortalOverview,
  usePortalProducts,
} from "../../lib/portal/hooks";
import { ClipboardList, PackageSearch, Plus } from "lucide-react";
import { PortalLayout } from "./PortalLayout";

export function PortalShopPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const overview = usePortalOverview(tenantId);
  const [orderCart, setOrderCart] = useState<Record<string, { name: string; qty: number }>>({});
  const [orderOpen, setOrderOpen] = useState(false);

  function addToOrder(product: PortalProduct, variantId: string, name: string) {
    setOrderCart((cart) => ({
      ...cart,
      [variantId]: { name, qty: (cart[variantId]?.qty ?? 0) + 1 },
    }));
    setOrderOpen(true);
  }

  const isCustomer = overview.data?.type === "customer";

  return (
    <PortalLayout>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">Shop</h1>
          <p className="mt-1 text-sm text-ws-muted">
            The same products available at the till — request items and the shop will confirm your
            order.
          </p>
        </div>

        {overview.isLoading ? (
          <PageLoader label="Loading…" />
        ) : overview.isError ? (
          <Alert kind="error">Could not load your portal.</Alert>
        ) : !isCustomer ? (
          <EmptyState
            title="Shop is for customers"
            description="Supplier accounts see purchase orders under Orders."
          />
        ) : (
          <>
            <ProductCatalogue
              tenantId={tenantId}
              onRequest={addToOrder}
              cartCount={Object.keys(orderCart).length}
              onOpenOrder={() => setOrderOpen(true)}
            />
            {orderOpen && (
              <OrderRequestDialog
                tenantId={tenantId ?? undefined}
                cart={orderCart}
                onChange={setOrderCart}
                onClose={() => setOrderOpen(false)}
              />
            )}
          </>
        )}
      </div>
    </PortalLayout>
  );
}

function ProductCatalogue({
  tenantId,
  onRequest,
  cartCount,
  onOpenOrder,
}: {
  tenantId: string | null;
  onRequest: (product: PortalProduct, variantId: string, name: string) => void;
  cartCount: number;
  onOpenOrder: () => void;
}) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const products = usePortalProducts(tenantId, debounced, page, Boolean(tenantId));

  return (
    <Card
      title="Products"
      icon={<PackageSearch />}
      actions={
        <div className="flex items-center gap-2">
          {cartCount > 0 && (
            <Button variant="secondary" onClick={onOpenOrder}>
              <ClipboardList className="h-4 w-4" /> Order request ({cartCount})
            </Button>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setDebounced(search.trim());
              setPage(1);
            }}
            className="flex gap-2"
          >
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search products…"
              className="h-9 w-44 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25 sm:w-56"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        </div>
      }
    >
      {products.isLoading ? (
        <PageLoader label="Loading products…" />
      ) : products.isError ? (
        <Alert kind="error">Could not load the product catalogue.</Alert>
      ) : (products.data?.products.length ?? 0) === 0 ? (
        <EmptyState title="No products found" description="Try a different search." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(products.data?.products ?? []).map((product) => (
              <ProductCard key={product.id} product={product} onRequest={onRequest} />
            ))}
          </div>
          {(products.data?.pagination?.last_page ?? 1) > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm text-ws-muted">
              <span>
                Page {products.data?.pagination?.current_page ?? page} of{" "}
                {products.data?.pagination?.last_page ?? 1}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= (products.data?.pagination?.last_page ?? 1)}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function ProductCard({
  product,
  onRequest,
}: {
  product: PortalProduct;
  onRequest: (product: PortalProduct, variantId: string, name: string) => void;
}) {
  const category =
    typeof product.category === "object" && product.category !== null
      ? product.category.name
      : (product.category ?? null);
  const variants = product.variants;

  return (
    <div className="rounded-xl border border-ws-line bg-ws-raised/40 p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-ws-text">{product.name}</p>
          <p className="mt-0.5 truncate text-xs text-ws-faint">
            {[category, product.brand].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
        {product.image_url && (
          <img
            src={product.image_url}
            alt=""
            className="h-10 w-10 shrink-0 rounded-lg object-cover"
          />
        )}
      </div>
      <div className="mt-3 space-y-1.5">
        {variants.length === 0 ? (
          <p className="text-xs text-ws-faint">Not currently sold</p>
        ) : (
          variants.slice(0, 3).map((variant) => (
            <div key={variant.id} className="flex items-center justify-between gap-2">
              <div className="min-w-0 text-xs">
                <span className="block truncate text-ws-muted">{variant.name}</span>
                {variant.selling_price !== null && (
                  <span
                    className={`font-medium ${variant.below_cost ? "text-ws-danger" : "text-ws-text"}`}
                    title={variant.below_cost ? "Selling price is at or below cost" : undefined}
                  >
                    {formatMoney(variant.selling_price)}
                  </span>
                )}
              </div>
              <Button
                variant="secondary"
                className="h-8 px-2.5 text-xs"
                onClick={() => onRequest(product, variant.id, `${product.name} — ${variant.name}`)}
              >
                <Plus className="h-3.5 w-3.5" /> Request
              </Button>
            </div>
          ))
        )}
        {variants.length > 3 && (
          <p className="text-[11px] text-ws-faint">+{variants.length - 3} more options</p>
        )}
      </div>
    </div>
  );
}

function OrderRequestDialog({
  tenantId,
  cart,
  onChange,
  onClose,
}: {
  tenantId: string | undefined;
  cart: Record<string, { name: string; qty: number }>;
  onChange: (cart: Record<string, { name: string; qty: number }>) => void;
  onClose: () => void;
}) {
  const submit = useCreatePortalOrderRequest(tenantId);
  const [note, setNote] = useState("");
  const [done, setDone] = useState(false);
  const entries = Object.entries(cart);

  function setQty(variantId: string, qty: number) {
    onChange({
      ...cart,
      [variantId]: { ...cart[variantId], qty: Math.max(0, qty) },
    });
  }

  function submitRequest() {
    const items = entries
      .filter(([, line]) => line.qty > 0)
      .map(([variant_id, line]) => ({ variant_id, quantity: line.qty }));
    if (items.length === 0) return;
    submit.mutate(
      { items, note: note.trim() || undefined },
      {
        onSuccess: () => {
          setDone(true);
          onChange({});
        },
      },
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Order request</DialogTitle>
          <DialogDescription>
            The shop will review your request and confirm availability and payment.
          </DialogDescription>
        </DialogHeader>
        {submit.isError && (
          <Alert kind="error">
            {submit.error instanceof ApiError
              ? submit.error.message
              : "Could not send the request."}
          </Alert>
        )}
        {done ? (
          <Alert kind="success">
            Request sent — the shop has been notified and will be in touch.
          </Alert>
        ) : entries.length === 0 ? (
          <EmptyState
            title="Nothing requested yet"
            description="Add products from the catalogue."
          />
        ) : (
          <div className="space-y-3">
            <ul className="space-y-2">
              {entries.map(([variantId, line]) => (
                <li
                  key={variantId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-ws-line px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm text-ws-text">{line.name}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="secondary"
                      className="h-8 w-8 px-0"
                      onClick={() => setQty(variantId, line.qty - 1)}
                    >
                      −
                    </Button>
                    <span className="w-8 text-center text-sm font-medium">{line.qty}</span>
                    <Button
                      variant="secondary"
                      className="h-8 w-8 px-0"
                      onClick={() => setQty(variantId, line.qty + 1)}
                    >
                      +
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <Field
              label="Note (optional)"
              name="order-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. deliver Friday, call when ready"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={submitRequest} loading={submit.isPending}>
                Send request
              </Button>
            </div>
          </div>
        )}
        {done && (
          <div className="flex justify-end">
            <Button onClick={onClose}>Done</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
