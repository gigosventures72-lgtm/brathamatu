import { Fragment, useState, type FormEvent } from "react";
import { useParams } from "@tanstack/react-router";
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
import { ApiError } from "../../lib/api/client";
import type { Invitation, Member, TenantRole } from "../../lib/api/schemas";
import {
  useArchiveMember,
  useBranches,
  useCreateInvitation,
  useCurrentUser,
  useDepartments,
  useInvitations,
  useMemberDirectory,
  useRemoveMember,
  useResendInvitation,
  useRestoreMember,
  useRevokeInvitation,
  useUpdateInvitation,
  useTenantActivities,
  useTenantRoles,
  useUpdateMember,
  usePlatformTenant,
} from "../../lib/auth/hooks";
import { formatDateTime } from "../../lib/formatting";
import { usePosTerminals } from "../../lib/pos/hooks";
import { CollapsibleForm } from "../../components/ui";

function describeError(error: unknown): string {
  return error instanceof ApiError ? error.message : "The change could not be saved. Try again.";
}

function invitationEmailNotice(email: string, status: string | undefined): string {
  if (status === "delivered") {
    return `Delivery of the invitation email to ${email} is confirmed. New team members must change their temporary password on first sign-in.`;
  }
  if (status === "accepted") {
    return `The mail provider accepted the invitation email for ${email}; delivery is not yet confirmed. New team members must change their temporary password on first sign-in.`;
  }
  if (status === "processing") {
    return `The invitation email to ${email} is being processed; delivery is not yet confirmed. Use Resend if it does not arrive.`;
  }
  if (status === "failed") {
    return `The invitation exists, but email delivery to ${email} failed. Use Resend to try again.`;
  }
  return `Invitation created for ${email}; its email is queued and delivery is not yet confirmed. Use Resend if it does not arrive. New team members must change their temporary password on first sign-in.`;
}

function statusTone(status: string): "green" | "amber" | "gray" | "red" {
  if (status === "active" || status === "accepted") return "green";
  if (status === "pending") return "amber";
  if (status === "revoked" || status === "expired") return "red";
  return "gray";
}

function parseDiscountLimit(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100 ? parsed : null;
}

function permissionLabel(permission: string): string {
  const labels: Record<string, string> = {
    "tenant.users.manage": "Invite staff and manage their roles and branch access",
    "tenant.update": "Update organisation settings",
    "tenant.approve": "Approve business accounts",
    "branch.create": "Create branches",
    "branch.update": "Update branches",
    "branch.view": "View branches",
    "catalogue.create": "Add catalogue products",
    "catalogue.update": "Edit catalogue products",
    "catalogue.import": "Import catalogue files",
    "catalogue.confirm": "Confirm catalogue accuracy",
    "catalogue.snapshot.view": "View catalogue snapshots",
    "inventory.view": "View inventory",
    "inventory.movement.create": "Record inventory movements",
    "inventory.adjust": "Adjust inventory balances",
    "inventory.snapshot.create": "Create inventory snapshots",
    "stocktake.schedule.manage": "Manage stock-taking schedules",
    "stocktake.request.create": "Create stock-taking requests",
    "stocktake.request.submit": "Submit stock-taking requests",
    "stocktake.request.cancel": "Cancel stock-taking requests",
    "stocktake.quote.view": "View stock-taking quotes",
    "stocktake.quote.accept": "Accept stock-taking quotes",
    "stocktake.quote.issue": "Issue stock-taking quotes",
    "stocktake.job.review": "Review stock-taking jobs",
    "stocktake.job.approve": "Approve stock-taking jobs",
    "stocktake.job.assign": "Assign stock-taking jobs",
    "stocktake.job.monitor": "Monitor stock-taking jobs",
    "stocktake.count.view": "View stock counts",
    "stocktake.count.submit": "Submit stock counts",
    "stocktake.count.recount.request": "Request stock recounts",
    "stocktake.results.review": "Review stock-taking results",
    "stocktake.results.accept": "Accept stock-taking results",
    "stocktake.dispute.create": "Raise stock-taking disputes",
    "stocktake.dispute.resolve": "Resolve stock-taking disputes",
    "finance.invoice.view": "View business invoices",
    "finance.payment.record": "Record business payments",
    "finance.refund.approve": "Approve refunds",
    "finance.ledger.view": "View the financial ledger",
    "finance.payout.prepare": "Prepare payouts",
    "finance.payout.approve": "Approve payouts",
    "report.view": "View business reports",
    "report.export": "Export business reports",
    "audit.view": "View audit logs",
    "pos.sales.create": "Process POS sales",
    "pos.refund.create": "Process POS refunds",
    "pos.shift.open": "Open POS shifts",
    "pos.shift.close": "Close POS shifts",
    "pos.manage": "Manage POS terminals and settings",
    "pos.discount.approve": "Approve discount requests",
    "pos.discount.create": "Give discounts at POS (optional grant)",
    "integration.manage": "Manage integrations",
    "settings.manage": "Manage platform settings",
    "pricing.manage": "Manage pricing",
    "support.request": "Contact business support",
    "catalogue.view": "View the product catalogue",
    "tenant.view": "View organisation information",
  };
  return labels[permission] ?? permission.replace(/[._]/g, " ");
}

function RoleChecklist({ roles }: { roles: TenantRole[] }) {
  return (
    <Card title="Role and permissions checklist">
      <p className="mb-4 text-sm text-gray-600">
        Each role is a preset permission bundle. Select the least-privileged role that fits the
        person’s work. You can assign multiple roles to an accepted member; a small set of extra
        permissions (like giving POS discounts) can also be granted individually.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {roles
          .filter((role) => role.slug !== "business-owner")
          .map((role) => (
            <details key={role.slug} className="rounded-lg border border-gray-200 p-3">
              <summary className="cursor-pointer font-medium text-gray-900">
                {role.name}
                <span className="ml-2 text-xs font-normal text-gray-500">
                  {(role.permissions ?? []).length} permissions
                </span>
              </summary>
              <p className="mt-2 text-sm text-gray-600">{role.description}</p>
              <ul className="mt-3 space-y-1">
                {(role.permissions ?? []).map((permission) => (
                  <li key={permission} className="flex items-start gap-2 text-xs text-gray-700">
                    <input
                      type="checkbox"
                      checked
                      readOnly
                      className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300"
                    />
                    <span title={permission}>{permissionLabel(permission)}</span>
                  </li>
                ))}
              </ul>
            </details>
          ))}
      </div>
    </Card>
  );
}

interface ScopeOption {
  id: string;
  name: string;
}

function ScopePicker({
  label,
  options,
  selectedIds,
  onChange,
  hint,
}: {
  label: string;
  options: ScopeOption[];
  selectedIds: string[];
  onChange: (selectedIds: string[]) => void;
  hint: string;
}) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</p>
      {options.length === 0 ? (
        <p className="text-sm text-gray-500">No options available yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {options.map((option) => (
              <label key={option.id} className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300"
                  checked={selectedIds.includes(option.id)}
                  onChange={() =>
                    onChange(
                      selectedIds.includes(option.id)
                        ? selectedIds.filter((id) => id !== option.id)
                        : [...selectedIds, option.id],
                    )
                  }
                />
                {option.name}
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-gray-500">{hint}</p>
        </>
      )}
    </div>
  );
}

function MemberEditor({
  tenantId,
  member,
  isSelf,
  roles,
  branchOptions,
  activityOptions,
  departmentOptions,
  terminalOptions,
  onDone,
  onError,
}: {
  tenantId: string;
  member: Member;
  isSelf: boolean;
  roles: TenantRole[];
  branchOptions: ScopeOption[];
  activityOptions: ScopeOption[];
  departmentOptions: ScopeOption[];
  terminalOptions: ScopeOption[];
  onDone: () => void;
  onError: (message: string) => void;
}) {
  const update = useUpdateMember(tenantId);
  const remove = useRemoveMember(tenantId);
  const archive = useArchiveMember(tenantId);
  const [selectedRoles, setSelectedRoles] = useState<string[]>(
    member.roles.map((role) => role.slug),
  );
  const [selectedBranches, setSelectedBranches] = useState<string[]>(
    member.branch_scopes.map((scope) => scope.id),
  );
  const [selectedActivities, setSelectedActivities] = useState<string[]>(
    member.activity_scopes.map((scope) => scope.id),
  );
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(
    member.department_scopes.map((scope) => scope.id),
  );
  const [selectedTerminals, setSelectedTerminals] = useState<string[]>(
    member.terminal_scopes.map((scope) => scope.id),
  );
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>(member.permissions);
  const [discountLimit, setDiscountLimit] = useState(
    member.discount_limit_percent != null ? String(member.discount_limit_percent) : "",
  );

  function toggle(list: string[], value: string): string[] {
    return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
  }

  return (
    <div className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Roles</p>
          {isSelf && (
            <p className="mb-2 text-xs text-gray-500">
              You cannot change your own role assignments.
            </p>
          )}
          <div className="space-y-1">
            {roles.map((role) => (
              <div key={role.slug}>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300"
                    checked={selectedRoles.includes(role.slug)}
                    disabled={isSelf}
                    onChange={() => setSelectedRoles((current) => toggle(current, role.slug))}
                  />
                  {role.name}
                </label>
                {selectedRoles.includes(role.slug) && (
                  <p className="ml-6 mt-1 text-xs text-gray-500">{role.description}</p>
                )}
              </div>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Branch access
          </p>
          {branchOptions.length === 0 ? (
            <p className="text-sm text-gray-500">Create a branch first to scope access.</p>
          ) : (
            <>
              <div className="space-y-1">
                {branchOptions.map((branch) => (
                  <label key={branch.id} className="flex items-center gap-2 text-sm text-gray-700">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-gray-300"
                      checked={selectedBranches.includes(branch.id)}
                      onChange={() => setSelectedBranches((current) => toggle(current, branch.id))}
                    />
                    {branch.name}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-gray-500">
                Leave all unchecked for access to every branch.
              </p>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <ScopePicker
          label="Activity access"
          options={activityOptions}
          selectedIds={selectedActivities}
          onChange={setSelectedActivities}
          hint="Leave all unchecked for access to every activity."
        />
        <ScopePicker
          label="Department access"
          options={departmentOptions}
          selectedIds={selectedDepartments}
          onChange={setSelectedDepartments}
          hint="Leave all unchecked for access to every department."
        />
        <ScopePicker
          label="Terminal access"
          options={terminalOptions}
          selectedIds={selectedTerminals}
          onChange={setSelectedTerminals}
          hint="POS tills this member can sell on. Leave all unchecked for every terminal."
        />
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
          Extra permissions
        </p>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-gray-300"
            checked={selectedPermissions.includes("pos.discount.create")}
            onChange={() =>
              setSelectedPermissions((current) => toggle(current, "pos.discount.create"))
            }
          />
          Allow giving discounts at POS
        </label>
        <p className="mt-1 text-xs text-gray-500">
          Optional — grant this only to cashiers who may apply discounts without a manager. Their
          discounts are capped by the limit below and the organisation-wide limit under POS →
          Discounts.
        </p>
        {selectedPermissions.includes("pos.discount.create") && (
          <div className="mt-3 max-w-xs">
            <Field
              label="Discount limit (%)"
              name="member_discount_limit"
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={discountLimit}
              onChange={(event) => setDiscountLimit(event.target.value)}
              placeholder="Tenant default"
              hint="Maximum discount this member can give per item without approval. Leave blank to use the organisation-wide limit."
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          loading={update.isPending}
          onClick={() => {
            update.mutate(
              {
                userId: member.id,
                ...(isSelf ? {} : { roles: selectedRoles }),
                branch_ids: selectedBranches,
                activity_ids: selectedActivities,
                department_ids: selectedDepartments,
                terminal_ids: selectedTerminals,
                permissions: selectedPermissions,
                discount_limit_percent: selectedPermissions.includes("pos.discount.create")
                  ? parseDiscountLimit(discountLimit)
                  : null,
              },
              {
                onSuccess: onDone,
                onError: (error) => onError(describeError(error)),
              },
            );
          }}
        >
          Save access
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        {!isSelf && (
          <>
            <Button
              variant="secondary"
              loading={archive.isPending}
              onClick={() => {
                const reason = window.prompt(
                  `Archive ${member.name}? They will lose access but their history is preserved. Optional reason:`,
                );
                if (reason === null) return;
                archive.mutate(
                  { userId: member.id, reason: reason || undefined },
                  {
                    onSuccess: onDone,
                    onError: (error) => onError(describeError(error)),
                  },
                );
              }}
            >
              Archive member
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                if (!window.confirm(`Remove ${member.name} from this organisation?`)) return;
                remove.mutate(member.id, {
                  onSuccess: onDone,
                  onError: (error) => onError(describeError(error)),
                });
              }}
            >
              Remove member
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function InvitationsSection({
  tenantId,
  invitations,
  roles,
  branchOptions,
  activityOptions,
  departmentOptions,
  terminalOptions,
  canManage,
  invitationsError,
}: {
  tenantId: string;
  invitations: Invitation[];
  roles: TenantRole[];
  branchOptions: ScopeOption[];
  activityOptions: ScopeOption[];
  departmentOptions: ScopeOption[];
  terminalOptions: ScopeOption[];
  canManage: boolean;
  invitationsError: boolean;
}) {
  const create = useCreateInvitation(tenantId);
  const resend = useResendInvitation(tenantId);
  const revoke = useRevokeInvitation(tenantId);
  const updateInvitation = useUpdateInvitation(tenantId);
  const [values, setValues] = useState({
    email: "",
    role: "",
    branch_ids: [] as string[],
    activity_ids: [] as string[],
    department_ids: [] as string[],
    terminal_ids: [] as string[],
    allow_discount: false,
    discount_limit: "",
  });
  const [editingInvitationId, setEditingInvitationId] = useState<string | null>(null);
  const [editValues, setEditValues] = useState({
    role: "",
    branch_ids: [] as string[],
    activity_ids: [] as string[],
    department_ids: [] as string[],
    terminal_ids: [] as string[],
    allow_discount: false,
    discount_limit: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pending = invitations.filter((invitation) => invitation.status === "pending");
  const selectableRoles = roles.filter((role) => role.slug !== "business-owner");

  if (!canManage) {
    return (
      <Card title="Invitations">
        <p className="text-sm text-gray-500">
          Only administrators with team-management permission can invite people or change access.
        </p>
      </Card>
    );
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    create.mutate(
      {
        email: values.email,
        role: values.role,
        branch_ids: values.branch_ids,
        activity_ids: values.activity_ids,
        department_ids: values.department_ids,
        terminal_ids: values.terminal_ids,
        permissions: values.allow_discount ? ["pos.discount.create"] : [],
        discount_limit_percent: parseDiscountLimit(values.discount_limit),
      },
      {
        onSuccess: (invitation) => {
          setValues({
            email: "",
            role: "",
            branch_ids: [],
            activity_ids: [],
            department_ids: [],
            terminal_ids: [],
            allow_discount: false,
            discount_limit: "",
          });
          setNotice(invitationEmailNotice(invitation.email, invitation.email_status));
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  function submitInvitationEdit(event: FormEvent) {
    event.preventDefault();
    if (!editingInvitationId) return;
    setError(null);
    setNotice(null);
    updateInvitation.mutate(
      {
        invitationId: editingInvitationId,
        role: editValues.role,
        branch_ids: editValues.branch_ids,
        activity_ids: editValues.activity_ids,
        department_ids: editValues.department_ids,
        terminal_ids: editValues.terminal_ids,
        permissions: editValues.allow_discount ? ["pos.discount.create"] : [],
        discount_limit_percent: parseDiscountLimit(editValues.discount_limit),
      },
      {
        onSuccess: () => {
          setEditingInvitationId(null);
          setNotice(
            "Invitation access updated. Resend it if the recipient should receive the revised role details.",
          );
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  return (
    <Card title="Invite a team member">
      <div className="space-y-5">
        <p className="text-sm text-gray-600">
          Choose a role to grant its listed permissions. New team members receive an emailed
          temporary password and must change it on first sign-in. Existing members keep their
          current password. Business Owner access can only be assigned to an existing member by a
          Business Owner.
        </p>
        {error && <Alert kind="error">{error}</Alert>}
        {invitationsError && (
          <Alert kind="error">Could not load invitations. Refresh the page to try again.</Alert>
        )}
        {notice && <Alert kind="success">{notice}</Alert>}
        <CollapsibleForm label="Send invitation">
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
            <Field
              label="Email address"
              name="invite_email"
              type="email"
              required
              value={values.email}
              onChange={(event) => setValues((v) => ({ ...v, email: event.target.value }))}
            />
            <Select
              label="Role"
              name="invite_role"
              required
              value={values.role}
              onChange={(event) => setValues((v) => ({ ...v, role: event.target.value }))}
            >
              <option value="">Select a role</option>
              {selectableRoles.map((role) => (
                <option key={role.slug} value={role.slug}>
                  {role.name}
                </option>
              ))}
            </Select>
            <div className="sm:col-span-2">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <ScopePicker
                  label="Branch access"
                  options={branchOptions}
                  selectedIds={values.branch_ids}
                  onChange={(branch_ids) => setValues((v) => ({ ...v, branch_ids }))}
                  hint="Leave all unchecked for every branch."
                />
                <ScopePicker
                  label="Activity access"
                  options={activityOptions}
                  selectedIds={values.activity_ids}
                  onChange={(activity_ids) => setValues((v) => ({ ...v, activity_ids }))}
                  hint="Leave all unchecked for every activity."
                />
                <ScopePicker
                  label="Department access"
                  options={departmentOptions}
                  selectedIds={values.department_ids}
                  onChange={(department_ids) => setValues((v) => ({ ...v, department_ids }))}
                  hint="Leave all unchecked for every department."
                />
                <ScopePicker
                  label="Terminal access"
                  options={terminalOptions}
                  selectedIds={values.terminal_ids}
                  onChange={(terminal_ids) => setValues((v) => ({ ...v, terminal_ids }))}
                  hint="POS tills this member can sell on. Leave all unchecked for every terminal."
                />
              </div>
              <label className="mt-4 flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300"
                  checked={values.allow_discount}
                  onChange={(event) =>
                    setValues((v) => ({ ...v, allow_discount: event.target.checked }))
                  }
                />
                Allow giving discounts at POS
              </label>
              <p className="mt-1 text-xs text-gray-500">
                Optional — the member can request discounts at the till; larger discounts may still
                need approval.
              </p>
              {values.allow_discount && (
                <div className="mt-3 max-w-xs">
                  <Field
                    label="Discount limit (%)"
                    name="invite_discount_limit"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={values.discount_limit}
                    onChange={(event) =>
                      setValues((v) => ({ ...v, discount_limit: event.target.value }))
                    }
                    placeholder="Tenant default"
                    hint="Maximum discount this member can give per item without approval. Leave blank to use the organisation-wide limit."
                  />
                </div>
              )}
            </div>
            <div>
              <Button type="submit" loading={create.isPending}>
                Create invitation
              </Button>
            </div>
          </form>
        </CollapsibleForm>
        {values.role &&
          (() => {
            const selectedRole = roles.find((role) => role.slug === values.role);
            if (!selectedRole) return null;
            return (
              <div className="rounded-lg border border-brand-200 bg-brand-50 p-4">
                <p className="text-sm font-medium text-brand-900">
                  {selectedRole.name} permissions
                </p>
                <p className="mt-1 text-sm text-brand-800">{selectedRole.description}</p>
                <ul className="mt-3 grid gap-1 sm:grid-cols-2">
                  {(selectedRole.permissions ?? []).map((permission) => (
                    <li key={permission} className="flex items-start gap-2 text-xs text-brand-900">
                      <input
                        type="checkbox"
                        checked
                        readOnly
                        className="mt-0.5 h-3.5 w-3.5 rounded border-brand-300"
                      />
                      <span title={permission}>{permissionLabel(permission)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })()}

        <div>
          <h3 className="mb-2 text-sm font-semibold text-gray-900">Pending invitations</h3>
          {pending.length === 0 ? (
            <p className="text-sm text-gray-500">No invitations awaiting acceptance.</p>
          ) : (
            <Table headers={["Email", "Role", "Branch", "Expires", "Status", ""]}>
              {pending.map((invitation) => (
                <Fragment key={invitation.id}>
                  <tr className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">{invitation.email}</td>
                    <td className="px-4 py-3 text-gray-600">
                      {invitation.role_name ?? invitation.role ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {invitation.branches.length > 0
                        ? invitation.branches.map((branch) => branch.name).join(", ")
                        : "All branches"}
                      {invitation.activities.length > 0 && (
                        <p className="text-xs text-gray-500">
                          Activities:{" "}
                          {invitation.activities.map((activity) => activity.name).join(", ")}
                        </p>
                      )}
                      {invitation.departments.length > 0 && (
                        <p className="text-xs text-gray-500">
                          Departments:{" "}
                          {invitation.departments.map((department) => department.name).join(", ")}
                        </p>
                      )}
                      {invitation.terminals.length > 0 && (
                        <p className="text-xs text-gray-500">
                          Terminals:{" "}
                          {invitation.terminals.map((terminal) => terminal.name).join(", ")}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600">
                      {invitation.expires_at ? formatDateTime(invitation.expires_at) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(invitation.status)}>{invitation.status}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setError(null);
                            setNotice(null);
                            setEditingInvitationId(invitation.id);
                            setEditValues({
                              role: invitation.role ?? "",
                              branch_ids: invitation.branch_ids,
                              activity_ids: invitation.activity_ids,
                              department_ids: invitation.department_ids,
                              terminal_ids: invitation.terminal_ids,
                              allow_discount:
                                invitation.permissions.includes("pos.discount.create"),
                              discount_limit:
                                invitation.discount_limit_percent != null
                                  ? String(invitation.discount_limit_percent)
                                  : "",
                            });
                          }}
                        >
                          Edit access
                        </Button>
                        <Button
                          variant="secondary"
                          loading={resend.isPending && resend.variables === invitation.id}
                          onClick={() => {
                            setError(null);
                            setNotice(null);
                            resend.mutate(invitation.id, {
                              onSuccess: (result) =>
                                setNotice(
                                  invitationEmailNotice(invitation.email, result.email_status),
                                ),
                              onError: (err) => setError(describeError(err)),
                            });
                          }}
                        >
                          Resend
                        </Button>
                        <Button
                          variant="secondary"
                          loading={revoke.isPending && revoke.variables === invitation.id}
                          onClick={() => {
                            if (!window.confirm(`Revoke the invitation for ${invitation.email}?`))
                              return;
                            revoke.mutate(invitation.id, {
                              onError: (err) => setError(describeError(err)),
                            });
                          }}
                        >
                          Revoke
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {editingInvitationId === invitation.id && (
                    <tr>
                      <td colSpan={6} className="bg-gray-50 px-4 py-4">
                        <form className="space-y-4" onSubmit={submitInvitationEdit}>
                          <div className="space-y-4">
                            <Select
                              label="Permission bundle"
                              name={`edit_invite_role_${invitation.id}`}
                              required
                              value={editValues.role}
                              onChange={(event) =>
                                setEditValues((current) => ({
                                  ...current,
                                  role: event.target.value,
                                }))
                              }
                            >
                              <option value="">Select a role</option>
                              {selectableRoles.map((role) => (
                                <option key={role.slug} value={role.slug}>
                                  {role.name}
                                </option>
                              ))}
                            </Select>
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                              <ScopePicker
                                label="Branch access"
                                options={branchOptions}
                                selectedIds={editValues.branch_ids}
                                onChange={(branch_ids) =>
                                  setEditValues((current) => ({ ...current, branch_ids }))
                                }
                                hint="Leave all unchecked for every branch."
                              />
                              <ScopePicker
                                label="Activity access"
                                options={activityOptions}
                                selectedIds={editValues.activity_ids}
                                onChange={(activity_ids) =>
                                  setEditValues((current) => ({ ...current, activity_ids }))
                                }
                                hint="Leave all unchecked for every activity."
                              />
                              <ScopePicker
                                label="Department access"
                                options={departmentOptions}
                                selectedIds={editValues.department_ids}
                                onChange={(department_ids) =>
                                  setEditValues((current) => ({ ...current, department_ids }))
                                }
                                hint="Leave all unchecked for every department."
                              />
                              <ScopePicker
                                label="Terminal access"
                                options={terminalOptions}
                                selectedIds={editValues.terminal_ids}
                                onChange={(terminal_ids) =>
                                  setEditValues((current) => ({ ...current, terminal_ids }))
                                }
                                hint="POS tills this member can sell on. Leave all unchecked for every terminal."
                              />
                            </div>
                            <label className="flex items-center gap-2 text-sm text-gray-700">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-gray-300"
                                checked={editValues.allow_discount}
                                onChange={(event) =>
                                  setEditValues((current) => ({
                                    ...current,
                                    allow_discount: event.target.checked,
                                  }))
                                }
                              />
                              Allow giving discounts at POS
                            </label>
                            {editValues.allow_discount && (
                              <div className="max-w-xs">
                                <Field
                                  label="Discount limit (%)"
                                  name={`edit_invite_discount_limit_${invitation.id}`}
                                  type="number"
                                  min={0}
                                  max={100}
                                  step="0.01"
                                  value={editValues.discount_limit}
                                  onChange={(event) =>
                                    setEditValues((current) => ({
                                      ...current,
                                      discount_limit: event.target.value,
                                    }))
                                  }
                                  placeholder="Tenant default"
                                  hint="Maximum discount this member can give per item without approval. Leave blank to use the organisation-wide limit."
                                />
                              </div>
                            )}
                          </div>
                          {roles.find((role) => role.slug === editValues.role) && (
                            <div className="rounded-lg border border-brand-200 bg-brand-50 p-3">
                              <p className="text-sm font-medium text-brand-900">
                                {roles.find((role) => role.slug === editValues.role)?.name}{" "}
                                permissions
                              </p>
                              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                                {(
                                  roles.find((role) => role.slug === editValues.role)
                                    ?.permissions ?? []
                                ).map((permission) => (
                                  <li key={permission} className="text-xs text-brand-900">
                                    {permissionLabel(permission)}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          <div className="flex gap-2">
                            <Button type="submit" loading={updateInvitation.isPending}>
                              Save access
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => setEditingInvitationId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </Table>
          )}
        </div>
      </div>
    </Card>
  );
}

export function TeamPage() {
  const params = useParams({ strict: false }) as { tenantId?: string };
  const { data: user, isLoading } = useCurrentUser();
  const platformTenant = usePlatformTenant(params.tenantId);
  const tenant = params.tenantId ? (platformTenant.data ?? null) : (user?.current_tenant ?? null);
  const tenantId = params.tenantId ?? tenant?.id;
  const isPlatformAdmin =
    user?.roles.some(
      (role) => role.scope === "platform" && !role.tenant_id && role.slug === "super-admin",
    ) ?? false;
  const canManage = isPlatformAdmin || Boolean(user?.permissions.includes("tenant.users.manage"));
  const [view, setView] = useState<"active" | "archived">("active");
  const directory = useMemberDirectory(tenantId, canManage, view);
  const roles = useTenantRoles(tenantId, canManage);
  const branches = useBranches(tenantId, canManage);
  const activities = useTenantActivities(tenantId, canManage);
  const departments = useDepartments(tenantId);
  const terminals = usePosTerminals(tenantId, canManage);
  const invitations = useInvitations(tenantId, canManage);
  const restore = useRestoreMember(tenantId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (isLoading || (params.tenantId && platformTenant.isLoading)) return <PageLoader />;
  if (!tenant || !tenantId) {
    return <Alert kind="error">Select a business before viewing its team.</Alert>;
  }
  if (!canManage) {
    return (
      <Alert kind="error">
        You need team-management permission to view this organisation’s members.
      </Alert>
    );
  }

  const members = directory.data?.members ?? [];
  const branchOptions = (branches.data ?? []).map((branch) => ({
    id: branch.id,
    name: branch.name,
  }));
  const activityOptions = (activities.data ?? []).map((activity) => ({
    id: activity.id,
    name: activity.name,
  }));
  const departmentOptions = (departments.data ?? []).map((department) => ({
    id: department.id,
    name: department.name,
  }));
  const terminalOptions = (terminals.data ?? []).map((terminal) => ({
    id: terminal.id,
    name: terminal.name,
  }));
  const isOwner = user?.roles.some((role) => role.slug === "business-owner") ?? false;
  const assignableRoles = (roles.data ?? []).filter(
    (role) => isOwner || role.slug !== "business-owner",
  );
  const invitationRoles = assignableRoles.filter((role) => role.slug !== "business-owner");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Team members"
        description={`People with access to ${tenant.name}. Roles and branch scopes are enforced by the backend.`}
      />

      <div className="flex gap-2">
        <Button
          variant={view === "active" ? "primary" : "secondary"}
          onClick={() => setView("active")}
        >
          Active members
        </Button>
        <Button
          variant={view === "archived" ? "primary" : "secondary"}
          onClick={() => setView("archived")}
        >
          Archived members
        </Button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {directory.isError && <Alert kind="error">Could not load team members.</Alert>}
      {directory.isLoading && <PageLoader label="Loading members…" />}

      {directory.data && members.length === 0 && (
        <EmptyState
          title={view === "archived" ? "No archived members" : "No members yet"}
          description={
            view === "archived"
              ? "Members you archive will appear here until they are restored."
              : "Invite your branch and inventory managers below."
          }
        />
      )}

      {directory.data && members.length > 0 && view === "archived" && (
        <Card title={`Archived members (${members.length})`}>
          <Table headers={["Member", "Previous roles", "Archived", "By", "Reason", ""]}>
            {members.map((member) => (
              <tr key={member.id} className="hover:bg-gray-50">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900">{member.name}</p>
                  <p className="text-xs text-gray-500">{member.email}</p>
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {member.roles.length === 0 && (
                      <span className="text-xs text-gray-500">No role</span>
                    )}
                    {member.roles.map((role) => (
                      <span
                        key={role.slug}
                        className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700"
                      >
                        {role.name}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-gray-500">
                  {member.archived_at ? formatDateTime(member.archived_at) : "—"}
                </td>
                <td className="px-4 py-3 text-gray-600">{member.archived_by ?? "—"}</td>
                <td className="px-4 py-3 text-gray-600">{member.archive_reason ?? "—"}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    variant="secondary"
                    loading={restore.isPending}
                    onClick={() =>
                      restore.mutate(member.id, {
                        onSuccess: () => setView("active"),
                        onError: (restoreError) => setError(describeError(restoreError)),
                      })
                    }
                  >
                    Restore
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {directory.data && members.length > 0 && view === "active" && (
        <Card title={`Members (${members.length})`}>
          <Table headers={["Member", "Roles", "Branch access", "Status", "Joined", ""]}>
            {members.map((member) => (
              <Fragment key={member.id}>
                <tr className="hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">
                      {member.name}
                      {member.id === user?.id && (
                        <span className="ml-2 text-xs font-normal text-gray-500">You</span>
                      )}
                    </p>
                    <p className="text-xs text-gray-500">{member.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {member.roles.length === 0 && (
                        <span className="text-xs text-gray-500">No role</span>
                      )}
                      {member.roles.map((role) => (
                        <span
                          key={role.slug}
                          className="rounded-full bg-brand-100 px-2 py-0.5 text-xs text-brand-800"
                        >
                          {role.name}
                        </span>
                      ))}
                      {member.permissions.includes("pos.discount.create") && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
                          Can give discounts
                          {member.discount_limit_percent != null &&
                            ` (max ${member.discount_limit_percent}%)`}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {member.branch_scopes.length === 0
                      ? "All branches"
                      : member.branch_scopes.map((scope) => scope.name).join(", ")}
                    {member.terminal_scopes.length > 0 && (
                      <p className="text-xs text-gray-500">
                        Terminals:{" "}
                        {member.terminal_scopes.map((scope) => scope.name).join(", ")}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(member.status)}>{member.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-500">
                    {member.joined_at ? formatDateTime(member.joined_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canManage && (
                      <Button
                        variant="secondary"
                        onClick={() => setEditingId(editingId === member.id ? null : member.id)}
                      >
                        {editingId === member.id ? "Close" : "Manage access"}
                      </Button>
                    )}
                  </td>
                </tr>
                {editingId === member.id && canManage && (
                  <tr>
                    <td colSpan={6} className="bg-gray-50 px-4 py-3">
                      <MemberEditor
                        tenantId={tenantId}
                        member={member}
                        isSelf={member.id === user?.id}
                        roles={assignableRoles}
                        branchOptions={branchOptions}
                        activityOptions={activityOptions}
                        departmentOptions={departmentOptions}
                        terminalOptions={terminalOptions}
                        onDone={() => setEditingId(null)}
                        onError={(message) => setError(message)}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </Table>
        </Card>
      )}

      {view === "active" && canManage && roles.data && <RoleChecklist roles={invitationRoles} />}

      {view === "active" && (
        <InvitationsSection
          tenantId={tenantId}
          invitations={invitations.data ?? []}
          roles={invitationRoles}
          branchOptions={branchOptions}
          activityOptions={activityOptions}
          departmentOptions={departmentOptions}
          terminalOptions={terminalOptions}
          canManage={canManage}
          invitationsError={invitations.isError}
        />
      )}
    </div>
  );
}
