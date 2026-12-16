import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, Field, PageHeader, PageLoader, Select } from "../../components/ui";
import { ApiError, api } from "../../lib/api/client";
import { industryTaxonomySchema } from "../../lib/api/schemas";
import {
  useCreateTenantActivity,
  useCurrentUser,
  useTenantActivities,
  useTenants,
  useUpdateTenant,
  useUpdateTenantActivity,
} from "../../lib/auth/hooks";
import type { Tenant } from "../../lib/api/schemas";
import { CollapsibleForm } from "../../components/ui";
import { TenantBrandingSettingsPanel } from "./TenantBrandingSettingsPanel";
import { TenantEtimsSettingsPanel } from "./TenantEtimsSettingsPanel";
import { TenantMpesaSettingsPanel } from "./TenantMpesaSettingsPanel";
import { TenantOperatingHoursPanel } from "./TenantOperatingHoursPanel";

export function TenantSettingsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const tenants = useTenants();
  const tenant = tenants.data?.find((item) => item.id === tenantId);
  const updateTenant = useUpdateTenant(tenantId);
  const activities = useTenantActivities(tenantId);
  const taxonomy = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    retry: false,
  });
  const categories = taxonomy.data?.categories ?? [];
  const categoryNames = new Map(categories.map((category) => [category.slug, category.name]));
  const categoryLabels = new Map(
    categories.map((category) => [
      category.slug,
      category.parent_slug
        ? `${categoryNames.get(category.parent_slug)} / ${category.name}`
        : category.name,
    ]),
  );
  const createActivity = useCreateTenantActivity(tenantId);
  const updateActivity = useUpdateTenantActivity(tenantId);
  const [values, setValues] = useState<Partial<Tenant>>({});
  const [moduleSelection, setModuleSelection] = useState<"pos" | "stocktaking" | "both" | null>(
    null,
  );
  const [newActivityName, setNewActivityName] = useState("");
  const [newActivityCategory, setNewActivityCategory] = useState("");
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityNotice, setActivityNotice] = useState<string | null>(null);
  const [setupActivity, setSetupActivity] = useState<{ id: string; name: string } | null>(null);
  const [moduleSaved, setModuleSaved] = useState(false);
  const [selectedMode, setSelectedMode] = useState<"external" | "brathamatu_pos">("external");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [modeSaved, setModeSaved] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  if (isLoading || tenants.isLoading) return <PageLoader />;
  if (!tenantId) return <Alert kind="error">Select a business before editing settings.</Alert>;
  if (!tenant) return <Alert kind="error">Business profile could not be loaded.</Alert>;

  const canUpdate = Boolean(user?.permissions.includes("tenant.update"));
  const current = { ...tenant, ...values };
  const operatingModeLocked = tenant.operating_mode !== "manual";
  const operatingModeLabel = {
    manual: "Manual / spreadsheets",
    external: "External POS or ERP",
    brathamatu_pos: "BrathaMatu POS",
  }[tenant.operating_mode];
  const currentModuleSelection = tenant.requested_modules.includes("pos")
    ? tenant.requested_modules.includes("stocktaking")
      ? "both"
      : "pos"
    : "stocktaking";
  const selectedModuleSelection = moduleSelection ?? currentModuleSelection;

  function set(key: keyof Tenant, value: string) {
    setValues((existing) => ({ ...existing, [key]: value }));
    setSaved(false);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    updateTenant.mutate(
      {
        name: current.name,
        legal_name: current.legal_name || null,
        business_type: current.business_type || null,
        registration_number: current.registration_number || null,
        tax_pin: current.tax_pin || null,
        industry: current.industry || null,
        email: current.email || null,
        phone: current.phone || null,
        address: current.address || null,
        timezone: current.timezone,
      },
      {
        onSuccess: () => setSaved(true),
        onError: (error) => {
          if (error instanceof ApiError) {
            const fieldErrors: Record<string, string> = {};
            for (const [field, messages] of Object.entries(error.details)) {
              fieldErrors[field] = messages[0];
            }
            setErrors({ ...fieldErrors, form: error.message });
          } else {
            setErrors({ form: "Could not save organisation settings." });
          }
        },
      },
    );
  }

  function upgradeOperatingMode(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    updateTenant.mutate(
      { operating_mode: selectedMode },
      {
        onSuccess: () => setModeSaved(true),
        onError: (error) => {
          if (error instanceof ApiError) {
            setErrors({ operating_mode: error.details.operating_mode?.[0] ?? error.message });
          } else {
            setErrors({ operating_mode: "Could not upgrade the operating mode." });
          }
        },
      },
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Organisation settings"
        description="Manage your organisation profile and operating mode."
      />

      {!canUpdate && (
        <Alert kind="info">
          You have read-only access to these settings. Only a Business Owner or Administrator can
          change them.
        </Alert>
      )}
      {saved && <Alert kind="success">Organisation settings saved.</Alert>}
      {errors.form && <Alert kind="error">{errors.form}</Alert>}

      {tenant.url && (
        <Card title="Workspace sign-in link">
          <p className="mb-3 text-sm text-gray-600">
            Share this link with your team — it opens the {current.name} sign-in page. Anyone who
            signs in must already be a member of this workspace.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800">
              {tenant.url}
            </code>
            <div className="flex shrink-0 gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(tenant.url as string)
                    .then(() => {
                      setLinkCopied(true);
                      window.setTimeout(() => setLinkCopied(false), 2000);
                    })
                    .catch(() => setLinkCopied(false));
                }}
              >
                {linkCopied ? "Copied" : "Copy link"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => window.open(tenant.url as string, "_blank", "noopener,noreferrer")}
              >
                Open
              </Button>
            </div>
          </div>
          {tenant.slug && (
            <p className="mt-2 text-xs text-gray-500">
              Workspace address: <span className="font-mono">/{tenant.slug}</span> — managed by
              BrathaMatu and cannot be edited here.
            </p>
          )}
        </Card>
      )}

      <Card title="Operating mode">
        <p className="mb-4 text-sm text-gray-600">
          Choose how your organisation manages sales and stock. You can upgrade from Manual /
          spreadsheets, but an upgrade cannot be reversed.
        </p>
        {operatingModeLocked ? (
          <div className="space-y-2">
            <p className="font-medium text-gray-900">{operatingModeLabel}</p>
            <p className="text-sm text-gray-500">
              Your operating mode is locked after upgrading. You can continue to manage other
              organisation settings below.
            </p>
          </div>
        ) : (
          <form
            onSubmit={upgradeOperatingMode}
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <Select
                label="Upgrade operating mode"
                name="upgrade_operating_mode"
                value={selectedMode}
                disabled={!canUpdate}
                error={errors.operating_mode}
                onChange={(event) => {
                  if (
                    event.target.value === "external" ||
                    event.target.value === "brathamatu_pos"
                  ) {
                    setSelectedMode(event.target.value);
                    setModeSaved(false);
                    setErrors((currentErrors) => ({ ...currentErrors, operating_mode: "" }));
                  }
                }}
              >
                <option value="external">External POS or ERP</option>
                <option value="brathamatu_pos">BrathaMatu POS</option>
              </Select>
            </div>
            <Button
              type="submit"
              loading={updateTenant.isPending}
              disabled={!canUpdate || selectedMode === tenant.operating_mode}
            >
              Upgrade mode
            </Button>
          </form>
        )}
        {modeSaved && <p className="mt-3 text-sm text-green-700">Operating mode upgraded.</p>}
      </Card>

      <Card title="Workspace modules">
        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            setErrors({});
            updateTenant.mutate(
              { module_selection: selectedModuleSelection },
              {
                onSuccess: () => setModuleSaved(true),
                onError: (error) => {
                  if (error instanceof ApiError) {
                    setErrors({
                      module_selection: error.details.module_selection?.[0] ?? error.message,
                    });
                  } else {
                    setErrors({ module_selection: "Could not save your module request." });
                  }
                },
              },
            );
          }}
        >
          <div className="flex-1">
            <Select
              label="Requested modules"
              name="module_selection"
              value={selectedModuleSelection}
              error={errors.module_selection}
              disabled={!canUpdate}
              hint="Controls which modules appear in this workspace. Adding POS automatically upgrades the operating mode to BrathaMatu POS, which can only be upgraded, never downgraded."
              onChange={(event) => {
                if (
                  event.target.value === "pos" ||
                  event.target.value === "stocktaking" ||
                  event.target.value === "both"
                ) {
                  setModuleSelection(event.target.value);
                  setModuleSaved(false);
                }
              }}
            >
              <option value="pos">POS</option>
              <option value="stocktaking">Stocktaking</option>
              <option value="both">POS and stocktaking</option>
            </Select>
          </div>
          <Button
            type="submit"
            loading={updateTenant.isPending}
            disabled={!canUpdate || selectedModuleSelection === currentModuleSelection}
          >
            Save module request
          </Button>
        </form>
        {moduleSaved && <p className="mt-3 text-sm text-green-700">Module request saved.</p>}
      </Card>

      <Card title="Business activities">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Activities describe the different lines of business within this organisation. They do
            not create separate accounts or grant module access.
          </p>
          {activityError && <Alert kind="error">{activityError}</Alert>}
          {activityNotice && <Alert kind="success">{activityNotice}</Alert>}
          {setupActivity && (
            <Alert kind="info">
              <span className="flex flex-wrap items-center gap-2">
                Set up what {setupActivity.name} sells:
                <Link
                  to="/business/catalogue"
                  search={{ activity: setupActivity.id }}
                  className="font-medium text-brand-700 underline underline-offset-2"
                >
                  Add POS items for {setupActivity.name}
                </Link>
                <button
                  type="button"
                  className="text-xs text-gray-500 underline"
                  onClick={() => setSetupActivity(null)}
                >
                  Dismiss
                </button>
              </span>
            </Alert>
          )}
          {activities.isError && (
            <Alert kind="error">Business activities could not be loaded.</Alert>
          )}
          {taxonomy.isError && (
            <Alert kind="error">
              The industry taxonomy could not be loaded; you can still create an uncategorised
              activity.
            </Alert>
          )}
          <ul className="space-y-3">
            {(activities.data ?? []).map((activity) => (
              <li
                key={activity.id}
                className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-medium text-gray-900">
                    {activity.name}{" "}
                    {activity.is_primary ? (
                      <span className="text-xs text-green-700">Primary</span>
                    ) : null}
                  </p>
                  <p className="text-sm text-gray-500">
                    {activity.category?.name ?? "Uncategorised"} · {activity.status}
                  </p>
                </div>
                {canUpdate && (
                  <div className="flex gap-2">
                    {!activity.is_primary && activity.status === "active" && (
                      <Button
                        variant="secondary"
                        loading={
                          updateActivity.isPending &&
                          updateActivity.variables?.activityId === activity.id
                        }
                        onClick={() => {
                          setActivityError(null);
                          setActivityNotice(null);
                          updateActivity.mutate(
                            { activityId: activity.id, input: { is_primary: true } },
                            {
                              onSuccess: () =>
                                setActivityNotice(`${activity.name} is now the primary activity.`),
                              onError: (error) =>
                                setActivityError(
                                  error instanceof ApiError
                                    ? error.message
                                    : "Could not update the activity.",
                                ),
                            },
                          );
                        }}
                      >
                        Make primary
                      </Button>
                    )}
                    {activity.status === "active" && !activity.is_primary ? (
                      <Button
                        variant="secondary"
                        loading={
                          updateActivity.isPending &&
                          updateActivity.variables?.activityId === activity.id
                        }
                        onClick={() => {
                          setActivityError(null);
                          updateActivity.mutate(
                            { activityId: activity.id, input: { status: "inactive" } },
                            {
                              onSuccess: () =>
                                setActivityNotice(`${activity.name} was deactivated.`),
                              onError: (error) =>
                                setActivityError(
                                  error instanceof ApiError
                                    ? error.message
                                    : "Could not update the activity.",
                                ),
                            },
                          );
                        }}
                      >
                        Deactivate
                      </Button>
                    ) : activity.status === "inactive" ? (
                      <Button
                        variant="secondary"
                        loading={
                          updateActivity.isPending &&
                          updateActivity.variables?.activityId === activity.id
                        }
                        onClick={() => {
                          setActivityError(null);
                          updateActivity.mutate(
                            { activityId: activity.id, input: { status: "active" } },
                            {
                              onSuccess: () => setActivityNotice(`${activity.name} was activated.`),
                              onError: (error) =>
                                setActivityError(
                                  error instanceof ApiError
                                    ? error.message
                                    : "Could not update the activity.",
                                ),
                            },
                          );
                        }}
                      >
                        Activate
                      </Button>
                    ) : null}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {canUpdate && (
            <form
              className="grid gap-3 rounded-lg border border-dashed border-gray-300 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                setActivityError(null);
                setActivityNotice(null);
                createActivity.mutate(
                  { name: newActivityName.trim(), category_slug: newActivityCategory || null },
                  {
                    onSuccess: (activity) => {
                      setNewActivityName("");
                      setNewActivityCategory("");
                      setActivityNotice(
                        `${activity.name} added. Your previous activity stays active. Assign branches and departments in Branches & locations.`,
                      );
                      setSetupActivity({ id: activity.id, name: activity.name });
                    },
                    onError: (error) =>
                      setActivityError(
                        error instanceof ApiError ? error.message : "Could not add the activity.",
                      ),
                  },
                );
              }}
            >
              <Field
                label="Activity name"
                name="new_activity_name"
                required
                value={newActivityName}
                onChange={(event) => setNewActivityName(event.target.value)}
              />
              <Select
                label="Industry category"
                name="new_activity_category"
                value={newActivityCategory}
                onChange={(event) => setNewActivityCategory(event.target.value)}
              >
                <option value="">Uncategorised</option>
                {categories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {categoryLabels.get(category.slug)}
                  </option>
                ))}
              </Select>
              <Button
                type="submit"
                loading={createActivity.isPending}
                disabled={!newActivityName.trim()}
              >
                Add activity
              </Button>
            </form>
          )}
        </div>
      </Card>

      <CollapsibleForm label="Update business profile">
        <form
          onSubmit={onSubmit}
          className="space-y-5 rounded-xl border border-gray-200 bg-white p-6 shadow-sm"
        >
          <fieldset disabled={!canUpdate} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Trading name"
                name="name"
                value={current.name ?? ""}
                error={errors.name}
                onChange={(event) => set("name", event.target.value)}
              />
              <Field
                label="Legal name"
                name="legal_name"
                value={current.legal_name ?? ""}
                error={errors.legal_name}
                onChange={(event) => set("legal_name", event.target.value)}
              />
              <Field
                label="Industry"
                name="industry"
                value={current.industry ?? ""}
                error={errors.industry}
                onChange={(event) => set("industry", event.target.value)}
              />
              <Field
                label="Business type"
                name="business_type"
                value={current.business_type ?? ""}
                error={errors.business_type}
                onChange={(event) => set("business_type", event.target.value)}
              />
              <Field
                label="Registration number"
                name="registration_number"
                value={current.registration_number ?? ""}
                error={errors.registration_number}
                onChange={(event) => set("registration_number", event.target.value)}
              />
              <Field
                label="Tax PIN"
                name="tax_pin"
                value={current.tax_pin ?? ""}
                error={errors.tax_pin}
                onChange={(event) => set("tax_pin", event.target.value)}
              />
              <Field
                label="Contact email"
                name="email"
                type="email"
                value={current.email ?? ""}
                error={errors.email}
                onChange={(event) => set("email", event.target.value)}
              />
              <Field
                label="Phone"
                name="phone"
                value={current.phone ?? ""}
                error={errors.phone}
                onChange={(event) => set("phone", event.target.value)}
              />
              <Field
                label="Address"
                name="address"
                value={current.address ?? ""}
                error={errors.address}
                onChange={(event) => set("address", event.target.value)}
              />
              <Field
                label="Timezone"
                name="timezone"
                value={current.timezone ?? ""}
                error={errors.timezone}
                onChange={(event) => set("timezone", event.target.value)}
              />
              {operatingModeLocked ? (
                <div className="space-y-1">
                  <p className="block text-sm font-medium text-gray-700">Operating mode</p>
                  <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800">
                    {current.operating_mode === "brathamatu_pos"
                      ? "BrathaMatu POS"
                      : "External POS or ERP"}
                  </p>
                  <p className="text-xs text-gray-500">
                    Operating mode is locked after upgrading from Manual / spreadsheets.
                  </p>
                </div>
              ) : (
                <Select
                  label="Operating mode"
                  name="operating_mode"
                  value={current.operating_mode ?? "manual"}
                  onChange={(event) => set("operating_mode", event.target.value)}
                >
                  <option value="manual">Manual / spreadsheets</option>
                  <option value="external">External POS or ERP</option>
                  <option value="brathamatu_pos">BrathaMatu POS</option>
                </Select>
              )}
            </div>

            <div className="flex justify-end">
              <Button type="submit" loading={updateTenant.isPending} disabled={!canUpdate}>
                Save changes
              </Button>
            </div>
          </fieldset>
        </form>
      </CollapsibleForm>

      <TenantBrandingSettingsPanel tenantId={tenantId} canUpdate={canUpdate} />
      <TenantMpesaSettingsPanel tenantId={tenantId} canUpdate={canUpdate} />
      <TenantEtimsSettingsPanel tenantId={tenantId} canUpdate={canUpdate} />
      {tenant.requested_modules.includes("pos") && (
        <TenantOperatingHoursPanel tenantId={tenantId} canUpdate={canUpdate} />
      )}

      <Card title="Approval status">
        <p className="text-sm text-gray-600">
          Current status:{" "}
          <span className="font-medium capitalize text-gray-900">{tenant.status}</span>. BrathaMatu
          reviews new organisations before marketplace services are fully enabled.
        </p>
      </Card>
    </div>
  );
}
