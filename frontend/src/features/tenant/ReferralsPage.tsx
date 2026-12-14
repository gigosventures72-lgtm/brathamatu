import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Gift, Link2, RefreshCw, TrendingUp, Users } from "lucide-react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import { fetchTenantReferrals, regenerateTenantReferralCode } from "../../lib/api/referrals";
import { useCurrentUser } from "../../lib/auth/hooks";
import { formatDate } from "../../lib/formatting";

export function ReferralsPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const canUpdate = user?.permissions.includes("tenant.update") ?? false;
  const queryClient = useQueryClient();

  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const overview = useQuery({
    queryKey: ["tenants", tenantId, "referrals"],
    queryFn: () => fetchTenantReferrals(tenantId as string),
    enabled: Boolean(tenantId),
  });

  const regenerate = useMutation({
    mutationFn: () => regenerateTenantReferralCode(tenantId as string),
    onSuccess: (result) => {
      setConfirmRegenerate(false);
      setNotice(
        `New referral code: ${result.code}. Previous links no longer work for new signups.`,
      );
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "referrals"] });
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Could not regenerate the code. Try again.");
    },
  });

  async function copy(value: string, kind: "link" | "code") {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied((current) => (current === kind ? null : current)), 2000);
    } catch {
      setError("Copy failed — select the text and copy it manually.");
    }
  }

  if (overview.isLoading) {
    return <PageLoader />;
  }

  if (overview.isError || !overview.data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Referrals" description="Invite other businesses to BrathaMatu." />
        <Alert kind="error">Could not load your referral details. Please try again.</Alert>
      </div>
    );
  }

  const data = overview.data;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Grow your network"
        title="Referrals"
        description="Share your link — when another business signs up with it, they show up here."
        actions={
          canUpdate ? (
            <Button variant="secondary" onClick={() => setConfirmRegenerate(true)}>
              <RefreshCw className="h-4 w-4" /> Regenerate code
            </Button>
          ) : undefined
        }
      />

      {notice ? <Alert kind="success">{notice}</Alert> : null}
      {error ? <Alert kind="error">{error}</Alert> : null}

      <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total referrals"
          value={data.stats.total}
          icon={<Users />}
          hint="Businesses that joined via your link"
          to="#referrals"
        />
        <StatCard
          label="This month"
          value={data.stats.this_month}
          icon={<TrendingUp />}
          to="#referrals"
        />
        <StatCard label="Signed up" value={data.stats.signed_up} icon={<Gift />} to="#referrals" />
      </div>

      <Card
        title="Your referral link"
        description="Anyone who registers through this link is credited to your business."
      >
        <div className="space-y-3">
          <code className="block truncate rounded-lg border border-ws-line bg-ws-raised/60 px-3 py-2 text-sm text-ws-text">
            {data.share_url}
          </code>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => void copy(data.share_url, "link")}>
              {copied === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied === "link" ? "Copied" : "Copy link"}
            </Button>
            <Button variant="ghost" onClick={() => void copy(data.code, "code")}>
              {copied === "code" ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
              Code: {data.code}
            </Button>
          </div>
        </div>
      </Card>

      <div id="referrals" className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ws-text">
            Businesses that joined via your link
          </h2>
          <p className="mt-0.5 text-xs text-ws-muted">
            Each signup is attributed automatically when the new workspace completes registration.
          </p>
        </div>
        <Table
          headers={["Business", "Workspace", "Status", "Joined"]}
          empty={
            <EmptyState
              title="No referrals yet"
              description="Share your link with other business owners — your first referral will appear here."
            />
          }
        >
          {data.referrals.map((referral) => (
            <tr key={referral.uuid}>
              <td className="px-4 py-3 font-medium text-ws-text">
                {referral.business_name ?? "—"}
              </td>
              <td className="px-4 py-3 text-ws-muted">{referral.slug ?? "—"}</td>
              <td className="px-4 py-3">
                <Badge tone="green">{referral.status.replace(/_/g, " ")}</Badge>
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {referral.created_at ? formatDate(referral.created_at) : "—"}
              </td>
            </tr>
          ))}
        </Table>
      </div>

      <Dialog open={confirmRegenerate} onOpenChange={setConfirmRegenerate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Regenerate referral code?</DialogTitle>
            <DialogDescription>
              Your current code and link will stop working for new signups. Businesses that already
              joined through it stay credited to you.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmRegenerate(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={regenerate.isPending}
              onClick={() => regenerate.mutate()}
            >
              {regenerate.isPending ? "Regenerating…" : "Regenerate code"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
