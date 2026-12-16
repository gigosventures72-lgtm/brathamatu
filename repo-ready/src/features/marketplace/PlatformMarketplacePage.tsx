import { useState } from "react";
import { Package, Store } from "lucide-react";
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
import type { MarketplaceEnrollment, MarketplaceListing } from "../../lib/api/marketplace";
import { formatDateTime, formatMoney } from "../../lib/formatting";
import { ApiError } from "../../lib/api/client";
import {
  useFeatureMarketplaceListing,
  usePlatformMarketplaceEnrollments,
  usePlatformMarketplaceListings,
  useReviewMarketplaceEnrollment,
  useReviewMarketplaceListing,
  useSuspendMarketplaceListing,
} from "../../lib/marketplace/hooks";
import { AppShell } from "../../components/AppShell";
import { RequirePlatform } from "../../components/Guards";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError || error instanceof Error ? error.message : fallback;
}

const LISTING_STATUS_TONE: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  pending_payment: "amber",
  pending_review: "blue",
  active: "green",
  rejected: "red",
  withdrawn: "gray",
  suspended: "red",
};

export function PlatformMarketplacePage() {
  return (
    <AppShell>
      <RequirePlatform>
        <PlatformMarketplace />
      </RequirePlatform>
    </AppShell>
  );
}

function PlatformMarketplace() {
  const [tab, setTab] = useState<"enrollments" | "listings">("enrollments");
  const enrollments = usePlatformMarketplaceEnrollments();
  const listings = usePlatformMarketplaceListings();

  const pendingEnrollments = enrollments.data?.counts?.pending ?? 0;
  const pendingListings =
    (listings.data?.counts?.pending_review ?? 0) + (listings.data?.counts?.pending_payment ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Platform"
        title="Marketplace"
        description="Review tenant activation requests and paid product listings before they go live."
        actions={
          <div className="flex gap-2">
            {pendingEnrollments > 0 ? (
              <Badge tone="amber">{pendingEnrollments} to review</Badge>
            ) : null}
            {pendingListings > 0 ? (
              <Badge tone="blue">{pendingListings} listings to review</Badge>
            ) : null}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["enrollments", "Activation requests", Store],
            ["listings", "Listing reviews", Package],
          ] as const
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
            {key === "enrollments" && pendingEnrollments > 0 ? (
              <span className="rounded-full bg-ws-warning-soft px-1.5 text-[11px] font-semibold text-ws-warning">
                {pendingEnrollments}
              </span>
            ) : null}
            {key === "listings" && pendingListings > 0 ? (
              <span className="rounded-full bg-ws-info-soft px-1.5 text-[11px] font-semibold text-ws-info">
                {pendingListings}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {tab === "enrollments" ? <EnrollmentsPanel /> : <ListingsReviewPanel />}
    </div>
  );
}

function EnrollmentsPanel() {
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const enrollments = usePlatformMarketplaceEnrollments(statusFilter);
  const review = useReviewMarketplaceEnrollment();
  const [rejecting, setRejecting] = useState<MarketplaceEnrollment | null>(null);
  const [approving, setApproving] = useState<MarketplaceEnrollment | null>(null);
  const [error, setError] = useState<string | null>(null);

  const counts = enrollments.data?.counts;

  function decide(
    enrollment: MarketplaceEnrollment,
    decision: "approve" | "reject",
    reason?: string,
  ) {
    setError(null);
    review.mutate(
      { enrollmentId: enrollment.id, decision, reason },
      {
        onSuccess: () => {
          setRejecting(null);
          setApproving(null);
        },
        onError: (err) => setError(errorMessage(err, "Could not review the request.")),
      },
    );
  }

  return (
    <Card
      title="Tenant activation requests"
      icon={<Store />}
      description="Approve a business to sell on the marketplace, or decline with a reason."
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ws-muted">
        {counts ? (
          <>
            <Badge tone="amber">{counts.pending ?? 0} pending</Badge>
            <Badge tone="green">{counts.active ?? 0} active sellers</Badge>
          </>
        ) : null}
        <div className="ml-auto">
          <Select
            label=""
            value={statusFilter ?? ""}
            onChange={(event) => setStatusFilter(event.target.value || undefined)}
            className="!w-auto py-1.5 text-xs"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="active">Active</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>
      </div>

      {enrollments.isLoading ? (
        <PageLoader label="Loading requests…" />
      ) : enrollments.isError ? (
        <Alert kind="error">
          {errorMessage(enrollments.error, "Could not load activation requests.")}
        </Alert>
      ) : (enrollments.data?.enrollments.length ?? 0) === 0 ? (
        <EmptyState
          title="No activation requests"
          description="When a tenant requests marketplace activation it appears here for review."
        />
      ) : (
        <Table headers={["Business", "Requested", "Message", "Status", "Reviewed", ""]}>
          {(enrollments.data?.enrollments ?? []).map((enrollment) => (
            <tr key={enrollment.id} className="hover:bg-ws-raised/50">
              <td className="px-4 py-3 font-medium text-ws-text">
                {enrollment.tenant_name ?? "Unknown tenant"}
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {enrollment.created_at ? formatDateTime(enrollment.created_at) : "—"}
              </td>
              <td
                className="max-w-56 truncate px-4 py-3 text-ws-muted"
                title={enrollment.message ?? ""}
              >
                {enrollment.message ?? "—"}
              </td>
              <td className="px-4 py-3">
                <Badge
                  tone={
                    enrollment.status === "active"
                      ? "green"
                      : enrollment.status === "pending"
                        ? "amber"
                        : "red"
                  }
                >
                  {enrollment.status}
                </Badge>
                {enrollment.decision_reason ? (
                  <p
                    className="mt-1 max-w-44 truncate text-xs text-ws-danger"
                    title={enrollment.decision_reason}
                  >
                    {enrollment.decision_reason}
                  </p>
                ) : null}
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {enrollment.reviewed_by ?? "—"}
                {enrollment.reviewed_at ? (
                  <span className="block text-xs text-ws-faint">
                    {formatDateTime(enrollment.reviewed_at)}
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3">
                {enrollment.status === "pending" ? (
                  <div className="flex justify-end gap-1.5">
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => setApproving(enrollment)}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs text-ws-danger"
                      onClick={() => setRejecting(enrollment)}
                    >
                      Decline
                    </Button>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      ) : null}

      <ReviewDialog
        open={approving !== null}
        onOpenChange={(next) => !next && setApproving(null)}
        title={`Approve ${approving?.tenant_name ?? "tenant"}?`}
        description="The business will be able to create and sell marketplace listings immediately."
        confirmLabel="Approve activation"
        pending={review.isPending}
        onConfirm={(reason) => approving && decide(approving, "approve", reason)}
      />
      <ReviewDialog
        open={rejecting !== null}
        onOpenChange={(next) => !next && setRejecting(null)}
        title={`Decline ${rejecting?.tenant_name ?? "tenant"}?`}
        description="The tenant will see your reason and can re-request activation."
        confirmLabel="Decline request"
        destructive
        requireReason
        pending={review.isPending}
        onConfirm={(reason) => rejecting && decide(rejecting, "reject", reason)}
      />
    </Card>
  );
}

function ListingsReviewPanel() {
  const [statusFilter, setStatusFilter] = useState<string | undefined>(undefined);
  const listings = usePlatformMarketplaceListings(statusFilter);
  const review = useReviewMarketplaceListing();
  const feature = useFeatureMarketplaceListing();
  const suspend = useSuspendMarketplaceListing();
  const [reviewing, setReviewing] = useState<{
    listing: MarketplaceListing;
    decision: "approve" | "reject";
  } | null>(null);
  const [suspending, setSuspending] = useState<MarketplaceListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewingReason, setReviewingReason] = useState("");
  const [reviewingFeatured, setReviewingFeatured] = useState(false);

  const counts = listings.data?.counts;

  function decide() {
    if (!reviewing) return;
    setError(null);
    review.mutate(
      {
        listingId: reviewing.listing.id,
        decision: reviewing.decision,
        reason: reviewingReason,
        featured: reviewingFeatured,
      },
      {
        onSuccess: () => setReviewing(null),
        onError: (err) => setError(errorMessage(err, "Could not review the listing.")),
      },
    );
  }

  return (
    <Card
      title="Listing reviews"
      icon={<Package />}
      description="Verify payment claims, approve advertisements and manage featured placements."
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-ws-muted">
        {counts ? (
          <>
            <Badge tone="blue">{counts.pending_review ?? 0} in review</Badge>
            <Badge tone="amber">{counts.pending_payment ?? 0} awaiting payment</Badge>
            <Badge tone="green">{counts.active ?? 0} live</Badge>
          </>
        ) : null}
        <div className="ml-auto">
          <Select
            label=""
            value={statusFilter ?? ""}
            onChange={(event) => setStatusFilter(event.target.value || undefined)}
            className="!w-auto py-1.5 text-xs"
          >
            <option value="">All statuses</option>
            <option value="pending_payment">Awaiting payment</option>
            <option value="pending_review">In review</option>
            <option value="active">Live</option>
            <option value="rejected">Rejected</option>
            <option value="suspended">Suspended</option>
            <option value="withdrawn">Withdrawn</option>
          </Select>
        </div>
      </div>

      {listings.isLoading ? (
        <PageLoader label="Loading listings…" />
      ) : listings.isError ? (
        <Alert kind="error">
          {errorMessage(listings.error, "Could not load marketplace listings.")}
        </Alert>
      ) : (listings.data?.listings.length ?? 0) === 0 ? (
        <EmptyState
          title="No listings"
          description="Paid product and featured advertisements submitted by tenants appear here."
        />
      ) : (
        <Table headers={["Listing", "Seller", "Price", "Fee", "Payment", "Orders", "Status", ""]}>
          {(listings.data?.listings ?? []).map((listing) => (
            <tr key={listing.id} className="hover:bg-ws-raised/50">
              <td className="px-4 py-3">
                <p className="font-medium text-ws-text">{listing.title}</p>
                <p
                  className="max-w-56 truncate text-xs text-ws-muted"
                  title={listing.description ?? ""}
                >
                  {listing.description ?? ""}
                </p>
                {listing.is_featured ? <Badge tone="amber">Featured</Badge> : null}
              </td>
              <td className="px-4 py-3 text-ws-muted">{listing.tenant?.name ?? "—"}</td>
              <td className="px-4 py-3 text-ws-text">
                {formatMoney(listing.price, listing.currency)}
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {listing.advertisement_fee && listing.advertisement_fee > 0
                  ? `${formatMoney(listing.advertisement_fee, listing.fee_currency ?? listing.currency)} (${listing.payment_status})`
                  : "Free"}
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {listing.payment_reference ?? "—"}
                {listing.payment_claimed_at ? (
                  <span className="block text-xs text-ws-faint">
                    {formatDateTime(listing.payment_claimed_at)}
                  </span>
                ) : null}
              </td>
              <td className="px-4 py-3 text-ws-muted">{listing.orders_count ?? 0}</td>
              <td className="px-4 py-3">
                <Badge tone={LISTING_STATUS_TONE[listing.status] ?? "gray"}>
                  {listing.status.replace(/_/g, " ")}
                </Badge>
                {listing.decision_reason ? (
                  <p
                    className="mt-1 max-w-40 truncate text-xs text-ws-danger"
                    title={listing.decision_reason}
                  >
                    {listing.decision_reason}
                  </p>
                ) : null}
              </td>
              <td className="px-4 py-3">
                <div className="flex justify-end gap-1.5">
                  {["pending_payment", "pending_review"].includes(listing.status) ? (
                    <>
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => {
                          setReviewingReason("");
                          setReviewingFeatured(false);
                          setReviewing({ listing, decision: "approve" });
                        }}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs text-ws-danger"
                        onClick={() => {
                          setReviewingReason("");
                          setReviewingFeatured(false);
                          setReviewing({ listing, decision: "reject" });
                        }}
                      >
                        Decline
                      </Button>
                    </>
                  ) : null}
                  {listing.status === "active" ? (
                    <>
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs"
                        loading={feature.isPending}
                        onClick={() =>
                          feature.mutate(
                            { listingId: listing.id, featured: !listing.is_featured },
                            {
                              onError: (err) =>
                                setError(errorMessage(err, "Could not update the featured flag.")),
                            },
                          )
                        }
                      >
                        {listing.is_featured ? "Unfeature" : "Feature"}
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2.5 text-xs text-ws-danger"
                        onClick={() => setSuspending(listing)}
                      >
                        Suspend
                      </Button>
                    </>
                  ) : null}
                  {listing.status === "suspended" ? (
                    <Button
                      variant="secondary"
                      className="h-8 px-2.5 text-xs"
                      loading={suspend.isPending}
                      onClick={() =>
                        suspend.mutate(
                          { listingId: listing.id, suspend: false },
                          {
                            onError: (err) =>
                              setError(errorMessage(err, "Could not restore the listing.")),
                          },
                        )
                      }
                    >
                      Restore
                    </Button>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {error ? (
        <div className="mt-3">
          <Alert kind="error">{error}</Alert>
        </div>
      ) : null}

      <Dialog open={reviewing !== null} onOpenChange={(next) => !next && setReviewing(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reviewing?.decision === "approve" ? "Approve" : "Decline"} listing —{" "}
              {reviewing?.listing.title}
            </DialogTitle>
            <DialogDescription>
              {reviewing?.listing.tenant?.name} ·{" "}
              {formatMoney(reviewing?.listing.price ?? 0, reviewing?.listing.currency ?? "KES")}
            </DialogDescription>
          </DialogHeader>
          {reviewing ? (
            <div className="space-y-4">
              {reviewing.listing.advertisement_fee && reviewing.listing.advertisement_fee > 0 ? (
                <Alert kind="info">
                  Advertisement fee{" "}
                  {formatMoney(
                    reviewing.listing.advertisement_fee,
                    reviewing.listing.fee_currency ?? reviewing.listing.currency,
                  )}{" "}
                  — payment reference “{reviewing.listing.payment_reference ?? "none"}” submitted by
                  the tenant. Verify the payment before approving.
                </Alert>
              ) : null}
              {reviewing.decision === "approve" ? (
                <label className="flex items-center gap-2 text-sm text-ws-text">
                  <input
                    type="checkbox"
                    checked={reviewingFeatured}
                    onChange={(event) => setReviewingFeatured(event.target.checked)}
                    className="h-4 w-4 rounded border-ws-line-strong"
                  />
                  Feature this listing (paid featured placement)
                </label>
              ) : null}
              <Field
                label={
                  reviewing.decision === "reject" ? "Reason (shown to tenant)" : "Note (optional)"
                }
                value={reviewingReason}
                onChange={(event) => setReviewingReason(event.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setReviewing(null)}>
                  Cancel
                </Button>
                <Button
                  variant={reviewing.decision === "reject" ? "danger" : "primary"}
                  onClick={decide}
                  loading={review.isPending}
                  disabled={reviewing.decision === "reject" && reviewingReason.trim().length === 0}
                >
                  {reviewing.decision === "approve" ? "Approve" : "Decline"}
                </Button>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={suspending !== null} onOpenChange={(next) => !next && setSuspending(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Suspend listing — {suspending?.title}</DialogTitle>
            <DialogDescription>
              Suspended listings are hidden from the marketplace until restored.
            </DialogDescription>
          </DialogHeader>
          {suspending ? (
            <SuspendForm
              listing={suspending}
              pending={suspend.isPending}
              onConfirm={(reason) =>
                suspend.mutate(
                  { listingId: suspending.id, suspend: true, reason },
                  {
                    onSuccess: () => setSuspending(null),
                    onError: (err) => setError(errorMessage(err, "Could not suspend the listing.")),
                  },
                )
              }
              onCancel={() => setSuspending(null)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function SuspendForm({
  listing,
  pending,
  onConfirm,
  onCancel,
}: {
  listing: MarketplaceListing;
  pending: boolean;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-4">
      <Field
        label="Reason (shown to tenant)"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        required
      />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="danger"
          onClick={() => onConfirm(reason.trim())}
          loading={pending}
          disabled={reason.trim().length === 0}
        >
          Suspend {listing.title}
        </Button>
      </div>
    </div>
  );
}

function ReviewDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  requireReason = false,
  pending,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  pending: boolean;
  onConfirm: (reason?: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field
            label={requireReason ? "Reason (required)" : "Reason (optional)"}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              variant={destructive ? "danger" : "primary"}
              onClick={() => onConfirm(reason.trim() || undefined)}
              loading={pending}
              disabled={requireReason && reason.trim().length === 0}
            >
              {confirmLabel}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
