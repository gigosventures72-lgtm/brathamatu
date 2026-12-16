import { useEffect, useState } from "react";
import { Alert, Button, Field, PageHeader, PageLoader, Select } from "../../components/ui";
import { useAgentDashboard, useUpdateAgentProfile } from "../../lib/agent/hooks";

export function AgentProfilePage() {
  const query = useAgentDashboard();
  const update = useUpdateAgentProfile();
  const [phone, setPhone] = useState("");
  const [payoutMethod, setPayoutMethod] = useState("");
  const [payoutAccount, setPayoutAccount] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (query.data) {
      setPhone(query.data.profile.phone ?? "");
      setPayoutMethod(query.data.profile.payout_method ?? "");
      setPayoutAccount(query.data.profile.payout_account ?? "");
    }
  }, [query.data]);

  if (query.isLoading) return <PageLoader label="Loading your profile…" />;
  if (query.isError || !query.data) {
    return <Alert kind="error">Could not load your profile. Please try again.</Alert>;
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaved(false);
    try {
      await update.mutateAsync({
        phone: phone.trim() || null,
        payout_method: payoutMethod || null,
        payout_account: payoutAccount.trim() || null,
      });
      setSaved(true);
    } catch {
      // error surfaced via update.isError
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Payout details"
        description="Keep your contact and payout information up to date so we can pay your commissions."
      />

      {saved && <Alert kind="success">Your payout details were saved.</Alert>}
      {update.isError && <Alert kind="error">Could not save your payout details.</Alert>}

      <form onSubmit={onSubmit} className="ws-card space-y-4 p-6">
        <Field label="Phone" name="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} hint="Used for payout coordination." />
        <Select
          label="Payout method"
          name="payout_method"
          value={payoutMethod}
          onChange={(e) => setPayoutMethod(e.target.value)}
        >
          <option value="">Select a method…</option>
          <option value="mpesa">M-Pesa</option>
          <option value="bank">Bank transfer</option>
          <option value="cash">Cash pickup</option>
          <option value="other">Other</option>
        </Select>
        <Field
          label="Payout account / details"
          name="payout_account"
          value={payoutAccount}
          onChange={(e) => setPayoutAccount(e.target.value)}
          hint="e.g. M-Pesa number, bank account and branch, or pickup location."
        />
        <div className="flex justify-end">
          <Button type="submit" loading={update.isPending}>
            Save details
          </Button>
        </div>
      </form>
    </div>
  );
}
