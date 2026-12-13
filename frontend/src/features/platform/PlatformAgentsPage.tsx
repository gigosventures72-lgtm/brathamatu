import { useState } from "react";
import {
  Alert,
  Badge,
  Button,
  CollapsibleForm,
  Field,
  PageHeader,
  PageLoader,
  Select,
  StatCard,
  Table,
} from "../../components/ui";
import { formatDate, formatMoney, formatStatusLabel } from "../../lib/formatting";
import {
  useCreatePlatformAgent,
  usePlatformAgent,
  usePlatformAgents,
  useUpdatePlatformAgent,
} from "../../lib/platformAdmin/hooks";
import type { PlatformAgent } from "../../lib/api/platformAdmin";

const STATUS_TONES: Record<string, "gray" | "green" | "red" | "amber" | "blue"> = {
  pending: "amber",
  active: "green",
  suspended: "red",
  requested: "amber",
  approved: "blue",
  paid: "green",
  rejected: "red",
  rewarded: "green",
  void: "gray",
  voided: "gray",
  signed_up: "amber",
};

export function PlatformAgentsPage() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const query = usePlatformAgents({ search, status, page });
  const stats = query.data?.stats;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        title="Referral agents"
        description="Manage agent accounts, commission terms, and referred-business rewards."
      />

      {stats && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <StatCard label="Total agents" value={stats.total} />
          <StatCard label="Active" value={stats.active} />
          <StatCard label="Pending" value={stats.pending} />
          <StatCard label="Suspended" value={stats.suspended} />
          <StatCard label="Referrals" value={stats.referrals} />
          <StatCard label="Rewarded" value={stats.rewarded} />
          <StatCard label="Earnings payable" value={formatMoney(stats.earnings_payable)} />
          <StatCard label="Payouts requested" value={stats.payouts_requested} />
        </div>
      )}

      <CreateAgentForm />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-ws-line bg-ws-card p-4">
        <div>
          <label htmlFor="agent-search" className="block text-xs font-medium text-ws-muted">
            Search
          </label>
          <input
            id="agent-search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Name, email, or code"
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          />
        </div>
        <div>
          <label htmlFor="agent-status" className="block text-xs font-medium text-ws-muted">
            Status
          </label>
          <select
            id="agent-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="mt-1 rounded-lg border border-ws-line-strong bg-ws-sunken px-3 py-2 text-sm text-ws-text"
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      {query.isError && <Alert kind="error">Could not load agents.</Alert>}
      {query.isLoading && <PageLoader label="Loading agents…" />}

      {query.data && (
        <>
          <Table
            headers={["Agent", "Code", "Status", "Commission", "Referrals", "Earnings", "Joined", ""]}
          >
            {query.data.agents.map((agent) => (
              <tr key={agent.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3">
                  <p className="font-medium text-ws-text">{agent.user?.name ?? "—"}</p>
                  <p className="text-xs text-ws-muted">{agent.user?.email ?? ""}</p>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-ws-muted">{agent.referral_code}</td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[agent.status] ?? "gray"}>
                    {formatStatusLabel(agent.status)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-text">
                  {agent.commission_type === "percent"
                    ? `${agent.commission_value}%`
                    : formatMoney(agent.commission_value)}
                </td>
                <td className="px-4 py-3 text-ws-text">{agent.referrals_count}</td>
                <td className="px-4 py-3 text-ws-text">{formatMoney(agent.earnings_total)}</td>
                <td className="px-4 py-3 text-ws-muted">
                  {agent.created_at ? formatDate(agent.created_at) : "—"}
                </td>
                <td className="px-4 py-3">
                  <Button
                    variant={selectedUuid === agent.uuid ? "primary" : "secondary"}
                    onClick={() =>
                      setSelectedUuid((current) => (current === agent.uuid ? null : agent.uuid))
                    }
                  >
                    {selectedUuid === agent.uuid ? "Close" : "Manage"}
                  </Button>
                </td>
              </tr>
            ))}
          </Table>

          {query.data.agents.length === 0 && (
            <Alert kind="info">No agents match the current filters.</Alert>
          )}

          <div className="flex items-center justify-between text-sm text-ws-muted">
            <span>
              Page {query.data.pagination.current_page} of {query.data.pagination.last_page} ·{" "}
              {query.data.pagination.total} agents
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                disabled={query.data.pagination.current_page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={query.data.pagination.current_page >= query.data.pagination.last_page}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}

      {selectedUuid && <AgentDetailPanel uuid={selectedUuid} onClose={() => setSelectedUuid(null)} />}
    </div>
  );
}

function CreateAgentForm() {
  const create = useCreatePlatformAgent();
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    password_confirmation: "",
    phone: "",
    commission_type: "flat" as "flat" | "percent",
    commission_value: "",
    notes: "",
  });
  const [error, setError] = useState("");

  function set(field: keyof typeof form) {
    return (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [field]: event.target.value }));
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    if (form.password !== form.password_confirmation) {
      setError("Passwords do not match.");
      return;
    }
    try {
      await create.mutateAsync({
        name: form.name,
        email: form.email,
        password: form.password,
        password_confirmation: form.password_confirmation,
        phone: form.phone || undefined,
        commission_type: form.commission_type,
        commission_value: form.commission_value ? Number(form.commission_value) : undefined,
        notes: form.notes || undefined,
      });
      setForm({
        name: "",
        email: "",
        password: "",
        password_confirmation: "",
        phone: "",
        commission_type: "flat",
        commission_value: "",
        notes: "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the agent.");
    }
  }

  return (
    <CollapsibleForm label="Create agent account">
      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
        {error && <div className="sm:col-span-2"><Alert kind="error">{error}</Alert></div>}
        <Field label="Full name" name="name" required value={form.name} onChange={set("name")} />
        <Field label="Email" name="email" type="email" required value={form.email} onChange={set("email")} />
        <Field label="Phone" name="phone" type="tel" value={form.phone} onChange={set("phone")} />
        <Field label="Password" name="password" type="password" required value={form.password} onChange={set("password")} />
        <Field
          label="Confirm password"
          name="password_confirmation"
          type="password"
          required
          value={form.password_confirmation}
          onChange={set("password_confirmation")}
        />
        <Select
          label="Commission type"
          name="commission_type"
          value={form.commission_type}
          onChange={set("commission_type")}
        >
          <option value="flat">Flat amount per rewarded referral</option>
          <option value="percent">Percentage of eligible payments</option>
        </Select>
        <Field
          label="Commission value"
          name="commission_value"
          type="number"
          min="0"
          step="0.01"
          value={form.commission_value}
          onChange={set("commission_value")}
          hint={form.commission_type === "percent" ? "e.g. 10 for 10%" : "e.g. 500 for KES 500"}
        />
        <div className="sm:col-span-2">
          <Field label="Notes (internal)" name="notes" value={form.notes} onChange={set("notes")} />
        </div>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" loading={create.isPending}>
            Create agent
          </Button>
        </div>
      </form>
    </CollapsibleForm>
  );
}

function AgentDetailPanel({ uuid, onClose }: { uuid: string; onClose: () => void }) {
  const detail = usePlatformAgent(uuid);
  const update = useUpdatePlatformAgent();
  const [commissionType, setCommissionType] = useState<"flat" | "percent">("flat");
  const [commissionValue, setCommissionValue] = useState("");
  const [notes, setNotes] = useState("");
  const [initialized, setInitialized] = useState(false);

  const profile = detail.data?.profile;
  if (profile && !initialized) {
    setCommissionType(profile.commission_type === "percent" ? "percent" : "flat");
    setCommissionValue(String(profile.commission_value));
    setNotes(profile.notes ?? "");
    setInitialized(true);
  }

  async function saveCommission() {
    await update.mutateAsync({
      uuid,
      body: {
        commission_type: commissionType,
        commission_value: Number(commissionValue) || 0,
        notes: notes || null,
      },
    });
  }

  async function setStatus(next: "pending" | "active" | "suspended") {
    await update.mutateAsync({ uuid, body: { status: next } });
  }

  if (detail.isLoading) return <PageLoader label="Loading agent…" />;
  if (detail.isError || !detail.data) {
    return <Alert kind="error">Could not load the agent details.</Alert>;
  }

  const { referrals, earnings, payouts, share_url } = detail.data;

  return (
    <div className="ws-card space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-ws-text">
            {profile?.user?.name ?? "Agent"}{" "}
            <Badge tone={STATUS_TONES[profile?.status ?? ""] ?? "gray"}>
              {formatStatusLabel(profile?.status ?? "")}
            </Badge>
          </h2>
          <p className="mt-1 text-sm text-ws-muted">
            {profile?.user?.email} · Code <span className="font-mono">{profile?.referral_code}</span> ·{" "}
            <span className="font-mono text-xs">{share_url}</span>
          </p>
        </div>
        <div className="flex gap-2">
          {profile?.status === "pending" && (
            <Button onClick={() => setStatus("active")}>Approve</Button>
          )}
          {profile?.status === "active" && (
            <Button variant="secondary" onClick={() => setStatus("suspended")}>
              Suspend
            </Button>
          )}
          {profile?.status === "suspended" && (
            <Button variant="secondary" onClick={() => setStatus("active")}>
              Reactivate
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      {update.isError && <Alert kind="error">Could not update the agent.</Alert>}
      {update.isSuccess && <Alert kind="success">Agent updated.</Alert>}

      <div className="grid gap-4 rounded-xl border border-ws-line p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Select
          label="Commission type"
          name="detail-commission-type"
          value={commissionType}
          onChange={(e) => setCommissionType(e.target.value as "flat" | "percent")}
        >
          <option value="flat">Flat amount</option>
          <option value="percent">Percent</option>
        </Select>
        <Field
          label="Commission value"
          name="detail-commission-value"
          type="number"
          min="0"
          step="0.01"
          value={commissionValue}
          onChange={(e) => setCommissionValue(e.target.value)}
        />
        <div className="sm:col-span-2">
          <Field label="Notes" name="detail-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
          <Button onClick={saveCommission} loading={update.isPending}>
            Save commission
          </Button>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold text-ws-text">Referred businesses</h3>
        <Table headers={["Business", "Status", "Earning", "Joined"]}>
          {referrals.map((referral) => (
            <tr key={referral.uuid} className="hover:bg-ws-raised/50">
              <td className="px-4 py-3">
                <p className="font-medium text-ws-text">{referral.business_name ?? "—"}</p>
                <p className="text-xs text-ws-muted">{referral.slug ?? ""}</p>
              </td>
              <td className="px-4 py-3">
                <Badge tone={STATUS_TONES[referral.status] ?? "gray"}>
                  {formatStatusLabel(referral.status)}
                </Badge>
              </td>
              <td className="px-4 py-3 text-ws-text">
                {referral.earning_amount !== null ? formatMoney(referral.earning_amount) : "—"}
              </td>
              <td className="px-4 py-3 text-ws-muted">
                {referral.created_at ? formatDate(referral.created_at) : "—"}
              </td>
            </tr>
          ))}
        </Table>
        {referrals.length === 0 && <p className="text-sm text-ws-muted">No referrals yet.</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ws-text">Earnings</h3>
          <Table headers={["Business", "Amount", "Status", "Date"]}>
            {earnings.map((earning) => (
              <tr key={earning.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 text-ws-text">{earning.business_name ?? "—"}</td>
                <td className="px-4 py-3 text-ws-text">{formatMoney(earning.amount)}</td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[earning.status] ?? "gray"}>
                    {formatStatusLabel(earning.status)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {earning.created_at ? formatDate(earning.created_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>
          {earnings.length === 0 && <p className="text-sm text-ws-muted">No earnings yet.</p>}
        </div>
        <div>
          <h3 className="mb-2 text-sm font-semibold text-ws-text">Payouts</h3>
          <Table headers={["Amount", "Status", "Date"]}>
            {payouts.map((payout) => (
              <tr key={payout.uuid} className="hover:bg-ws-raised/50">
                <td className="px-4 py-3 text-ws-text">{formatMoney(payout.amount)}</td>
                <td className="px-4 py-3">
                  <Badge tone={STATUS_TONES[payout.status] ?? "gray"}>
                    {formatStatusLabel(payout.status)}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-ws-muted">
                  {payout.created_at ? formatDate(payout.created_at) : "—"}
                </td>
              </tr>
            ))}
          </Table>
          {payouts.length === 0 && <p className="text-sm text-ws-muted">No payouts yet.</p>}
        </div>
      </div>
    </div>
  );
}
