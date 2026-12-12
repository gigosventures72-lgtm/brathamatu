import { useMemo, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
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
import type { PortalOverview, PortalProduct } from "../../lib/api/portal";
import type { PosCustomer, PosSale } from "../../lib/api/pos";
import { useCurrentUser, useLogout } from "../../lib/auth/hooks";
import {
  buildDocumentHtml,
  documentFileName,
  downloadDocumentHtml,
  printDocumentHtml,
  shareDocumentHtml,
  type BrandedDocument,
} from "../../lib/documents/document";
import { fetchTenantBranding } from "../../lib/api/tenant-settings";
import { formatDate, formatDateTime, formatMoney } from "../../lib/formatting";
import {
  useCreatePortalOrderRequest,
  usePortalOverview,
  usePortalProducts,
  usePortalStatement,
} from "../../lib/portal/hooks";
import { useQuery } from "@tanstack/react-query";
import {
  ClipboardList,
  FileText,
  LogOut,
  PackageSearch,
  Plus,
  ShoppingBag,
  Truck,
} from "lucide-react";

export function PortalPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const overview = usePortalOverview(tenantId ?? null);

  if (isLoading || overview.isLoading) {
    return (
      <PortalShell userName={user?.name} tenantName={user?.current_tenant?.name}>
        <PageLoader label="Loading your portal…" />
      </PortalShell>
    );
  }

  if (overview.isError || !overview.data) {
    return (
      <PortalShell userName={user?.name} tenantName={user?.current_tenant?.name}>
        <Alert kind="error">
          {overview.error instanceof ApiError
            ? overview.error.message
            : "Your portal account is not linked yet. Ask the business to enable portal access for you."}
        </Alert>
      </PortalShell>
    );
  }

  return (
    <PortalShell userName={user?.name} tenantName={overview.data.tenant.name}>
      {overview.data.type === "customer" ? (
        <CustomerPortalDashboard data={overview.data} tenantId={tenantId} />
      ) : (
        <SupplierPortalDashboard data={overview.data} />
      )}
    </PortalShell>
  );
}

function PortalShell({
  userName,
  tenantName,
  children,
}: {
  userName?: string;
  tenantName?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const logout = useLogout();

  function signOut() {
    logout.mutate(undefined, { onSettled: () => router.navigate({ to: "/login" }) });
  }

  return (
    <div className="min-h-screen bg-ws-bg">
      <header className="sticky top-0 z-20 border-b border-ws-line bg-ws-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-ws-gold-soft">
              <span className="absolute inset-x-1.5 top-1.5 h-[2px] rounded-full bg-ws-gold" />
              <span className="absolute inset-x-1.5 top-[11px] h-[2px] rounded-full bg-ws-gold/70" />
              <span className="absolute left-1.5 top-[16px] h-[2px] w-2.5 rounded-full bg-ws-gold/45" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-ws-text">
                {tenantName ?? "Customer portal"}
              </p>
              <p className="text-[11px] text-ws-faint">Powered by BrathaMatu Technologies</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {userName && (
              <span className="hidden rounded-full bg-ws-sunken px-3 py-1 text-xs font-medium text-ws-muted sm:inline">
                {userName}
              </span>
            )}
            <Button variant="secondary" onClick={signOut} loading={logout.isPending}>
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}

function CustomerPortalDashboard({
  data,
  tenantId,
}: {
  data: Extract<PortalOverview, { type: "customer" }>;
  tenantId: string | undefined;
}) {
  const stats = data.stats;
  const [statementOpen, setStatementOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderCart, setOrderCart] = useState<Record<string, { name: string; qty: number }>>({});

  const recentSales = useMemo(() => data.sales.slice(0, 10), [data.sales]);
  const recentPayments = useMemo(() => data.payments.slice(0, 10), [data.payments]);

  function addToOrder(product: PortalProduct, variantId: string, name: string) {
    setOrderCart((cart) => ({
      ...cart,
      [variantId]: { name, qty: (cart[variantId]?.qty ?? 0) + 1 },
    }));
    setOrderOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold text-ws-text">
            Hello, {data.customer.name}
          </h1>
          <p className="mt-1 text-sm text-ws-muted">
            Your account with {data.tenant.name} — balances, purchases and orders in one place.
          </p>
        </div>
        <Button variant="secondary" onClick={() => setStatementOpen(true)}>
          <FileText className="h-4 w-4" /> Statement
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Amount owed"
          value={formatMoney(stats.balance)}
          accent={stats.balance > 0}
          hint={stats.balance > 0 ? "Please settle at your convenience" : "You're all paid up"}
        />
        <StatCard
          label="Credit limit"
          value={stats.credit_limit !== null ? formatMoney(stats.credit_limit) : "No limit"}
        />
        <StatCard label="Lifetime purchases" value={formatMoney(stats.lifetime_total)} />
        <StatCard label="Amount collected" value={formatMoney(stats.amount_collected)} />
      </div>
      {(stats.overdue_balance > 0 || stats.overdue_sales > 0) && (
        <Alert kind="warning">
          You have {formatMoney(stats.overdue_balance)} overdue across {stats.overdue_sales}{" "}
          {stats.overdue_sales === 1 ? "invoice" : "invoices"}. Please settle at your earliest
          convenience.
        </Alert>
      )}

      <ProductCatalogue
        tenantId={tenantId}
        onRequest={addToOrder}
        cartCount={Object.keys(orderCart).length}
        onOpenOrder={() => setOrderOpen(true)}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Recent purchases" icon={<ShoppingBag />}>
          {recentSales.length === 0 ? (
            <EmptyState
              title="No purchases yet"
              description="Purchases you make at the till or through the shop will appear here."
            />
          ) : (
            <Table headers={["Date", "Reference", "Total", "Paid", "Balance", "Status"]}>
              {recentSales.map((sale) => (
                <SaleRow key={sale.id} sale={sale} />
              ))}
            </Table>
          )}
        </Card>

        <Card title="Recent payments" icon={<ClipboardList />}>
          {recentPayments.length === 0 ? (
            <EmptyState
              title="No payments yet"
              description="Payments you make towards your account will appear here."
            />
          ) : (
            <Table headers={["Date", "Method", "Amount", "Reference", "Status"]}>
              {recentPayments.map((payment) => (
                <tr key={payment.id} className="hover:bg-ws-raised/50">
                  <td className="px-4 py-3 text-ws-muted">
                    {payment.created_at ? formatDateTime(payment.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium text-ws-text capitalize">{payment.method}</span>
                    {payment.collection_type === "credit_collection" && (
                      <span className="ml-2">
                        <Badge tone="blue">credit collection</Badge>
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-ws-text">
                    {formatMoney(payment.amount)}
                  </td>
                  <td className="px-4 py-3 text-ws-muted">
                    {payment.reference ?? payment.sale_reference ?? "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={payment.status === "completed" ? "green" : "gray"}>
                      {payment.status ?? "recorded"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {statementOpen && data.customer && (
        <PortalStatementDialog
          tenantId={tenantId}
          tenantName={data.tenant.name}
          customer={data.customer}
          onClose={() => setStatementOpen(false)}
        />
      )}
      {orderOpen && (
        <OrderRequestDialog
          tenantId={tenantId}
          cart={orderCart}
          onChange={setOrderCart}
          onClose={() => setOrderOpen(false)}
        />
      )}
    </div>
  );
}

function SaleRow({ sale }: { sale: PosSale }) {
  return (
    <tr className="hover:bg-ws-raised/50">
      <td className="px-4 py-3 text-ws-muted">
        {sale.created_at ? formatDateTime(sale.created_at) : "—"}
      </td>
      <td className="px-4 py-3 font-medium text-ws-text">{sale.reference}</td>
      <td className="px-4 py-3 text-ws-muted">{formatMoney(sale.total_amount)}</td>
      <td className="px-4 py-3 text-ws-muted">{formatMoney(sale.amount_paid ?? 0)}</td>
      <td className="px-4 py-3">
        {(sale.balance_due ?? 0) > 0 ? (
          <span className="font-medium text-ws-danger">{formatMoney(sale.balance_due ?? 0)}</span>
        ) : (
          <span className="text-ws-faint">—</span>
        )}
      </td>
      <td className="px-4 py-3">
        <Badge tone={sale.payment_status === "paid" ? "green" : "amber"}>
          {sale.payment_status ?? "recorded"}
        </Badge>
      </td>
    </tr>
  );
}

function ProductCatalogue({
  tenantId,
  onRequest,
  cartCount,
  onOpenOrder,
}: {
  tenantId: string | undefined;
  onRequest: (product: PortalProduct, variantId: string, name: string) => void;
  cartCount: number;
  onOpenOrder: () => void;
}) {
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const products = usePortalProducts(tenantId ?? null, debounced, page, Boolean(tenantId));

  return (
    <Card
      title="Shop products"
      description="The same products available at the till — request items and the shop will confirm your order."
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
              className="h-9 w-44 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 text-sm text-ws-text placeholder:text-ws-faint focus:border-ws-gold/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25 sm:w-56"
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
                  <span className="font-medium text-ws-text">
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

function PortalStatementDialog({
  tenantId,
  tenantName,
  customer,
  onClose,
}: {
  tenantId: string | undefined;
  tenantName: string;
  customer: PosCustomer;
  onClose: () => void;
}) {
  const statementQuery = usePortalStatement(tenantId);
  const statement = statementQuery.data;
  const [docError, setDocError] = useState<string | null>(null);

  const brandingQuery = useQuery({
    queryKey: ["tenants", tenantId, "settings", "branding"],
    queryFn: () => fetchTenantBranding(tenantId as string),
    enabled: Boolean(tenantId) && statement !== undefined,
    retry: false,
  });

  function buildDoc(): { doc: BrandedDocument; html: string; fileName: string } | null {
    if (!statement) return null;
    const currency = statement.currency;
    const doc: BrandedDocument = {
      kind: "CUSTOMER STATEMENT",
      reference: `STMT-${customer.id.slice(0, 8).toUpperCase()}`,
      date: statement.generated_at ? formatDateTime(statement.generated_at) : null,
      partyLabel: "Customer",
      partyName: customer.name,
      partyLines: [customer.phone, customer.email, customer.address].filter(
        (line): line is string => Boolean(line),
      ),
      metaRows: [
        {
          label: "Closing balance",
          value: formatMoney(statement.totals.closing_balance, currency),
        },
        { label: "Period", value: "All transactions to date" },
      ],
      lines: [],
      ledger: {
        headers: ["Date", "Description", "Debit", "Credit", "Balance"],
        rows: statement.entries.map((entry) => ({
          date: entry.date ? formatDate(entry.date) : "—",
          description: entry.description,
          debit: entry.debit > 0 ? formatMoney(entry.debit, currency) : "",
          credit: entry.credit > 0 ? formatMoney(entry.credit, currency) : "",
          balance: formatMoney(entry.balance, currency),
        })),
      },
      totals: [
        { label: "Total billed", value: formatMoney(statement.totals.billed, currency) },
        { label: "Total paid", value: formatMoney(statement.totals.paid, currency) },
        {
          label: "Closing balance",
          value: formatMoney(statement.totals.closing_balance, currency),
          strong: true,
        },
      ],
      currency,
      wide: true,
    };
    return {
      doc,
      html: buildDocumentHtml(doc, brandingQuery.data, tenantName),
      fileName: documentFileName(doc),
    };
  }

  function withDoc(action: "print" | "download" | "share") {
    setDocError(null);
    const built = buildDoc();
    if (!built) {
      setDocError("Statement is still loading — try again in a moment.");
      return;
    }
    const title = `${built.doc.kind} ${built.doc.reference}`;
    if (action === "print") {
      const win = printDocumentHtml(title, built.html);
      if (!win) setDocError("Pop-ups are blocked. Allow pop-ups to print documents.");
    } else if (action === "download") {
      downloadDocumentHtml(built.fileName, built.html);
    } else {
      void shareDocumentHtml(title, built.html, `${title} — ${customer.name}`, built.fileName).then(
        (result) => {
          if (result === "failed") {
            setDocError("Could not share the statement. Try downloading it instead.");
          }
        },
      );
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Statement — {customer.name}</DialogTitle>
          <DialogDescription>
            Your purchases, returns, refunds and payments in date order.
          </DialogDescription>
        </DialogHeader>

        {statementQuery.isLoading && <PageLoader label="Building statement…" />}
        {statementQuery.isError && (
          <Alert kind="error">
            {statementQuery.error instanceof ApiError
              ? statementQuery.error.message
              : "Could not build the statement."}
          </Alert>
        )}
        {docError && <Alert kind="error">{docError}</Alert>}

        {statement && (
          <>
            <dl className="grid grid-cols-2 gap-3 rounded-xl bg-ws-sunken/60 p-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-ws-faint">Billed</dt>
                <dd className="font-medium">
                  {formatMoney(statement.totals.billed, statement.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ws-faint">Paid</dt>
                <dd className="font-medium">
                  {formatMoney(statement.totals.paid, statement.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ws-faint">Returned</dt>
                <dd className="font-medium">
                  {formatMoney(statement.totals.returned, statement.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ws-faint">Balance</dt>
                <dd className="font-semibold">
                  {formatMoney(statement.totals.closing_balance, statement.currency)}
                </dd>
              </div>
            </dl>
            <div className="max-h-72 overflow-y-auto rounded-xl border border-ws-line">
              <Table headers={["Date", "Description", "Debit", "Credit", "Balance"]}>
                {statement.entries.map((entry, index) => (
                  <tr
                    key={`${entry.reference ?? "entry"}-${index}`}
                    className="hover:bg-ws-raised/50"
                  >
                    <td className="px-3 py-2 text-xs text-ws-muted">
                      {entry.date ? formatDate(entry.date) : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs text-ws-text">{entry.description}</td>
                    <td className="px-3 py-2 text-xs">
                      {entry.debit > 0 ? formatMoney(entry.debit, statement.currency) : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {entry.credit > 0 ? formatMoney(entry.credit, statement.currency) : "—"}
                    </td>
                    <td className="px-3 py-2 text-xs font-medium">
                      {formatMoney(entry.balance, statement.currency)}
                    </td>
                  </tr>
                ))}
              </Table>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => withDoc("print")}>
                Print
              </Button>
              <Button variant="secondary" onClick={() => withDoc("download")}>
                Download
              </Button>
              <Button variant="secondary" onClick={() => withDoc("share")}>
                Share
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SupplierPortalDashboard({
  data,
}: {
  data: Extract<PortalOverview, { type: "supplier" }>;
}) {
  const [openPurchase, setOpenPurchase] = useState<(typeof data.purchases)[number] | null>(null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-ws-text">{data.supplier.name}</h1>
        <p className="mt-1 text-sm text-ws-muted">
          Purchase orders and deliveries from {data.tenant.name}.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total orders" value={String(data.stats.total_purchases)} />
        <StatCard label="Open orders" value={String(data.stats.open_orders)} />
        <StatCard label="Lifetime value" value={formatMoney(data.stats.lifetime_total)} />
        <StatCard
          label="Last order"
          value={data.stats.last_order_at ? formatDate(data.stats.last_order_at) : "—"}
        />
      </div>

      <Card title="Purchase orders" icon={<Truck />}>
        {data.purchases.length === 0 ? (
          <EmptyState
            title="No purchase orders yet"
            description="Orders the shop places with you will appear here."
          />
        ) : (
          <Table headers={["Reference", "Date", "Items", "Total", "Status", ""]}>
            {data.purchases.map((purchase) => (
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
                <td className="px-4 py-3 text-right">
                  <Button
                    variant="secondary"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => setOpenPurchase(purchase)}
                  >
                    Details
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Dialog open={openPurchase !== null} onOpenChange={(next) => !next && setOpenPurchase(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Order {openPurchase?.reference}</DialogTitle>
            <DialogDescription>
              {openPurchase?.created_at ? formatDateTime(openPurchase.created_at) : ""}
              {openPurchase?.notes ? ` — ${openPurchase.notes}` : ""}
            </DialogDescription>
          </DialogHeader>
          {openPurchase && (
            <>
              <Table headers={["Item", "Qty", "Unit", "Unit cost", "Total"]}>
                {openPurchase.items.map((item, index) => (
                  <tr key={`${item.product_name}-${index}`}>
                    <td className="px-3 py-2 text-sm text-ws-text">
                      {item.product_name}
                      {item.sku ? <span className="text-ws-faint"> · {item.sku}</span> : null}
                    </td>
                    <td className="px-3 py-2 text-sm">{item.quantity}</td>
                    <td className="px-3 py-2 text-sm text-ws-muted">{item.unit}</td>
                    <td className="px-3 py-2 text-sm">
                      {formatMoney(item.unit_cost, openPurchase.currency)}
                    </td>
                    <td className="px-3 py-2 text-sm font-medium">
                      {formatMoney(item.line_total, openPurchase.currency)}
                    </td>
                  </tr>
                ))}
              </Table>
              <dl className="ml-auto w-fit space-y-1 text-sm">
                <div className="flex justify-between gap-6">
                  <dt className="text-ws-muted">Subtotal</dt>
                  <dd>{formatMoney(openPurchase.subtotal, openPurchase.currency)}</dd>
                </div>
                <div className="flex justify-between gap-6">
                  <dt className="text-ws-muted">Tax</dt>
                  <dd>{formatMoney(openPurchase.tax_amount, openPurchase.currency)}</dd>
                </div>
                <div className="flex justify-between gap-6 font-semibold">
                  <dt>Total</dt>
                  <dd>{formatMoney(openPurchase.total_amount, openPurchase.currency)}</dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
