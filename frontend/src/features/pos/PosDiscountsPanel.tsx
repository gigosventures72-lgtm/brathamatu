import { useEffect, useState } from "react";
import { Alert, Badge, Button, Card, Field, Select, Table } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser, useProducts, useTenantRoles } from "../../lib/auth/hooks";
import { formatDate, formatDateTime, formatMoney } from "../../lib/formatting";
import {
  useApprovePosDiscountRequest,
  useCreatePosDiscountPolicy,
  usePosDiscountLimits,
  usePosDiscountPolicies,
  usePosDiscountRequests,
  useRejectPosDiscountRequest,
  useUpdatePosDiscountLimits,
  useUpdatePosDiscountPolicy,
} from "../../lib/pos/hooks";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function DiscountLimitsCard({ tenantId }: { tenantId: string | undefined }) {
  const limits = usePosDiscountLimits(tenantId);
  const updateLimits = useUpdatePosDiscountLimits(tenantId);
  const [value, setValue] = useState("");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty && limits.data) {
      setValue(
        limits.data.item_limit_percent === null ? "" : String(limits.data.item_limit_percent),
      );
    }
  }, [limits.data, dirty]);

  function save() {
    setError(null);
    const trimmed = value.trim();
    if (trimmed === "") {
      updateLimits.mutate(null, {
        onSuccess: () => setDirty(false),
        onError: (err) => setError(errorText(err, "Could not update the discount limit.")),
      });
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setError("Enter a percentage between 0 and 100, or leave blank for no limit.");
      return;
    }
    updateLimits.mutate(parsed, {
      onSuccess: () => setDirty(false),
      onError: (err) => setError(errorText(err, "Could not update the discount limit.")),
    });
  }

  return (
    <Card
      title="Direct discount limit"
      description="The maximum discount staff can give at the till without approval."
    >
      <div className="space-y-4">
        {error && <Alert kind="error">{error}</Alert>}
        <Field
          label="Maximum discount per item (%)"
          type="number"
          min={0}
          max={100}
          step="0.01"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setDirty(true);
          }}
          placeholder="No limit"
          hint="Applies per item to line discounts and to whole-sale discounts as a share of the subtotal. Staff with only the discount permission are capped; managers and approvers are not. Larger discounts still go through approval."
        />
        <div className="flex items-center gap-2">
          <Button onClick={save} loading={updateLimits.isPending} disabled={!dirty && !limits.isLoading}>
            Save limit
          </Button>
          {limits.data?.item_limit_percent != null && (
            <span className="text-xs text-gray-500">
              Currently {limits.data.item_limit_percent}%
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

export function PosDiscountsPanel({ tenantId }: { tenantId: string | undefined }) {
  const { data: user } = useCurrentUser();
  const canManagePos = user?.permissions.includes("pos.manage") ?? false;
  const canApprove = canManagePos || (user?.permissions.includes("pos.discount.approve") ?? false);
  const policies = usePosDiscountPolicies(tenantId);
  const requests = usePosDiscountRequests(tenantId);
  const createPolicy = useCreatePosDiscountPolicy(tenantId);
  const updatePolicy = useUpdatePosDiscountPolicy(tenantId);
  const approveRequest = useApprovePosDiscountRequest(tenantId);
  const rejectRequest = useRejectPosDiscountRequest(tenantId);
  const roles = useTenantRoles(tenantId, canManagePos);

  const [name, setName] = useState("");
  const [scope, setScope] = useState<"sale" | "line">("sale");
  const [roleSlug, setRoleSlug] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const [productId, setProductId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [maxPercent, setMaxPercent] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [threshold, setThreshold] = useState("");
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const products = useProducts(
    canManagePos ? tenantId : undefined,
    { search: productSearch.trim() || undefined, status: "active" },
  );

  function submitPolicy() {
    setError(null);
    if (startsAt !== "" && endsAt !== "" && endsAt < startsAt) {
      setError("The end date must be on or after the start date.");
      return;
    }
    createPolicy.mutate(
      {
        name: name.trim(),
        discount_scope: scope,
        role_slug: roleSlug === "" ? null : roleSlug,
        product_id: scope === "line" && productId !== "" ? productId : null,
        starts_at: startsAt === "" ? null : `${startsAt}T00:00:00`,
        ends_at: endsAt === "" ? null : `${endsAt}T23:59:59`,
        max_percent: maxPercent === "" ? null : Number(maxPercent),
        max_amount: maxAmount === "" ? null : Number(maxAmount),
        approval_threshold: threshold === "" ? null : Number(threshold),
        requires_approval: requiresApproval,
      },
      {
        onSuccess: () => {
          setName("");
          setRoleSlug("");
          setProductId("");
          setProductSearch("");
          setStartsAt("");
          setEndsAt("");
          setMaxPercent("");
          setMaxAmount("");
          setThreshold("");
        },
        onError: (err) => setError(errorText(err, "Could not create the discount policy.")),
      },
    );
  }

  const pendingRequests = (requests.data ?? []).filter((request) => request.status === "pending");

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-5">
        {canManagePos && <DiscountLimitsCard tenantId={tenantId} />}
        {canManagePos && (
          <Card title="New discount policy">
            <div className="space-y-4">
              {error && <Alert kind="error">{error}</Alert>}
              <Field
                label="Policy name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
              <Select
                label="Applies to"
                value={scope}
                onChange={(event) => setScope(event.target.value as "sale" | "line")}
              >
                <option value="sale">Whole sale</option>
                <option value="line">Single product line</option>
              </Select>
              <Select
                label="Applies to role"
                value={roleSlug}
                onChange={(event) => setRoleSlug(event.target.value)}
                hint="Limit this policy to a staff role, e.g. POS Cashier. Leave as all roles to apply to everyone."
              >
                <option value="">All roles</option>
                {(roles.data ?? []).map((role) => (
                  <option key={role.slug} value={role.slug}>
                    {role.name}
                  </option>
                ))}
              </Select>
              {scope === "line" && (
                <div className="space-y-2">
                  <Field
                    label="Find product"
                    value={productSearch}
                    onChange={(event) => setProductSearch(event.target.value)}
                    placeholder="Search catalogue…"
                  />
                  <Select
                    label="Product"
                    value={productId}
                    onChange={(event) => setProductId(event.target.value)}
                    hint="Limit this policy to one product. Leave as all products to apply to every line."
                  >
                    <option value="">All products</option>
                    {(products.data?.products ?? []).map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Valid from"
                  type="date"
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                  hint="Leave blank for no start date"
                />
                <Field
                  label="Valid until"
                  type="date"
                  value={endsAt}
                  onChange={(event) => setEndsAt(event.target.value)}
                  hint="Leave blank for no end date"
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field
                  label="Max percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={maxPercent}
                  onChange={(event) => setMaxPercent(event.target.value)}
                  placeholder="No limit"
                  hint="Discounts above this need approval"
                />
                <Field
                  label="Max amount (KES)"
                  type="number"
                  min={0}
                  step="0.01"
                  value={maxAmount}
                  onChange={(event) => setMaxAmount(event.target.value)}
                  placeholder="No limit"
                />
              </div>
              <Field
                label="Approval threshold (KES)"
                type="number"
                min={0}
                step="0.01"
                value={threshold}
                onChange={(event) => setThreshold(event.target.value)}
                placeholder="Discounts at or above this need approval"
              />
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(event) => setRequiresApproval(event.target.checked)}
                />
                Always require approval for this scope
              </label>
              <Button
                onClick={submitPolicy}
                loading={createPolicy.isPending}
                disabled={name.trim() === ""}
              >
                Save policy
              </Button>
            </div>
          </Card>
        )}

        <Card title={`Policies (${policies.data?.length ?? 0})`}>
          <Table headers={["Name", "Scope", "Limits", "Approval", "Status", ""]}>
            {(policies.data ?? []).map((policy) => (
              <tr key={policy.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-medium">
                  {policy.name}
                  {policy.role_slug && (
                    <span className="block text-xs font-normal text-gray-500">
                      Role: {policy.role_slug}
                    </span>
                  )}
                  {policy.product_name && (
                    <span className="block text-xs font-normal text-gray-500">
                      Product: {policy.product_name}
                    </span>
                  )}
                  {(policy.starts_at || policy.ends_at) && (
                    <span className="block text-xs font-normal text-gray-500">
                      {policy.starts_at ? formatDate(policy.starts_at) : "…"} →{" "}
                      {policy.ends_at ? formatDate(policy.ends_at) : "…"}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-gray-600">{policy.discount_scope}</td>
                <td className="px-4 py-3 text-gray-600">
                  {policy.max_percent !== null ? `${policy.max_percent}%` : "—"}
                  {policy.max_amount !== null ? ` / ${formatMoney(policy.max_amount)}` : ""}
                </td>
                <td className="px-4 py-3 text-gray-600">
                  {policy.requires_approval
                    ? `required${policy.approval_threshold !== null ? ` ≥ ${formatMoney(policy.approval_threshold)}` : ""}`
                    : "auto within limits"}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={policy.status === "active" ? "green" : "gray"}>
                    {policy.status}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  {canManagePos && (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        updatePolicy.mutate({
                          policyId: policy.id,
                          input: {
                            status: policy.status === "active" ? "inactive" : "active",
                          },
                        })
                      }
                      loading={updatePolicy.isPending}
                    >
                      {policy.status === "active" ? "Deactivate" : "Activate"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>

      <div className="lg:col-span-7">
        <Card
          title={
            canApprove ? `Pending approvals (${pendingRequests.length})` : "My discount requests"
          }
          description={
            canApprove
              ? "Cashier discount requests waiting for a decision."
              : "Discount requests you submitted on POS terminals."
          }
        >
          <Table headers={["Requested", "Discount", "Approved", "Reason", "Status", ""]}>
            {(requests.data ?? []).map((request) => (
              <tr key={request.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 text-gray-600">
                  <div>{request.requested_by ?? "—"}</div>
                  <div className="text-xs text-gray-400">
                    {request.created_at ? formatDateTime(request.created_at) : ""}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="font-medium">
                    {request.discount_type === "percentage"
                      ? `${request.value}%`
                      : formatMoney(request.value)}{" "}
                    {request.scope === "line" ? "line" : "sale"}
                  </div>
                  <div className="text-xs text-gray-500">
                    {request.discount_amount !== request.basis_amount &&
                      `${formatMoney(request.discount_amount)} of `}
                    {formatMoney(request.basis_amount)}
                  </div>
                </td>
                <td className="px-4 py-3 text-gray-600">
                  {request.approved_amount !== null ? formatMoney(request.approved_amount) : "—"}
                </td>
                <td className="max-w-[220px] px-4 py-3 text-gray-600">
                  <span className="line-clamp-2">{request.reason}</span>
                  {request.rejection_reason && (
                    <span className="text-xs text-red-600">{request.rejection_reason}</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <Badge
                    tone={
                      request.status === "approved"
                        ? "green"
                        : request.status === "pending"
                          ? "amber"
                          : request.status === "rejected" || request.status === "expired"
                            ? "red"
                            : "gray"
                    }
                  >
                    {request.status}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  {canApprove && request.status === "pending" && (
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => approveRequest.mutate(request.id)}
                        loading={approveRequest.isPending}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => rejectRequest.mutate({ requestId: request.id })}
                        loading={rejectRequest.isPending}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </div>
  );
}
