import { useMemo, useState } from "react";
import { Link, useParams } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  Coins,
  Download,
  Eye,
  FileText,
  HandCoins,
  Hash,
  KeyRound,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  Share2,
  Star,
  User,
  Wallet,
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
import { useQuery } from "@tanstack/react-query";
import { fetchTenantBranding } from "../../lib/api/tenant-settings";
import {
  buildDocumentHtml,
  documentFileName,
  downloadDocumentHtml,
  printDocumentHtml,
  shareDocumentHtml,
  type BrandedDocument,
} from "../../lib/documents/document";
import { buildReceiptHtml } from "../../lib/documents/receipt";
import {
  printReceiptDocument,
  resolvePosDevices,
} from "../../lib/pos/deviceConfig";
import { formatDate, formatDateTime, formatMoney } from "../../lib/formatting";
import type { PosCustomer, PosSale } from "../../lib/api/pos";
import {
  usePosCustomerProfile,
  usePosCustomerStatement,
  usePosDevicesConfig,
  useUpdatePosCustomer,
} from "../../lib/pos/hooks";
import {
  CollectPaymentDialog,
  NewCreditSaleDialog,
  RecordCustomerPaymentDialog,
} from "./PosCreditDialogs";
import { PortalAccessDialog } from "./PortalAccessDialog";
import { MPESA_CHANNEL_LABELS } from "./MpesaChannelSelect";
import { AdjustPointsDialog } from "./PosLoyaltyPage";
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function paymentStatusTone(status: string | null | undefined): "green" | "amber" | "red" | "gray" {
  if (status === "paid") return "green";
  if (status === "partial") return "amber";
  if (status === "unpaid") return "red";
  return "gray";
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: "Cash",
  mpesa: "M-Pesa",
  card: "Card",
  credit: "Credit",
};

const LOYALTY_TYPE_LABELS: Record<string, string> = {
  earn: "Points earned",
  redeem: "Points redeemed",
  adjust_credit: "Manual credit",
  adjust_debit: "Manual debit",
  reversal: "Sale void reversal",
};

export function PosCustomerProfilePage() {
  const params = useParams({ strict: false }) as { customerId?: string };
  const { data: user, isLoading: userLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canSell = permissions.includes("pos.sales.create") || permissions.includes("pos.manage");
  const canManage = permissions.includes("pos.manage");
  // Editing customer details and the credit limit is a tenant-admin action.
  const canAdminister = permissions.includes("tenant.users.manage");
  const displayPhone = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskPhoneNumber(value) || null : (value ?? null);
  const displayEmail = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskEmail(value) || null : (value ?? null);

  const [saleDialogOpen, setSaleDialogOpen] = useState(false);
  const [collectSale, setCollectSale] = useState<PosSale | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [portalOpen, setPortalOpen] = useState(false);
  const [loyaltyAdjustOpen, setLoyaltyAdjustOpen] = useState(false);

  const profileQuery = usePosCustomerProfile(
    canSell || canManage ? tenantId : undefined,
    params.customerId,
  );
  const profile = profileQuery.data;
  const customer = profile?.customer;
  const stats = profile?.stats;

  const openSales = useMemo(
    () =>
      (profile?.sales ?? []).filter(
        (sale) =>
          (sale.status === "completed" || sale.status === "partially_returned") &&
          (sale.balance_due ?? 0) > 0.004,
      ),
    [profile?.sales],
  );

  if (userLoading || profileQuery.isLoading) return <PageLoader label="Loading customer…" />;

  if (!canSell && !canManage) {
    return (
      <div className="space-y-6">
        <PageHeader title="Customer profile" description="Customer credit and sales history." />
        <EmptyState
          title="No access"
          description="You do not have permission to view POS customers. Ask a manager for access."
        />
      </div>
    );
  }

  if (profileQuery.isError || !profile || !customer) {
    return (
      <div className="space-y-6">
        <PageHeader title="Customer profile" description="Customer credit and sales history." />
        <Alert kind="error">
          {profileQuery.error instanceof ApiError
            ? profileQuery.error.message
            : "Could not load this customer."}
        </Alert>
      </div>
    );
  }

  const balance = stats?.balance ?? 0;
  const limit = stats?.credit_limit ?? null;
  const currency = profile.sales[0]?.currency ?? "KES";

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Point of sale"
        title={customer.name}
        description={
          [
            customer.customer_number ? `Customer no. ${customer.customer_number}` : null,
            displayPhone(customer.phone),
            displayEmail(customer.email),
            customer.address,
          ]
            .filter(Boolean)
            .join(" · ") || "Customer profile"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/pos/customers"
              className="inline-flex items-center gap-2 rounded-full border border-ws-line-strong bg-ws-raised/60 px-4 py-2 text-sm font-medium text-ws-text transition-colors hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
            >
              <ArrowLeft className="h-4 w-4" /> Customers
            </Link>
            {canAdminister && (
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" /> Edit details
              </Button>
            )}
            {canManage && (
              <Button variant="secondary" onClick={() => setPortalOpen(true)}>
                <KeyRound className="h-4 w-4" /> Portal access
              </Button>
            )}
            {canSell && (
              <>
                <Button variant="secondary" onClick={() => setPaymentOpen(true)}>
                  <HandCoins className="h-4 w-4" /> Record payment
                </Button>
                <Button onClick={() => setSaleDialogOpen(true)}>
                  <Plus className="h-4 w-4" /> New credit sale
                </Button>
              </>
            )}
            <Button variant="secondary" onClick={() => setStatementOpen(true)}>
              <FileText className="h-4 w-4" /> Statement
            </Button>
          </div>
        }
      />

      {!customer.active && (
        <Alert kind="warning">
          This customer is inactive — they cannot be sold to on credit until reactivated.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Amount owed"
          value={
            balance > 0.004
              ? formatMoney(balance, currency)
              : balance < -0.004
                ? `${formatMoney(-balance, currency)} in credit`
                : formatMoney(0, currency)
          }
          icon={<HandCoins />}
          loading={profileQuery.isLoading}
          to="#outstanding"
        />
        <StatCard
          label="Credit limit"
          value={
            limit !== null
              ? `${formatMoney(limit, currency)} · ${formatMoney(Math.max(0, stats?.available_credit ?? 0), currency)} available`
              : "No limit"
          }
          icon={<Wallet />}
          loading={profileQuery.isLoading}
          to="#details"
        />
        <StatCard
          label="Overdue"
          value={
            (stats?.overdue_balance ?? 0) > 0.004
              ? `${formatMoney(stats?.overdue_balance ?? 0, currency)} · ${stats?.overdue_sales ?? 0} sale${(stats?.overdue_sales ?? 0) === 1 ? "" : "s"}`
              : "Nothing overdue"
          }
          icon={<AlertTriangle />}
          loading={profileQuery.isLoading}
          to="#outstanding"
        />
        <StatCard
          label="Lifetime spent"
          value={formatMoney(stats?.lifetime_total ?? 0, currency)}
          icon={<Receipt />}
          loading={profileQuery.isLoading}
          to="#sales"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <div id="outstanding" style={{ scrollMarginTop: 80 }}>
            <Card
              title="Outstanding credit sales"
              description="Sales with an unpaid or partially paid balance."
            >
              {openSales.length === 0 ? (
                <EmptyState
                  title="No outstanding balance"
                  description="This customer has no unpaid credit sales."
                />
              ) : (
                <Table headers={["Reference", "Date", "Channel", "Total", "Balance", ""]}>
                  {openSales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-ws-raised/50">
                      <td className="px-4 py-3">
                        <div className="font-medium">{sale.reference}</div>
                        {sale.external_reference && (
                          <div className="text-xs text-ws-faint">Ref {sale.external_reference}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ws-muted">
                        {sale.created_at ? formatDateTime(sale.created_at) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        {sale.channel ?? (sale.source === "external" ? "External" : "POS")}
                      </td>
                      <td className="px-4 py-3">{formatMoney(sale.total_amount, sale.currency)}</td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentStatusTone(sale.payment_status)}>
                          {formatMoney(sale.balance_due ?? 0, sale.currency)} due
                        </Badge>
                        <div className="mt-1 text-xs">
                          {sale.is_overdue ? (
                            <span className="font-medium text-ws-danger">
                              {sale.overdue_days ?? 0}d overdue
                            </span>
                          ) : sale.due_date ? (
                            <span className="text-ws-faint">due {sale.due_date}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canSell && (
                          <Button variant="secondary" onClick={() => setCollectSale(sale)}>
                            Collect
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>

          <div id="sales" style={{ scrollMarginTop: 80 }}>
            <Card title="Sales history" description="Every recorded sale for this customer.">
              {profile.sales.length === 0 ? (
                <EmptyState
                  title="No sales yet"
                  description="Sales will appear here once recorded."
                />
              ) : (
                <Table
                  headers={[
                    "Reference",
                    "Receipt",
                    "Date",
                    "Channel",
                    "Total",
                    "Paid",
                    "Balance",
                    "Status",
                  ]}
                >
                  {profile.sales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-ws-raised/50">
                      <td className="px-4 py-3 font-medium">{sale.reference}</td>
                      <td className="px-4 py-3">
                        <SaleReceiptActions
                          sale={sale}
                          tenantId={tenantId}
                          tenantName={user?.current_tenant?.name ?? "BrathaMatu"}
                        />
                      </td>
                      <td className="px-4 py-3 text-ws-muted">
                        {sale.created_at ? formatDateTime(sale.created_at) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        {sale.channel ?? (sale.source === "external" ? "External" : "POS")}
                      </td>
                      <td className="px-4 py-3">{formatMoney(sale.total_amount, sale.currency)}</td>
                      <td className="px-4 py-3">
                        {formatMoney(sale.amount_paid ?? 0, sale.currency)}
                      </td>
                      <td className="px-4 py-3">
                        {(sale.balance_due ?? 0) > 0.004 ? (
                          <span className="font-medium text-ws-danger">
                            {formatMoney(sale.balance_due ?? 0, sale.currency)}
                          </span>
                        ) : (
                          <span className="text-ws-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentStatusTone(sale.payment_status)}>
                          {sale.payment_status ?? sale.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </Table>
              )}
            </Card>
          </div>

          <Card
            title="Payment history"
            description="Every collection recorded against this customer."
          >
            {profile.payments.length === 0 ? (
              <EmptyState title="No payments yet" description="Collections will appear here." />
            ) : (
              <Table headers={["Date", "Sale", "Method", "Amount", "Reference", "By"]}>
                {profile.payments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-ws-raised/50">
                    <td className="px-4 py-3 text-ws-muted">
                      {payment.created_at ? formatDateTime(payment.created_at) : "—"}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {payment.sale_reference ?? "Account payment"}
                    </td>
                    <td className="px-4 py-3">
                      {PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}
                      {payment.method === "mpesa" && payment.mpesa_channel && (
                        <span className="ml-1 text-ws-faint">
                          · {MPESA_CHANNEL_LABELS[payment.mpesa_channel]}
                        </span>
                      )}
                      {payment.collection_type === "credit_collection" && (
                        <span className="ml-2">
                          <Badge tone="blue">credit collection</Badge>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {formatMoney(payment.amount, currency)}
                    </td>
                    <td className="px-4 py-3 text-ws-muted">{payment.reference ?? "—"}</td>
                    <td className="px-4 py-3 text-ws-muted">{payment.collected_by ?? "—"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-4">
          {(customer.reward_member || profile.loyalty) && (
            <Card
              title="Loyalty points"
              description="Reward scheme balance and recent activity."
              icon={<Coins />}
              actions={
                canManage && customer.reward_member ? (
                  <Button variant="secondary" onClick={() => setLoyaltyAdjustOpen(true)}>
                    Adjust
                  </Button>
                ) : undefined
              }
            >
              {!customer.reward_member ? (
                <p className="text-sm text-ws-muted">
                  This customer is not enrolled in the reward scheme — enrol them to start
                  earning points.
                </p>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-display text-2xl font-semibold text-ws-text tabular-nums">
                      {customer.points_balance.toLocaleString()}
                    </span>
                    <span className="text-xs text-ws-faint">points</span>
                  </div>
                  {profile.loyalty?.config.enabled && (
                    <p className="text-xs text-ws-muted">
                      Earn 1 point per {formatMoney(profile.loyalty.config.earn_amount, currency)}{" "}
                      · worth {formatMoney(profile.loyalty.config.point_value, currency)} each ·
                      min redeem {profile.loyalty.config.min_redeem_points}
                    </p>
                  )}
                  {!profile.loyalty?.config.enabled && (
                    <p className="text-xs text-ws-muted">
                      The loyalty programme is disabled — points are frozen until it is enabled.
                    </p>
                  )}
                  {(profile.loyalty?.entries.length ?? 0) > 0 && (
                    <ul className="divide-y divide-ws-line">
                      {profile.loyalty!.entries.slice(0, 8).map((entry) => (
                        <li key={entry.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                          <div className="min-w-0">
                            <div className="font-medium text-ws-text">
                              {LOYALTY_TYPE_LABELS[entry.type] ?? entry.type}
                              {entry.sale_reference && (
                                <span className="ml-1.5 text-xs font-normal text-ws-faint">
                                  {entry.sale_reference}
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs text-ws-faint">
                              {[entry.note, entry.created_at ? formatDate(entry.created_at) : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                          <Badge tone={entry.points >= 0 ? "green" : "amber"}>
                            {entry.points > 0 ? "+" : ""}
                            {entry.points.toLocaleString()}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </Card>
          )}
          <div id="details" style={{ scrollMarginTop: 80 }}>
            <Card title="Profile details" description="Contact, credit and account information.">
              <dl className="space-y-3 text-sm">
                <div className="flex items-start gap-3">
                  <User className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Name</dt>
                    <dd className="font-medium text-ws-text">{customer.name}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Hash className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Customer number</dt>
                    <dd className="font-medium text-ws-text">
                      {customer.customer_number ?? "—"}
                    </dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Phone</dt>
                    <dd className="text-ws-text">{displayPhone(customer.phone) ?? "—"}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Mail className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Email</dt>
                    <dd className="text-ws-text">{displayEmail(customer.email) ?? "—"}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Address</dt>
                    <dd className="text-ws-text">{customer.address ?? "—"}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Customer since</dt>
                    <dd className="text-ws-text">
                      {customer.created_at ? formatDate(customer.created_at) : "—"}
                    </dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Loyalty ID</dt>
                    <dd className="text-ws-text">{customer.loyalty_id ?? "—"}</dd>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Star className="mt-0.5 h-4 w-4 shrink-0 text-ws-faint" />
                  <div>
                    <dt className="text-xs text-ws-faint">Reward scheme</dt>
                    <dd className="text-ws-text">
                      {customer.reward_member ? <Badge tone="green">Member</Badge> : "Not enrolled"}
                    </dd>
                  </div>
                </div>
                <div className="border-t border-ws-line pt-3">
                  <dt className="text-xs text-ws-faint">Credit limit</dt>
                  <dd className="font-medium text-ws-text">
                    {limit !== null ? formatMoney(limit, currency) : "No limit"}
                  </dd>
                  {customer.notes && (
                    <p className="mt-2 whitespace-pre-wrap text-xs text-ws-muted">
                      {customer.notes}
                    </p>
                  )}
                </div>
              </dl>
            </Card>
          </div>
        </div>
      </div>

      <NewCreditSaleDialog
        tenantId={tenantId}
        open={saleDialogOpen}
        onOpenChange={setSaleDialogOpen}
        defaultCustomer={customer}
      />
      <CollectPaymentDialog
        tenantId={tenantId}
        sale={collectSale}
        onClose={() => setCollectSale(null)}
      />
      {paymentOpen && customer && (
        <RecordCustomerPaymentDialog
          tenantId={tenantId}
          customer={customer}
          currency={currency}
          onClose={() => setPaymentOpen(false)}
        />
      )}
      {statementOpen && customer && (
        <CustomerStatementDialog
          tenantId={tenantId}
          tenantName={user?.current_tenant?.name ?? "BrathaMatu"}
          customer={customer}
          onClose={() => setStatementOpen(false)}
        />
      )}
      {editOpen && customer && (
        <EditCustomerDialog
          tenantId={tenantId}
          customer={customer}
          canManage={canAdminister}
          onClose={() => setEditOpen(false)}
        />
      )}
      {portalOpen && customer && (
        <PortalAccessDialog
          kind="customer"
          tenantId={tenantId}
          recordId={customer.id}
          recordName={customer.name}
          recordEmail={customer.email}
          hasAccess={customer.portal_access === true}
          onClose={() => setPortalOpen(false)}
        />
      )}
      {loyaltyAdjustOpen && customer && (
        <AdjustPointsDialog
          customer={customer}
          tenantId={tenantId ?? ""}
          onClose={() => setLoyaltyAdjustOpen(false)}
        />
      )}
    </div>
  );
}

function EditCustomerDialog({
  tenantId,
  customer,
  canManage,
  onClose,
}: {
  tenantId: string | undefined;
  customer: NonNullable<ReturnType<typeof usePosCustomerProfile>["data"]>["customer"];
  canManage: boolean;
  onClose: () => void;
}) {
  const updateCustomer = useUpdatePosCustomer(tenantId);
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [loyaltyId, setLoyaltyId] = useState(customer.loyalty_id ?? "");
  const [rewardMember, setRewardMember] = useState(customer.reward_member === true);
  const [creditLimit, setCreditLimit] = useState(
    customer.credit_limit !== null && customer.credit_limit !== undefined
      ? String(customer.credit_limit)
      : "",
  );
  const [notes, setNotes] = useState(customer.notes ?? "");
  const [active, setActive] = useState(customer.active);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    const trimmedLimit = creditLimit.trim();
    const parsedLimit = trimmedLimit === "" ? null : Number(trimmedLimit);
    if (parsedLimit !== null && (!Number.isFinite(parsedLimit) || parsedLimit < 0)) {
      setError("Enter a credit limit of zero or more, or leave blank for no limit.");
      return;
    }
    if (!name.trim()) {
      setError("Customer name is required.");
      return;
    }

    updateCustomer.mutate(
      {
        customerId: customer.id,
        input: {
          name: name.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          address: address.trim() || null,
          loyalty_id: loyaltyId.trim() || undefined,
          reward_member: rewardMember,
          credit_limit: parsedLimit,
          notes: notes.trim() || undefined,
          ...(canManage ? { active } : {}),
        },
      },
      {
        onSuccess: onClose,
        onError: (err) => setError(errorText(err, "Could not update the customer.")),
      },
    );
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit customer — {customer.name}</DialogTitle>
          <DialogDescription>Contact details, credit limit and account status.</DialogDescription>
        </DialogHeader>

        {error && <Alert kind="error">{error}</Alert>}

        {customer.customer_number && (
          <p className="text-sm text-ws-muted">
            Customer no. <span className="font-medium text-ws-text">{customer.customer_number}</span>
            {" — "}permanent tracking number, it cannot be changed.
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Name"
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
          <Field
            label="Phone"
            name="phone"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
          <Field
            label="Email"
            name="email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Field
            label="Address"
            name="address"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <Field
            label="Loyalty ID"
            name="loyalty_id"
            value={loyaltyId}
            onChange={(event) => setLoyaltyId(event.target.value)}
          />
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
        </div>
        <Field
          label="Notes"
          name="notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Optional notes about this customer…"
        />
        <label className="flex items-center gap-2 text-sm text-ws-text">
          <input
            type="checkbox"
            checked={rewardMember}
            onChange={(event) => setRewardMember(event.target.checked)}
            className="h-4 w-4 rounded border-ws-line-strong"
          />
          Enrolled in the reward scheme
        </label>
        {canManage && (
          <label className="flex items-center gap-2 text-sm text-ws-text">
            <input
              type="checkbox"
              checked={active}
              onChange={(event) => setActive(event.target.checked)}
              className="h-4 w-4 rounded border-ws-line-strong"
            />
            Customer is active (can buy on credit)
          </label>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={updateCustomer.isPending}>
            Save changes
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CustomerStatementDialog({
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
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const rangeInvalid = Boolean(fromDate && toDate && fromDate > toDate);
  const range =
    !rangeInvalid && (fromDate || toDate)
      ? { from: fromDate || undefined, to: toDate || undefined }
      : undefined;
  const statementQuery = usePosCustomerStatement(tenantId, customer.id, range);
  const statement = statementQuery.data;
  const [shareState, setShareState] = useState<string | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ title: string; html: string } | null>(null);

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
        {
          label: "Period",
          value:
            statement.period?.from || statement.period?.to
              ? `${statement.period.from ? formatDate(statement.period.from) : "…"} → ${statement.period.to ? formatDate(statement.period.to) : "…"}`
              : "All transactions to date",
        },
      ],
      lines: [],
      ledger: {
        headers: ["Date", "Description", "Debit", "Credit", "Balance"],
        rows: [
          ...(statement.period?.from && statement.period.opening_balance
            ? [
                {
                  date: formatDate(statement.period.from),
                  description: "Opening balance",
                  debit: "",
                  credit: "",
                  balance: formatMoney(statement.period.opening_balance, currency),
                },
              ]
            : []),
          ...statement.entries.map((entry) => ({
            date: entry.date ? formatDate(entry.date) : "—",
            description: entry.description,
            debit: entry.debit > 0 ? formatMoney(entry.debit, currency) : "",
            credit: entry.credit > 0 ? formatMoney(entry.credit, currency) : "",
            balance: formatMoney(entry.balance, currency),
          })),
        ],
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
    const html = buildDocumentHtml(doc, brandingQuery.data, tenantName);
    return { doc, html, fileName: documentFileName(doc) };
  }

  function withDoc(action: "print" | "download" | "share") {
    setDocError(null);
    setShareState(null);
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
      void shareDocumentHtml(
        title,
        built.html,
        `${title} — ${customer.name} — balance ${formatMoney(statement?.totals.closing_balance ?? 0, statement?.currency ?? "KES")}`,
        built.fileName,
      ).then((result) => {
        if (result === "copied") {
          setShareState("Sharing is not supported here — details copied to clipboard.");
        } else if (result === "downloaded") {
          setShareState("Sharing is not supported here — document downloaded instead.");
        } else if (result === "failed") {
          setDocError("Could not share the statement. Try downloading it instead.");
        }
      });
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Customer statement — {customer.name}</DialogTitle>
          <DialogDescription>
            Date-ordered ledger of invoices, returns, refunds and payments with a running balance.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3">
          <Field
            label="From"
            name="statement_from"
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
          />
          <Field
            label="To"
            name="statement_to"
            type="date"
            min={fromDate || undefined}
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
          />
        </div>
        {rangeInvalid && (
          <Alert kind="error">The &quot;from&quot; date must be on or before the &quot;to&quot; date.</Alert>
        )}
        {(fromDate || toDate) && !rangeInvalid && (
          <p className="-mt-1 text-xs text-ws-faint">
            Balances include all activity before the start date as an opening balance.
          </p>
        )}

        {statementQuery.isLoading && <PageLoader label="Building statement…" />}
        {statementQuery.isError && (
          <Alert kind="error">
            {statementQuery.error instanceof ApiError
              ? statementQuery.error.message
              : "Could not build the statement."}
          </Alert>
        )}
        {docError && <Alert kind="error">{docError}</Alert>}
        {shareState && <Alert kind="info">{shareState}</Alert>}
        {statement?.truncated && (
          <Alert kind="warning">
            This customer has an extensive history — the statement shows the most recent entries
            only. Narrow the date range for a complete ledger.
          </Alert>
        )}

        {statement && (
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
        )}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              const built = buildDoc();
              if (!built) {
                setDocError("Statement is still loading — try again in a moment.");
                return;
              }
              setPreview({
                title: `${built.doc.kind} ${built.doc.reference}`,
                html: built.html,
              });
            }}
            disabled={!statement}
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            Preview
          </Button>
          <Button variant="secondary" onClick={() => withDoc("share")} disabled={!statement}>
            Share
          </Button>
          <Button variant="secondary" onClick={() => withDoc("download")} disabled={!statement}>
            Download
          </Button>
          <Button
            onClick={() => withDoc("print")}
            loading={statementQuery.isLoading}
            disabled={!statement}
          >
            Print / PDF
          </Button>
        </div>
      </DialogContent>
      <Dialog open={preview !== null} onOpenChange={(next) => !next && setPreview(null)}>
        <DialogContent className="flex h-[90vh] max-w-4xl flex-col">
          <DialogHeader>
            <DialogTitle>{preview?.title ?? "Statement preview"}</DialogTitle>
            <DialogDescription>
              Review the statement, then print, download or share it.
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <>
              <iframe
                title={preview.title}
                sandbox=""
                srcDoc={preview.html}
                className="min-h-0 w-full flex-1 rounded-lg border border-ws-line bg-white"
              />
              <div className="flex flex-wrap justify-end gap-2 pt-3">
                <Button variant="ghost" onClick={() => setPreview(null)}>
                  Close
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreview(null);
                    withDoc("share");
                  }}
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPreview(null);
                    withDoc("download");
                  }}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download
                </Button>
                <Button
                  onClick={() => {
                    setPreview(null);
                    withDoc("print");
                  }}
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  Print / PDF
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

export function SaleReceiptActions({
  sale,
  tenantId,
  tenantName,
}: {
  sale: PosSale;
  tenantId: string | undefined;
  tenantName: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const receiptNumber = sale.receipt?.receipt_number ?? sale.receipt_number;
  const brandingQuery = useQuery({
    queryKey: ["tenants", tenantId, "settings", "branding"],
    queryFn: () => fetchTenantBranding(tenantId as string),
    enabled: Boolean(tenantId) && Boolean(receiptNumber),
  });
  const devicesQuery = usePosDevicesConfig(tenantId);
  const deviceConfig = resolvePosDevices(devicesQuery.data);

  if (!receiptNumber) {
    return <span className="text-ws-faint">—</span>;
  }

  function receiptHtml(): string | null {
    if (!brandingQuery.data && brandingQuery.isPending) return null;
    return buildReceiptHtml(sale, brandingQuery.data, tenantName, {
      duplicate: true,
      paperWidthMm: deviceConfig.printer.paper_width_mm,
    });
  }

  function run(action: "print" | "download" | "share") {
    setError(null);
    const html = receiptHtml();
    if (html === null) {
      setError("Receipt is still loading — try again.");
      return;
    }
    const title = `Receipt ${receiptNumber}`;
    const fileName = `receipt-${receiptNumber}.html`;
    if (action === "print") {
      void printReceiptDocument(title, html, deviceConfig).then((outcome) => {
        if (outcome === "skipped") {
          setError("Receipt printing is disabled or the print window was blocked.");
        }
      });
    } else if (action === "download") {
      downloadDocumentHtml(fileName, html);
    } else {
      void shareDocumentHtml(
        title,
        html,
        `${title} — ${sale.reference} — ${formatMoney(sale.total_amount, sale.currency)}`,
        fileName,
      ).then((result) => {
        if (result === "failed") {
          setError("Could not share the receipt. Try downloading it instead.");
        }
      });
    }
  }

  const iconButton =
    "inline-flex h-7 w-7 items-center justify-center rounded-md text-ws-muted transition hover:bg-ws-raised hover:text-ws-text";

  return (
    <>
      <div className="flex items-center gap-0.5">
        <span className="mr-1 font-mono text-xs text-ws-muted">{receiptNumber}</span>
        <button
          type="button"
          className={iconButton}
          title="Preview receipt"
          aria-label={`Preview receipt ${receiptNumber}`}
          onClick={() => {
            setError(null);
            const html = receiptHtml();
            if (html === null) {
              setError("Receipt is still loading — try again.");
            } else {
              setPreviewHtml(html);
            }
          }}
        >
          <Eye className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className={iconButton}
          title="Print receipt"
          aria-label={`Print receipt ${receiptNumber}`}
          onClick={() => run("print")}
        >
          <Printer className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className={iconButton}
          title="Download receipt"
          aria-label={`Download receipt ${receiptNumber}`}
          onClick={() => run("download")}
        >
          <Download className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          className={iconButton}
          title="Share receipt"
          aria-label={`Share receipt ${receiptNumber}`}
          onClick={() => run("share")}
        >
          <Share2 className="h-3.5 w-3.5" />
        </button>
        {error && <span className="ml-1 text-xs text-ws-danger">{error}</span>}
      </div>
      <Dialog open={previewHtml !== null} onOpenChange={(next) => !next && setPreviewHtml(null)}>
        <DialogContent className="flex h-[90vh] max-w-2xl flex-col">
          <DialogHeader>
            <DialogTitle>Receipt {receiptNumber}</DialogTitle>
            <DialogDescription>Review the receipt before printing or sharing it.</DialogDescription>
          </DialogHeader>
          {previewHtml && (
            <iframe
              title={`Receipt ${receiptNumber}`}
              sandbox=""
              srcDoc={previewHtml}
              className="min-h-0 w-full flex-1 rounded-lg border border-ws-line bg-white"
            />
          )}
          <div className="flex justify-end gap-2 pt-3">
            <Button variant="ghost" onClick={() => setPreviewHtml(null)}>
              Close
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setPreviewHtml(null);
                run("download");
              }}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Download
            </Button>
            <Button
              onClick={() => {
                setPreviewHtml(null);
                run("print");
              }}
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
