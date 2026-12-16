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
import { ApiError } from "../../lib/api/client";
import { formatDateTime } from "../../lib/formatting";
import {
  useAllocateDomain,
  useBlockDomain,
  useDomainReservations,
  useDomainSettings,
  useTenantDomains,
  useUpdateDomainSettings,
} from "../../lib/platformAdmin/hooks";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function domainStatusTone(status: string): "green" | "amber" | "red" | "gray" {
  if (status === "allocated" || status === "active") return "green";
  if (status === "reserved" || status === "pending") return "amber";
  if (status === "suspended" || status === "blocked" || status === "expired") return "red";
  return "gray";
}

export function PlatformDomainsPage() {
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [reservationStatus, setReservationStatus] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const domains = useTenantDomains(appliedSearch, page);
  const reservations = useDomainReservations(reservationStatus, 1);
  const settings = useDomainSettings();
  const updateSettings = useUpdateDomainSettings();
  const allocate = useAllocateDomain();
  const block = useBlockDomain();

  function searchDomains(event: FormEvent) {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setPage(1);
  }

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setNotice(null);
    updateSettings.mutate(
      {
        reservation_minutes: Number(data.get("reservation_minutes")),
        verification_minutes: Number(data.get("verification_minutes")),
        invitation_days: Number(data.get("invitation_days")),
      },
      {
        onSuccess: () => setNotice("Domain settings saved."),
        onError: (err) => setError(errorText(err, "Could not save domain settings.")),
      },
    );
  }

  function allocateDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setNotice(null);
    allocate.mutate(
      { tenantUuid: String(data.get("tenant_uuid") ?? ""), slug: String(data.get("slug") ?? "") },
      {
        onSuccess: (result) => {
          setNotice(`Allocated ${result.subdomain}.`);
          event.currentTarget.reset();
        },
        onError: (err) =>
          setError(
            err instanceof ApiError
              ? (err.details.slug?.[0] ?? err.message)
              : "Could not allocate the domain.",
          ),
      },
    );
  }

  function blockDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError(null);
    setNotice(null);
    block.mutate(
      {
        slug: String(data.get("slug") ?? ""),
        reason: String(data.get("reason") ?? "") || undefined,
      },
      {
        onSuccess: (result) => {
          setNotice(`Blocked ${result.slug}.`);
          event.currentTarget.reset();
        },
        onError: (err) => setError(errorText(err, "Could not block the domain.")),
      },
    );
  }

  const domainRows = domains.data?.data ?? [];
  const reservationRows = reservations.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Domains & addresses"
        description="Manage tenant subdomains, pending registrations, reserved names, and domain timing settings."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <Card title="Domain settings">
        {settings.isLoading ? (
          <PageLoader label="Loading settings…" />
        ) : settings.data ? (
          <form onSubmit={saveSettings} className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Reservation window (minutes)"
              name="reservation_minutes"
              type="number"
              min={5}
              max={1440}
              defaultValue={settings.data.reservation_minutes}
              hint="How long a registrant has to verify before the address is released."
            />
            <Field
              label="Verification window (minutes)"
              name="verification_minutes"
              type="number"
              min={5}
              max={1440}
              defaultValue={settings.data.verification_minutes}
            />
            <Field
              label="Invitation validity (days)"
              name="invitation_days"
              type="number"
              min={1}
              max={30}
              defaultValue={settings.data.invitation_days}
            />
            <div className="sm:col-span-3">
              <Button type="submit" loading={updateSettings.isPending}>
                Save settings
              </Button>
            </div>
          </form>
        ) : null}
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Allocate a domain">
          <p className="mb-4 text-sm text-gray-600">
            Manually assign a generated workspace address to a tenant. The slug must be one the
            domain engine generates from the tenant name.
          </p>
          <CollapsibleForm label="Allocate domain">
            <form onSubmit={allocateDomain} className="space-y-3">
              <Field label="Tenant UUID" name="tenant_uuid" required placeholder="01J…" />
              <Field label="Slug" name="slug" required placeholder="acme-retail" />
              <Button type="submit" loading={allocate.isPending}>
                Allocate
              </Button>
            </form>
          </CollapsibleForm>
        </Card>

        <Card title="Block a domain name">
          <p className="mb-4 text-sm text-gray-600">
            Reserve a slug so no tenant can register it — useful for brand protection or abuse
            prevention.
          </p>
          <CollapsibleForm label="Block domain">
            <form onSubmit={blockDomain} className="space-y-3">
              <Field label="Slug" name="slug" required placeholder="competitor-name" />
              <Field label="Reason" name="reason" placeholder="Optional reason" />
              <Button type="submit" variant="danger" loading={block.isPending}>
                Block
              </Button>
            </form>
          </CollapsibleForm>
        </Card>
      </div>

      <Card
        title="Allocated domains"
        actions={
          <form onSubmit={searchDomains} className="flex gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search slug…"
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
            />
            <Button type="submit" variant="secondary">
              Search
            </Button>
          </form>
        }
      >
        {domains.isLoading && <PageLoader label="Loading domains…" />}
        {!domains.isLoading && domainRows.length === 0 && (
          <EmptyState title="No domains" description="Allocated tenant domains will appear here." />
        )}
        {domainRows.length > 0 && (
          <Table headers={["Slug", "Tenant", "Status", "Custom domain", "Allocated"]}>
            {domainRows.map((domain) => (
              <tr key={domain.uuid} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono text-xs text-gray-900">{domain.slug}</td>
                <td className="px-4 py-3 text-sm text-gray-700">{domain.tenant?.name ?? "—"}</td>
                <td className="px-4 py-3">
                  <Badge tone={domainStatusTone(domain.status)}>{domain.status}</Badge>
                </td>
                <td className="px-4 py-3 text-xs text-gray-600">{domain.custom_domain ?? "—"}</td>
                <td className="px-4 py-3 text-xs text-gray-500">
                  {domain.allocated_at ? formatDateTime(domain.allocated_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>
        )}
        {domains.data && domains.data.last_page > 1 && (
          <div className="mt-4 flex items-center justify-between text-sm text-gray-600">
            <span>
              Page {domains.data.current_page} of {domains.data.last_page} · {domains.data.total}{" "}
              domains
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
                disabled={page >= domains.data.last_page}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Card
        title="Registration reservations"
        actions={
          <Select
            label=""
            name="reservation_status"
            value={reservationStatus}
            onChange={(event) => setReservationStatus(event.target.value)}
            className="w-auto"
          >
            <option value="">All statuses</option>
            <option value="reserved">Reserved</option>
            <option value="expired">Expired</option>
            <option value="consumed">Consumed</option>
          </Select>
        }
      >
        {reservations.isLoading && <PageLoader label="Loading reservations…" />}
        {!reservations.isLoading && reservationRows.length === 0 && (
          <EmptyState title="No reservations" />
        )}
        {reservationRows.length > 0 && (
          <Table headers={["Slug", "Business", "Owner email", "Status", "Expires"]}>
            {reservationRows.map((reservation) => (
              <tr key={reservation.uuid} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono text-xs text-gray-900">{reservation.slug}</td>
                <td className="px-4 py-3 text-sm text-gray-700">{reservation.business_name}</td>
                <td className="px-4 py-3 text-sm text-gray-600">
                  {reservation.owner_email ?? "—"}
                </td>
                <td className="px-4 py-3">
                  <Badge tone={domainStatusTone(reservation.status)}>{reservation.status}</Badge>
                </td>
                <td className="px-4 py-3 text-xs text-gray-500">
                  {reservation.expires_at ? formatDateTime(reservation.expires_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
