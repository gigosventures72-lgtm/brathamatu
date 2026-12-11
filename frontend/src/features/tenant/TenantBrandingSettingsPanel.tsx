import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, Field } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  fetchTenantBranding,
  removeTenantLogo,
  updateTenantBranding,
  uploadTenantLogo,
  type TenantBranding,
  type TenantBrandingInput,
} from "../../lib/api/tenant-settings";

interface TenantBrandingSettingsPanelProps {
  tenantId: string;
  canUpdate: boolean;
}

type BrandingForm = TenantBrandingInput;

function formValues(branding: TenantBranding): BrandingForm {
  return {
    receipt_title: branding.receipt_title,
    header_text: branding.header_text,
    footer_text: branding.footer_text,
    primary_color: branding.primary_color,
  };
}

export function TenantBrandingSettingsPanel({
  tenantId,
  canUpdate,
}: TenantBrandingSettingsPanelProps) {
  const queryClient = useQueryClient();
  const queryKey = ["tenants", tenantId, "settings", "branding"];
  const branding = useQuery({
    queryKey,
    queryFn: () => fetchTenantBranding(tenantId),
    retry: false,
  });
  const [values, setValues] = useState<BrandingForm>({
    receipt_title: "",
    header_text: "",
    footer_text: "",
    primary_color: "#1F2937",
  });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (branding.data) setValues(formValues(branding.data));
  }, [branding.data]);

  const save = useMutation({
    mutationFn: () => updateTenantBranding(tenantId, values),
    onSuccess: async (result) => {
      queryClient.setQueryData(queryKey, result);
      setValues(formValues(result));
      setError(null);
      setSaved(true);
    },
    onError: (cause) => {
      setSaved(false);
      setError(cause instanceof ApiError ? cause.message : "Could not save document branding.");
    },
  });
  const upload = useMutation({
    mutationFn: (file: File) => uploadTenantLogo(tenantId, file),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setError(null);
      setSaved(false);
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : "Could not upload the logo.");
    },
  });
  const remove = useMutation({
    mutationFn: () => removeTenantLogo(tenantId),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setError(null);
      setSaved(false);
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : "Could not remove the logo.");
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    save.mutate();
  }

  return (
    <Card title="Document branding">
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          Personalize every printed document — receipts, invoices, purchase orders, returns and
          transfers — with your logo, business title, accent color, and messages.
        </p>
        {branding.isError && (
          <Alert kind="error">Document branding settings could not be loaded.</Alert>
        )}
        {error && <Alert kind="error">{error}</Alert>}
        {saved && <Alert kind="success">Document branding saved.</Alert>}
        {branding.data?.logo_url && (
          <div className="flex items-center gap-4">
            <img
              src={branding.data.logo_url}
              alt={`${branding.data.receipt_title} logo`}
              className="max-h-20 max-w-40 rounded border border-gray-200 object-contain p-2"
            />
            {canUpdate && (
              <Button
                type="button"
                variant="secondary"
                loading={remove.isPending}
                onClick={() => remove.mutate()}
              >
                Remove logo
              </Button>
            )}
          </div>
        )}
        {canUpdate && (
          <label className="block space-y-1">
            <span className="block text-sm font-medium text-gray-700">Business logo</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={upload.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload.mutate(file);
                event.target.value = "";
              }}
              className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:font-medium"
            />
            <span className="block text-xs text-gray-500">PNG, JPEG, or WebP; maximum 2 MB.</span>
          </label>
        )}
        <form className="space-y-4" onSubmit={submit}>
          <fieldset disabled={!canUpdate || branding.isLoading} className="space-y-4">
            <Field
              label="Document business name"
              name="receipt_title"
              required
              maxLength={160}
              value={values.receipt_title}
              onChange={(event) =>
                setValues((current) => ({ ...current, receipt_title: event.target.value }))
              }
            />
            <Field
              label="Document header message"
              name="header_text"
              maxLength={160}
              value={values.header_text}
              onChange={(event) =>
                setValues((current) => ({ ...current, header_text: event.target.value }))
              }
            />
            <Field
              label="Document footer message"
              name="footer_text"
              maxLength={300}
              value={values.footer_text}
              onChange={(event) =>
                setValues((current) => ({ ...current, footer_text: event.target.value }))
              }
            />
            <label className="block space-y-1">
              <span className="block text-sm font-medium text-gray-700">Document accent color</span>
              <input
                type="color"
                name="primary_color"
                value={values.primary_color}
                onChange={(event) =>
                  setValues((current) => ({ ...current, primary_color: event.target.value }))
                }
                className="h-10 w-16 cursor-pointer rounded border border-gray-300 bg-white p-1"
              />
            </label>
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending} disabled={!canUpdate}>
                Save document branding
              </Button>
            </div>
          </fieldset>
        </form>
      </div>
    </Card>
  );
}
