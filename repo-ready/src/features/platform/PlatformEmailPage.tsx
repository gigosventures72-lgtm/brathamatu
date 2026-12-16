import { useState, type FormEvent } from "react";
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
import { formatDateTime } from "../../lib/formatting";
import {
  useEmailLogs,
  useEmailSettings,
  useRetryEmailLog,
  useSendTestEmail,
  useUpdateEmailSettings,
} from "../../lib/platformAdmin/hooks";

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

function statusTone(status: string): "green" | "amber" | "red" | "gray" {
  if (status === "delivered" || status === "accepted") return "green";
  if (status === "queued" || status === "processing" || status === "sent") return "amber";
  if (status === "failed" || status === "bounced") return "red";
  return "gray";
}

export function PlatformEmailPage() {
  const settings = useEmailSettings();
  const logs = useEmailLogs(1);
  const updateSettings = useUpdateEmailSettings();
  const sendTest = useSendTestEmail();
  const retryLog = useRetryEmailLog();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testRecipient, setTestRecipient] = useState("");

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(null);
    setNotice(null);
    updateSettings.mutate(
      {
        provider: String(data.get("provider") ?? "smtp"),
        host: String(data.get("host") ?? "") || null,
        port: data.get("port") ? Number(data.get("port")) : null,
        encryption: String(data.get("encryption") ?? "") || null,
        username: String(data.get("username") ?? "") || null,
        password: String(data.get("password") ?? "") || null,
        from_address: String(data.get("from_address") ?? ""),
        from_name: String(data.get("from_name") ?? ""),
        reply_to_address: String(data.get("reply_to_address") ?? "") || null,
      },
      {
        onSuccess: () => {
          setNotice("Email settings saved.");
          form.reset();
        },
        onError: (err) => setError(errorText(err, "Could not save email settings.")),
      },
    );
  }

  function sendTestEmail(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    sendTest.mutate(testRecipient.trim(), {
      onSuccess: () =>
        setNotice(
          `Test email queued for ${testRecipient.trim()}. Check delivery logs for the result.`,
        ),
      onError: (err) => setError(errorText(err, "Could not queue the test email.")),
    });
  }

  if (settings.isLoading) return <PageLoader label="Loading email settings…" />;
  const current = settings.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email delivery"
        description="Configure the outbound mail provider, send a test message, and monitor every transactional email."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Provider settings">
          {current && (
            <form onSubmit={saveSettings} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="Provider" name="provider" defaultValue={current.provider}>
                  <option value="smtp">SMTP</option>
                  <option value="log">Log (development)</option>
                </Select>
                <Field
                  label="Host"
                  name="host"
                  defaultValue={current.host ?? ""}
                  placeholder="mail.example.com"
                />
                <Field label="Port" name="port" type="number" defaultValue={current.port ?? ""} />
                <Select
                  label="Encryption"
                  name="encryption"
                  defaultValue={current.encryption ?? ""}
                >
                  <option value="">None</option>
                  <option value="tls">TLS</option>
                  <option value="ssl">SSL</option>
                  <option value="smtps">SMTPS</option>
                </Select>
                <Field label="Username" name="username" defaultValue={current.username ?? ""} />
                <Field
                  label={current.password_set ? "Password (leave blank to keep)" : "Password"}
                  name="password"
                  type="password"
                  autoComplete="new-password"
                />
                <Field
                  label="From address"
                  name="from_address"
                  type="email"
                  defaultValue={current.from_address ?? ""}
                  required
                />
                <Field
                  label="From name"
                  name="from_name"
                  defaultValue={current.from_name ?? ""}
                  required
                />
                <Field
                  label="Reply-to address"
                  name="reply_to_address"
                  type="email"
                  defaultValue={current.reply_to_address ?? ""}
                />
              </div>
              <div className="flex items-center gap-3">
                <Button type="submit" loading={updateSettings.isPending}>
                  Save settings
                </Button>
                <Badge tone={current.active ? "green" : "gray"}>
                  {current.active ? "active" : "inactive"}
                </Badge>
              </div>
            </form>
          )}
        </Card>

        <Card title="Send test email">
          <p className="mb-4 text-sm text-gray-600">
            Queues a branded test message through the full delivery pipeline so you can confirm
            provider credentials and inbox placement.
          </p>
          <form onSubmit={sendTestEmail} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field
                label="Recipient"
                name="test_recipient"
                type="email"
                required
                value={testRecipient}
                onChange={(event) => setTestRecipient(event.target.value)}
              />
            </div>
            <Button type="submit" loading={sendTest.isPending}>
              Send test
            </Button>
          </form>
        </Card>
      </div>

      <Card title="Delivery logs">
        {logs.isLoading && <PageLoader label="Loading delivery logs…" />}
        {logs.data && logs.data.data.length === 0 && (
          <EmptyState
            title="No emails yet"
            description="Transactional emails will appear here once the system sends them."
          />
        )}
        {logs.data && logs.data.data.length > 0 && (
          <Table
            headers={["Recipient", "Template", "Status", "Attempts", "Queued", "Accepted", ""]}
          >
            {logs.data.data.map((log) => (
              <tr key={log.uuid} className="hover:bg-gray-50">
                <td className="px-4 py-3 text-sm text-gray-900">{log.recipient}</td>
                <td className="px-4 py-3 font-mono text-xs text-gray-600">{log.template}</td>
                <td className="px-4 py-3">
                  <Badge tone={statusTone(log.status)}>{log.status}</Badge>
                  {log.failure_reason && (
                    <p
                      className="mt-1 max-w-xs truncate text-xs text-red-600"
                      title={log.failure_reason}
                    >
                      {log.failure_reason}
                    </p>
                  )}
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">{log.attempt_count}</td>
                <td className="px-4 py-3 text-xs text-gray-500">
                  {log.queued_at ? formatDateTime(log.queued_at) : "—"}
                </td>
                <td className="px-4 py-3 text-xs text-gray-500">
                  {log.accepted_at ? formatDateTime(log.accepted_at) : "—"}
                </td>
                <td className="px-4 py-3 text-right">
                  {(log.status === "failed" || log.status === "bounced") && (
                    <Button
                      variant="secondary"
                      loading={retryLog.isPending}
                      onClick={() => retryLog.mutate(log.uuid)}
                    >
                      Retry
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
