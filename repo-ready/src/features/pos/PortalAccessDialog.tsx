import { useState } from "react";
import { Copy, KeyRound, ShieldOff, UserCheck } from "lucide-react";
import { Alert, Button, Field } from "../../components/ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ApiError } from "../../lib/api/client";
import type { PortalInvite } from "../../lib/api/portal";
import {
  useGrantCustomerPortalAccess,
  useGrantSupplierPortalAccess,
  useRevokeCustomerPortalAccess,
  useRevokeSupplierPortalAccess,
} from "../../lib/portal/hooks";

/**
 * Lets a tenant admin grant or revoke self-service portal access for a
 * customer or supplier record. Granting generates a one-time password the
 * portal user must replace on first sign-in.
 */
export function PortalAccessDialog({
  kind,
  tenantId,
  recordId,
  recordName,
  recordEmail,
  hasAccess,
  onClose,
}: {
  kind: "customer" | "supplier";
  tenantId: string | undefined;
  recordId: string;
  recordName: string;
  recordEmail?: string | null;
  hasAccess: boolean;
  onClose: () => void;
}) {
  const grantCustomer = useGrantCustomerPortalAccess(tenantId);
  const grantSupplier = useGrantSupplierPortalAccess(tenantId);
  const revokeCustomer = useRevokeCustomerPortalAccess(tenantId);
  const revokeSupplier = useRevokeSupplierPortalAccess(tenantId);

  const [email, setEmail] = useState(recordEmail ?? "");
  const [invite, setInvite] = useState<PortalInvite | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const noun = kind === "supplier" ? "supplier" : "customer";

  function submitGrant() {
    const trimmed = email.trim();
    const emailInput = trimmed || undefined;
    const onSuccess = (result: PortalInvite) => setInvite(result);
    if (kind === "supplier") {
      grantSupplier.mutate({ supplierId: recordId, email: emailInput }, { onSuccess });
    } else {
      grantCustomer.mutate({ customerId: recordId, email: emailInput }, { onSuccess });
    }
  }

  function submitRevoke() {
    const onSuccess = () => onClose();
    if (kind === "supplier") {
      revokeSupplier.mutate(recordId, { onSuccess });
    } else {
      revokeCustomer.mutate(recordId, { onSuccess });
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  }

  const error =
    kind === "supplier"
      ? (grantSupplier.error ?? revokeSupplier.error)
      : (grantCustomer.error ?? revokeCustomer.error);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Portal access — {recordName}</DialogTitle>
          <DialogDescription>
            {noun === "supplier"
              ? "Suppliers can sign in to view their purchase orders and deliveries."
              : "Customers can sign in to view their balance, purchases, products and request orders."}
          </DialogDescription>
        </DialogHeader>

        {error instanceof ApiError && <Alert kind="error">{error.message}</Alert>}
        {error !== null && !(error instanceof ApiError) && (
          <Alert kind="error">Something went wrong. Please try again.</Alert>
        )}

        {invite ? (
          <div className="space-y-4">
            <Alert kind="success">
              Portal account ready for <strong>{invite.email}</strong>. Share these sign-in details
              securely — the password is shown only once.
            </Alert>
            <div className="space-y-2 rounded-xl border border-ws-line bg-ws-sunken/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs text-ws-faint">Email</p>
                  <p className="truncate text-sm font-medium text-ws-text">{invite.email}</p>
                </div>
                <Button
                  variant="secondary"
                  className="h-8 px-2.5 text-xs"
                  onClick={() => void copy(invite.email, "email")}
                >
                  <Copy className="h-3.5 w-3.5" /> {copied === "email" ? "Copied" : "Copy"}
                </Button>
              </div>
              {invite.temporary_password && (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-ws-faint">Temporary password</p>
                    <p className="truncate font-mono text-sm font-medium text-ws-text">
                      {invite.temporary_password}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => void copy(invite.temporary_password ?? "", "password")}
                  >
                    <Copy className="h-3.5 w-3.5" /> {copied === "password" ? "Copied" : "Copy"}
                  </Button>
                </div>
              )}
            </div>
            <Alert kind="info">
              They must sign in and choose a new password before the dashboard opens.
            </Alert>
            <div className="flex justify-end">
              <Button onClick={onClose}>Done</Button>
            </div>
          </div>
        ) : hasAccess ? (
          <div className="space-y-4">
            <Alert kind="info">
              <UserCheck className="mr-1 inline h-4 w-4" />
              This {noun} already has portal access.
            </Alert>
            {confirmRevoke ? (
              <>
                <Alert kind="warning">
                  Revoking access signs this {noun} out of their portal dashboard immediately. Their
                  purchase and payment history is unaffected.
                </Alert>
                <div className="flex justify-end gap-2">
                  <Button variant="secondary" onClick={() => setConfirmRevoke(false)}>
                    Keep access
                  </Button>
                  <Button
                    variant="secondary"
                    className="border-ws-danger/40 text-ws-danger hover:bg-ws-danger-soft"
                    onClick={submitRevoke}
                    loading={
                      kind === "supplier" ? revokeSupplier.isPending : revokeCustomer.isPending
                    }
                  >
                    <ShieldOff className="h-4 w-4" /> Revoke access
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex justify-end">
                <Button variant="secondary" onClick={() => setConfirmRevoke(true)}>
                  <ShieldOff className="h-4 w-4" /> Revoke portal access
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <Field
              label="Login email"
              name="portal-email"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder={kind === "customer" ? "customer@email.com" : "orders@supplier.com"}
              hint="The portal sign-in email. A secure temporary password will be generated."
            />
            <div className="flex items-start gap-2 rounded-lg bg-ws-sunken/60 p-3 text-xs text-ws-muted">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-ws-gold" />
              <p>
                Access is granted instantly with a generated first-login password. The {noun} must
                change it before seeing their dashboard.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={submitGrant}
                loading={kind === "supplier" ? grantSupplier.isPending : grantCustomer.isPending}
                disabled={!email.trim()}
              >
                Generate portal access
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
