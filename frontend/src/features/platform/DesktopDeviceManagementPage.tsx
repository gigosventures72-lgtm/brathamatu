import { useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, Field, PageHeader, PageLoader } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import {
  useDesktopDevices,
  useRevokeDesktopDevice,
  type DesktopDevice,
} from "../../lib/devices/hooks";

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "The device request could not be completed.";
}

function timestamp(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "Not recorded";
}

export function DesktopDeviceManagementPage() {
  const [page, setPage] = useState(1);
  const user = useCurrentUser();
  const devices = useDesktopDevices(page);
  const revokeDevice = useRevokeDesktopDevice();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const canManage = user.data?.permissions.includes("devices.manage") ?? false;

  if (user.isLoading || devices.isLoading) return <PageLoader label="Loading desktop devices…" />;

  function revoke(event: FormEvent<HTMLFormElement>, device: DesktopDevice) {
    event.preventDefault();
    const reason = reasons[device.id]?.trim() ?? "";
    if (reason.length < 3) {
      setError("Enter an audit reason of at least three characters before revoking a device.");
      return;
    }

    setError("");
    setNotice("");
    revokeDevice.mutate(
      { id: device.id, reason },
      {
        onSuccess: () => {
          setReasons((current) => ({ ...current, [device.id]: "" }));
          setNotice(`Access revoked for ${device.user.name}'s ${device.platform} installation.`);
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  const collection = devices.data;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow="Platform control plane"
        title="Desktop devices"
        description="Review registered installations, current versions, sync activity, and update failures. Revocation invalidates the installation's access token; the user must sign in with their password to reauthorize it."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      {(user.isError || devices.isError) && (
        <Alert kind="error">
          Desktop device records could not be loaded. Check your platform access and try again.
        </Alert>
      )}
      {!canManage && (
        <Alert kind="info">You can review device records but cannot revoke installations.</Alert>
      )}

      {collection && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card title="Registered installations">
              <p className="text-2xl font-semibold">{collection.summary.total_devices}</p>
            </Card>
            <Card title="Active">
              <p className="text-2xl font-semibold">{collection.summary.active_devices}</p>
            </Card>
            <Card title="Revoked">
              <p className="text-2xl font-semibold">{collection.summary.revoked_devices}</p>
            </Card>
            <Card title="Recorded update failures">
              <p className="text-2xl font-semibold">{collection.summary.update_failures}</p>
            </Card>
          </div>

          <Card
            title="Installation analytics"
            description="Counts reflect registered devices and allowlisted events reported by desktop installations."
          >
            <div className="grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="mb-2 text-sm font-semibold">Platform distribution</h3>
                {collection.summary.by_platform.length ? (
                  <ul className="space-y-1 text-sm">
                    {collection.summary.by_platform.map((item) => (
                      <li key={item.platform} className="flex justify-between">
                        <span>{item.platform}</span>
                        <span>{item.total}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ws-muted">No installations registered.</p>
                )}
              </div>
              <div>
                <h3 className="mb-2 text-sm font-semibold">Version distribution</h3>
                {collection.summary.by_version.length ? (
                  <ul className="space-y-1 text-sm">
                    {collection.summary.by_version.map((item) => (
                      <li key={item.version} className="flex justify-between">
                        <span>{item.version}</span>
                        <span>{item.total}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-ws-muted">No version data recorded.</p>
                )}
              </div>
            </div>
          </Card>

          <Card
            title="Registered devices"
            description="Device identifiers and raw diagnostics are not exposed in this view."
          >
            {collection.devices.length === 0 ? (
              <p className="text-sm text-ws-muted">No desktop installations have registered yet.</p>
            ) : (
              <ul className="divide-y divide-ws-line">
                {collection.devices.map((device) => (
                  <li key={device.id} className="space-y-4 py-5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="font-semibold">{device.user.name}</h3>
                        <p className="text-sm text-ws-muted">
                          {device.user.email} · {device.tenant?.name ?? "No tenant selected"}
                        </p>
                      </div>
                      <Badge tone={device.revoked_at ? "gray" : "green"}>
                        {device.revoked_at ? "Revoked" : "Active"}
                      </Badge>
                    </div>
                    <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <dt className="text-ws-muted">Platform</dt>
                        <dd>
                          {device.platform} · {device.architecture}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ws-muted">App version</dt>
                        <dd>{device.app_version}</dd>
                      </div>
                      <div>
                        <dt className="text-ws-muted">Last seen</dt>
                        <dd>{timestamp(device.last_seen_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-ws-muted">Last sync attempt</dt>
                        <dd>{timestamp(device.last_sync_at)}</dd>
                      </div>
                      <div>
                        <dt className="text-ws-muted">Update failures</dt>
                        <dd>
                          {device.update_failure_count}
                          {device.last_update_failure_code
                            ? ` · ${device.last_update_failure_code}`
                            : ""}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-ws-muted">Last update failure</dt>
                        <dd>{timestamp(device.last_update_failed_at)}</dd>
                      </div>
                    </dl>

                    {canManage && !device.revoked_at && (
                      <form
                        onSubmit={(event) => revoke(event, device)}
                        className="flex flex-wrap items-end gap-3"
                      >
                        <Field
                          label={`Audit reason for revoking ${device.user.name}'s device`}
                          id={`device-revoke-${device.id}`}
                          name={`device-revoke-${device.id}`}
                          value={reasons[device.id] ?? ""}
                          onChange={(event) =>
                            setReasons((current) => ({
                              ...current,
                              [device.id]: event.target.value,
                            }))
                          }
                          minLength={3}
                          maxLength={500}
                          required
                        />
                        <Button type="submit" variant="danger" loading={revokeDevice.isPending}>
                          Revoke access
                        </Button>
                      </form>
                    )}
                    {device.reauth_required && (
                      <p className="text-sm text-ws-muted">
                        The user must sign in with their password to reauthorize this installation.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {collection.pagination.total > 0 && (
              <div className="mt-5 flex items-center justify-between gap-3 border-t border-ws-line pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </Button>
                <p className="text-sm text-ws-muted">
                  Page {collection.pagination.current_page} of {collection.pagination.last_page}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page >= collection.pagination.last_page}
                  onClick={() =>
                    setPage((current) => Math.min(collection.pagination.last_page, current + 1))
                  }
                >
                  Next
                </Button>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
