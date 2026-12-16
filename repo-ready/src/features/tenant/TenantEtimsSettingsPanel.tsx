import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Field } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  fetchTenantEtims,
  updateTenantEtims,
  type TenantEtims,
} from "../../lib/api/tenant-settings";

interface TenantEtimsSettingsPanelProps {
  tenantId: string;
  canUpdate: boolean;
}

const emptyForm: TenantEtims = {
  enabled: false,
  kra_pin: "",
  branch_id: "",
  device_serial: "",
};

export function TenantEtimsSettingsPanel({ tenantId, canUpdate }: TenantEtimsSettingsPanelProps) {
  const queryClient = useQueryClient();
  const queryKey = ["tenants", tenantId, "settings", "etims"];
  const settings = useQuery({
    queryKey,
    queryFn: () => fetchTenantEtims(tenantId),
    retry: false,
  });
  const [values, setValues] = useState<TenantEtims>(emptyForm);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.data) {
      setValues(settings.data);
    }
  }, [settings.data]);

  const save = useMutation({
    mutationFn: () => updateTenantEtims(tenantId, values),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setError(null);
      setSaved(true);
    },
    onError: (cause) => {
      setSaved(false);
      setError(cause instanceof ApiError ? cause.message : "Could not save eTIMS settings.");
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    save.mutate();
  }

  return (
    <Card title="KRA eTIMS — tax-compliant receipts">
      <div className="space-y-4">
        <Alert kind="info">
          Enable this to print KRA eTIMS tax invoices: receipts gain the tax-invoice header, your
          KRA PIN, a VAT breakdown and the eTIMS verification block with a QR code. Keep it off if
          your business is not VAT-registered or does not use eTIMS.
        </Alert>
        {settings.isError && <Alert kind="error">eTIMS settings could not be loaded.</Alert>}
        {error && <Alert kind="error">{error}</Alert>}
        {saved && <Alert kind="success">eTIMS settings saved.</Alert>}
        <form className="space-y-4" onSubmit={submit}>
          <fieldset disabled={!canUpdate || settings.isLoading} className="space-y-4">
            <label className="flex items-center gap-2 text-sm text-ws-text">
              <input
                type="checkbox"
                checked={values.enabled}
                onChange={(event) =>
                  setValues((current) => ({ ...current, enabled: event.target.checked }))
                }
                className="h-4 w-4 rounded border-ws-line-strong"
              />
              Print eTIMS tax-compliant receipts
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="KRA PIN"
                name="etims_kra_pin"
                required={values.enabled}
                maxLength={20}
                placeholder="e.g. P051234567X"
                value={values.kra_pin}
                onChange={(event) =>
                  setValues((current) => ({ ...current, kra_pin: event.target.value }))
                }
                hint="Your business KRA PIN — printed on every receipt."
              />
              <Field
                label="eTIMS branch ID"
                name="etims_branch_id"
                maxLength={60}
                placeholder="Optional — from your KRA eTIMS registration"
                value={values.branch_id}
                onChange={(event) =>
                  setValues((current) => ({ ...current, branch_id: event.target.value }))
                }
              />
              <Field
                label="Device serial number"
                name="etims_device_serial"
                maxLength={120}
                placeholder="Optional — your eTIMS device/OSCU serial"
                value={values.device_serial}
                onChange={(event) =>
                  setValues((current) => ({ ...current, device_serial: event.target.value }))
                }
              />
            </div>
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending} disabled={!canUpdate}>
                Save eTIMS settings
              </Button>
            </div>
          </fieldset>
        </form>
      </div>
    </Card>
  );
}
