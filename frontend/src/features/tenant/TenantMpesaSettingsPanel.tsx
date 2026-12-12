import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Field, Select } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  fetchTenantMpesaSettings,
  removeTenantMpesaSettings,
  updateTenantMpesaSettings,
  type TenantMpesaSettings,
} from "../../lib/api/tenant-settings";

interface TenantMpesaSettingsPanelProps {
  tenantId: string;
  canUpdate: boolean;
}

interface MpesaForm {
  environment: "sandbox" | "production";
  shortcode: string;
  transaction_type: "CustomerPayBillOnline" | "CustomerBuyGoodsOnline";
  account_reference: string;
  consumer_key: string;
  consumer_secret: string;
  passkey: string;
}

const emptyForm: MpesaForm = {
  environment: "sandbox",
  shortcode: "",
  transaction_type: "CustomerPayBillOnline",
  account_reference: "",
  consumer_key: "",
  consumer_secret: "",
  passkey: "",
};

function configuredFields(settings: TenantMpesaSettings | undefined): string[] {
  if (!settings) return [];

  return Object.entries(settings.credentials_configured)
    .filter(([, configured]) => configured)
    .map(([field]) => field.replace(/_/g, " "));
}

export function TenantMpesaSettingsPanel({ tenantId, canUpdate }: TenantMpesaSettingsPanelProps) {
  const queryClient = useQueryClient();
  const queryKey = ["tenants", tenantId, "settings", "mpesa"];
  const settings = useQuery({
    queryKey,
    queryFn: () => fetchTenantMpesaSettings(tenantId),
    retry: false,
  });
  const [values, setValues] = useState<MpesaForm>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    setValues((current) => ({
      ...current,
      environment: settings.data.environment,
      shortcode: settings.data.shortcode,
      transaction_type: settings.data.transaction_type,
      account_reference: settings.data.account_reference,
    }));
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () => updateTenantMpesaSettings(tenantId, values),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setValues((current) => ({ ...current, consumer_key: "", consumer_secret: "", passkey: "" }));
      setError(null);
      setSaved(true);
    },
    onError: (cause) => {
      setSaved(false);
      setError(cause instanceof ApiError ? cause.message : "Could not save M-Pesa settings.");
    },
  });
  const remove = useMutation({
    mutationFn: () => removeTenantMpesaSettings(tenantId),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setValues(emptyForm);
      setError(null);
      setSaved(false);
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : "Could not remove M-Pesa settings.");
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    save.mutate();
  }

  const configured = settings.data?.configured ?? false;

  return (
    <Card title="M-Pesa — STK Push, Paybill & Till">
      <div className="space-y-4">
        <Alert kind="info">
          Configure your Safaricom Daraja (M-Pesa) credentials to offer STK Push, Paybill and Till
          payments at POS checkout. Sandbox uses the Daraja sandbox — no real money moves. Select
          Production with live Daraja production credentials to accept real M-Pesa payments. Saved
          credentials are encrypted and never returned to the browser.
        </Alert>
        {settings.isError && <Alert kind="error">M-Pesa settings could not be loaded.</Alert>}
        {error && <Alert kind="error">{error}</Alert>}
        {saved && <Alert kind="success">M-Pesa credentials saved securely.</Alert>}
        {configured && (
          <p className="text-sm text-gray-700" role="status">
            Credentials saved: {configuredFields(settings.data).join(", ")}.
          </p>
        )}
        <form className="space-y-4" onSubmit={submit}>
          <fieldset disabled={!canUpdate || settings.isLoading} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Credential environment"
                name="mpesa_environment"
                value={values.environment}
                onChange={(event) => {
                  const environment = event.target.value;
                  if (environment === "sandbox" || environment === "production") {
                    setValues((current) => ({ ...current, environment }));
                  }
                }}
              >
                <option value="sandbox">Sandbox (Daraja test)</option>
                <option value="production">Production (live M-Pesa)</option>
              </Select>
              <Field
                label="Business shortcode"
                name="mpesa_shortcode"
                required
                minLength={5}
                maxLength={12}
                inputMode="numeric"
                value={values.shortcode}
                onChange={(event) =>
                  setValues((current) => ({ ...current, shortcode: event.target.value }))
                }
              />
              <Select
                label="STK transaction type"
                name="mpesa_transaction_type"
                value={values.transaction_type}
                onChange={(event) => {
                  const transactionType = event.target.value;
                  if (
                    transactionType === "CustomerPayBillOnline" ||
                    transactionType === "CustomerBuyGoodsOnline"
                  ) {
                    setValues((current) => ({ ...current, transaction_type: transactionType }));
                  }
                }}
              >
                <option value="CustomerPayBillOnline">Paybill</option>
                <option value="CustomerBuyGoodsOnline">Till (Buy Goods)</option>
              </Select>
              <Field
                label="Account reference (optional)"
                name="mpesa_account_reference"
                maxLength={50}
                value={values.account_reference}
                onChange={(event) =>
                  setValues((current) => ({
                    ...current,
                    account_reference: event.target.value,
                  }))
                }
                hint="Shown on the customer's M-Pesa statement — e.g. your paybill account number or till name. Leave blank to use the sale reference."
              />
            </div>
            <Field
              label="Daraja consumer key"
              name="mpesa_consumer_key"
              type="password"
              autoComplete="new-password"
              required={!settings.data?.credentials_configured.consumer_key}
              placeholder={
                settings.data?.credentials_configured.consumer_key
                  ? "Saved — leave blank to keep"
                  : ""
              }
              value={values.consumer_key}
              onChange={(event) =>
                setValues((current) => ({ ...current, consumer_key: event.target.value }))
              }
            />
            <Field
              label="Daraja consumer secret"
              name="mpesa_consumer_secret"
              type="password"
              autoComplete="new-password"
              required={!settings.data?.credentials_configured.consumer_secret}
              placeholder={
                settings.data?.credentials_configured.consumer_secret
                  ? "Saved — leave blank to keep"
                  : ""
              }
              value={values.consumer_secret}
              onChange={(event) =>
                setValues((current) => ({ ...current, consumer_secret: event.target.value }))
              }
            />
            <Field
              label="STK passkey"
              name="mpesa_passkey"
              type="password"
              autoComplete="new-password"
              required={!settings.data?.credentials_configured.passkey}
              placeholder={
                settings.data?.credentials_configured.passkey ? "Saved — leave blank to keep" : ""
              }
              value={values.passkey}
              onChange={(event) =>
                setValues((current) => ({ ...current, passkey: event.target.value }))
              }
            />
            <div className="flex flex-wrap justify-end gap-2">
              {configured && (
                <Button
                  type="button"
                  variant="secondary"
                  loading={remove.isPending}
                  disabled={!canUpdate}
                  onClick={() => remove.mutate()}
                >
                  Remove credentials
                </Button>
              )}
              <Button type="submit" loading={save.isPending} disabled={!canUpdate}>
                Save M-Pesa settings
              </Button>
            </div>
          </fieldset>
        </form>
      </div>
    </Card>
  );
}
