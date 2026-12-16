import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CollapsibleForm,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  Select,
  Table,
} from "../../components/ui";
import { ApiError, getStoredUserId } from "../../lib/api/client";
import { formatDateTime } from "../../lib/formatting";
import type { PlatformUser } from "../../lib/api/platformAdmin";
import {
  useAssignPlatformRole,
  useInvitePlatformUser,
  usePlatformRoles,
  usePlatformUsers,
  useRevokePlatformRole,
} from "../../lib/platformAdmin/hooks";

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0];
    if (Array.isArray(first) && typeof first[0] === "string") return first[0];
    return error.message;
  }
  return fallback;
}

function UserRow({
  user,
  roles,
  currentUserId,
}: {
  user: PlatformUser;
  roles: { slug: string; name: string }[];
  currentUserId: string | null;
}) {
  const assign = useAssignPlatformRole();
  const revoke = useRevokePlatformRole();
  const [roleSlug, setRoleSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const assignable = roles.filter((role) => !user.roles.some((r) => r.slug === role.slug));
  const isSelf = currentUserId !== null && user.id === currentUserId;

  async function run(key: string, action: () => Promise<unknown>) {
    setError(null);
    setBusy(key);
    try {
      await action();
    } catch (err) {
      setError(errorText(err, "The role change could not be completed."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <tr className="align-top hover:bg-gray-50">
        <td className="px-4 py-3">
          <div className="font-medium text-gray-900">{user.name}</div>
          <div className="text-xs text-gray-500">{user.email}</div>
          {isSelf && <div className="mt-0.5 text-[11px] font-medium text-ws-gold">you</div>}
        </td>
        <td className="px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {user.roles.map((role) => (
              <span key={role.slug} className="inline-flex items-center gap-1">
                <Badge tone={role.slug === "super-admin" ? "red" : "green"}>{role.name}</Badge>
                <button
                  type="button"
                  disabled={busy !== null || (isSelf && role.slug === "super-admin")}
                  title={
                    isSelf && role.slug === "super-admin"
                      ? "You cannot revoke your own super-admin role"
                      : `Revoke ${role.name}`
                  }
                  onClick={() =>
                    run(`revoke-${role.slug}`, () =>
                      revoke.mutateAsync({ userId: user.id, roleSlug: role.slug }),
                    )
                  }
                  className="rounded-full px-1 text-xs text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                >
                  ×
                </button>
              </span>
            ))}
            {user.roles.length === 0 && <span className="text-xs text-gray-400">No roles</span>}
          </div>
        </td>
        <td className="px-4 py-3 text-xs text-gray-600">
          {user.email_verified ? "Verified" : "Unverified"}
          {user.must_change_password && (
            <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
              password reset pending
            </span>
          )}
        </td>
        <td className="px-4 py-3 text-xs text-gray-600">{user.tenant_memberships}</td>
        <td className="px-4 py-3 text-xs text-gray-500">
          {user.created_at ? formatDateTime(user.created_at) : "—"}
        </td>
        <td className="px-4 py-3">
          {assignable.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={roleSlug}
                onChange={(event) => setRoleSlug(event.target.value)}
                className="rounded-lg border border-ws-line-strong bg-ws-surface px-2 py-1.5 text-xs text-ws-text"
                aria-label={`Assign role to ${user.name}`}
              >
                <option value="">Assign role…</option>
                {assignable.map((role) => (
                  <option key={role.slug} value={role.slug}>
                    {role.name}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                disabled={!roleSlug || busy !== null}
                onClick={() =>
                  run("assign", async () => {
                    await assign.mutateAsync({ userId: user.id, roleSlug });
                    setRoleSlug("");
                  })
                }
              >
                {busy === "assign" ? "…" : "Assign"}
              </Button>
            </div>
          )}
          {error && <p className="mt-1 text-xs text-ws-danger">{error}</p>}
        </td>
      </tr>
    </>
  );
}

export function PlatformUsersPage() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const users = usePlatformUsers(appliedSearch, page);
  const roles = usePlatformRoles();
  const invite = useInvitePlatformUser();
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const sessionUser = getStoredUserId();

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setPage(1);
  }

  function inviteUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setInviteError(null);
    setNotice(null);
    invite.mutate(
      {
        name: String(data.get("name") ?? ""),
        email: String(data.get("email") ?? ""),
        role_slug: String(data.get("role_slug") ?? ""),
      },
      {
        onSuccess: () => {
          setNotice(
            "Platform user invited — a password reset link was emailed so they can set their first password.",
          );
          form.reset();
        },
        onError: (err) => setInviteError(errorText(err, "The invitation could not be sent.")),
      },
    );
  }

  const roleOptions = roles.data ?? [];
  const rows = users.data?.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform users"
        description="Manage staff accounts that operate the BrathaMatu platform — assign platform roles and control access."
      />

      {notice && <Alert kind="success">{notice}</Alert>}

      <Card>
        <CollapsibleForm label="Invite platform user">
          <form onSubmit={inviteUser} className="grid gap-4 sm:grid-cols-3">
            <Field label="Full name" name="name" required minLength={2} />
            <Field label="Email" name="email" type="email" required />
            <Select label="Platform role" name="role_slug" required defaultValue="">
              <option value="" disabled>
                Select a role…
              </option>
              {roleOptions.map((role) => (
                <option key={role.slug} value={role.slug}>
                  {role.name} ({role.permissions_count} permissions)
                </option>
              ))}
            </Select>
            {inviteError && (
              <div className="sm:col-span-3">
                <Alert>{inviteError}</Alert>
              </div>
            )}
            <div className="sm:col-span-3">
              <Button type="submit" disabled={invite.isPending || roleOptions.length === 0}>
                {invite.isPending ? "Sending…" : "Send invitation"}
              </Button>
            </div>
          </form>
        </CollapsibleForm>
      </Card>

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <form onSubmit={submitSearch} className="flex items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or email…"
              className="rounded-lg border border-ws-line-strong bg-ws-surface px-3 py-2 text-sm text-ws-text"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
          {users.data && (
            <span className="text-xs text-gray-500">
              {users.data.total} platform {users.data.total === 1 ? "user" : "users"}
            </span>
          )}
        </div>

        {users.isPending && <PageLoader label="Loading platform users…" />}
        {users.isError && <Alert>Platform users could not be loaded.</Alert>}

        {users.data && (
          <>
            {rows.length === 0 ? (
              <EmptyState
                title="No platform users found"
                description="Invite a team member to give them platform access."
              />
            ) : (
              <Table headers={["User", "Roles", "Status", "Tenants", "Joined", "Manage"]}>
                {rows.map((user) => (
                  <UserRow
                    key={user.id}
                    user={user}
                    roles={roleOptions}
                    currentUserId={sessionUser}
                  />
                ))}
              </Table>
            )}
            {users.data.last_page > 1 && (
              <div className="mt-4 flex items-center justify-between text-sm text-gray-600">
                <span>
                  Page {users.data.current_page} of {users.data.last_page} · {users.data.total}{" "}
                  users
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={page >= users.data.last_page}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
