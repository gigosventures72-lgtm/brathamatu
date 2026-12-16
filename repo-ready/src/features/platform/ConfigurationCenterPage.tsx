import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  PageHeader,
  PageLoader,
  Select,
  Table,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser, usePlatformTenants } from "../../lib/auth/hooks";
import {
  useAssignPack,
  useCapabilities,
  useConfigurationPacks,
  useConfigurationRules,
  useConfigurationVersions,
  useCreateCapability,
  useCreateConfigurationPack,
  useCreateFeatureFlag,
  useCreatePackVersion,
  useEffectiveConfiguration,
  useFeatureFlags,
  useGrantEntitlement,
  usePendingConfigurationChanges,
  usePublishPackVersion,
  useProposeConfiguration,
  useReviewConfigurationChange,
  useRollbackConfigurationVersion,
  useSetFeatureFlagState,
  useTenantActivities,
  useTenantEntitlements,
} from "../../lib/configuration/hooks";

type CenterTab =
  "overview" | "entitlements" | "configuration" | "approvals" | "history" | "flags" | "packs";

const TABS: Array<{ id: CenterTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "entitlements", label: "Entitlements" },
  { id: "configuration", label: "Configuration" },
  { id: "approvals", label: "Approvals" },
  { id: "history", label: "Version history" },
  { id: "flags", label: "Feature flags" },
  { id: "packs", label: "Configuration packs" },
];

function errorText(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "The request could not be completed.";
}

function parseRuleValue(value: string, valueType: string): unknown {
  if (valueType === "string") return value;
  if (valueType === "boolean") return value === "true";
  if (valueType === "integer" || valueType === "number") {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || (valueType === "integer" && !Number.isInteger(parsed))) {
      throw new Error(`Enter a valid ${valueType} value.`);
    }
    return parsed;
  }
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("Enter valid JSON for this configuration value.");
  }
}

export function ConfigurationCenterPage() {
  const [tab, setTab] = useState<CenterTab>("overview");
  const [tenantId, setTenantId] = useState("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [capabilityForm, setCapabilityForm] = useState({ slug: "", name: "", description: "" });
  const [packForm, setPackForm] = useState({ slug: "", name: "", description: "" });
  const [packVersionForm, setPackVersionForm] = useState({
    configuration: '{\n  "pos.catalogue.sort_mode": "name_asc"\n}',
    capabilities: "catalogue.core, inventory.core",
    changelog: "",
  });
  const [selectedPackId, setSelectedPackId] = useState("");
  const [selectedPackVersionId, setSelectedPackVersionId] = useState("");
  const [selectedActivityId, setSelectedActivityId] = useState("");
  const [flagForm, setFlagForm] = useState({
    key: "",
    name: "",
    description: "",
    risk_level: "low",
  });
  const [configurationForm, setConfigurationForm] = useState({
    scopeType: "tenant",
    scopeId: "",
    ruleKey: "",
    value: "",
  });
  const [reviewReason, setReviewReason] = useState("");

  const user = useCurrentUser();
  const tenants = usePlatformTenants({ page: 1 });
  const capabilities = useCapabilities();
  const packs = useConfigurationPacks();
  const rules = useConfigurationRules();
  const pending = usePendingConfigurationChanges();
  const versions = useConfigurationVersions(tenantId || null);
  const flags = useFeatureFlags();
  const activities = useTenantActivities(tenantId || null);
  const entitlements = useTenantEntitlements(tenantId || null);
  const effective = useEffectiveConfiguration(tenantId || null);
  const createCapability = useCreateCapability();
  const createPack = useCreateConfigurationPack();
  const createFlag = useCreateFeatureFlag();
  const createPackVersion = useCreatePackVersion(selectedPackId);
  const publishPackVersion = usePublishPackVersion();
  const proposeConfiguration = useProposeConfiguration();
  const assignPack = useAssignPack(tenantId);
  const grantEntitlement = useGrantEntitlement(tenantId);
  const setFlagState = useSetFeatureFlagState();
  const reviewChange = useReviewConfigurationChange();
  const rollbackVersion = useRollbackConfigurationVersion();

  const permissions = new Set(user.data?.permissions ?? []);
  const canManageCapabilities = permissions.has("capability.manage");
  const canManageEntitlements = permissions.has("entitlement.manage");
  const canManageConfiguration = permissions.has("configuration.manage");
  const canApprove = permissions.has("configuration.approve");
  const canManageFlags = permissions.has("feature_flag.manage");
  const selectedTenant = tenants.data?.tenants.find((tenant) => tenant.id === tenantId);
  const selectedPack = packs.data?.find((pack) => pack.id === selectedPackId);
  const selectedPackVersion = selectedPack?.versions.find(
    (version) => version.id === selectedPackVersionId,
  );
  const selectedRule = rules.data?.find((rule) => rule.key === configurationForm.ruleKey);
  const allowedScopes = selectedRule?.allowed_scopes ?? [];
  const assignedEntitlements = new Map(
    (entitlements.data?.entitlements ?? []).map((entitlement) => [
      entitlement.capability.slug,
      entitlement,
    ]),
  );

  useEffect(() => {
    if (!tenantId && tenants.data?.tenants.length) {
      const currentTenantId = user.data?.current_tenant?.id;
      setTenantId(
        tenants.data.tenants.find((tenant) => tenant.id === currentTenantId)?.id ??
          tenants.data.tenants[0].id,
      );
    }
  }, [tenantId, tenants.data, user.data?.current_tenant?.id]);

  useEffect(() => {
    setSelectedActivityId("");
  }, [tenantId]);

  useEffect(() => {
    if (!selectedPackId && packs.data?.length) setSelectedPackId(packs.data[0].id);
  }, [selectedPackId, packs.data]);

  useEffect(() => {
    if (!selectedPackVersionId && selectedPack) {
      setSelectedPackVersionId(
        selectedPack.versions.find((version) => version.status === "published")?.id ?? "",
      );
    }
  }, [selectedPack, selectedPackVersionId]);

  useEffect(() => {
    if (!selectedActivityId && activities.data?.length)
      setSelectedActivityId(activities.data[0].id);
  }, [activities.data, selectedActivityId]);

  useEffect(() => {
    if (configurationForm.ruleKey && !allowedScopes.includes(configurationForm.scopeType)) {
      setConfigurationForm((current) => ({
        ...current,
        scopeType: allowedScopes[0] ?? "tenant",
        scopeId: "",
      }));
    }
  }, [allowedScopes, configurationForm.ruleKey, configurationForm.scopeType]);

  if (
    capabilities.isLoading ||
    packs.isLoading ||
    rules.isLoading ||
    flags.isLoading ||
    user.isLoading
  ) {
    return <PageLoader label="Loading the platform configuration center…" />;
  }

  function submitCapability(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    createCapability.mutate(
      { ...capabilityForm, risk_level: "low" },
      {
        onSuccess: () => {
          setCapabilityForm({ slug: "", name: "", description: "" });
          setNotice("Capability registered. No tenant entitlement was granted.");
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function submitEntitlement(event: FormEvent) {
    event.preventDefault();
    const capabilitySlug = (event.currentTarget as HTMLFormElement).dataset.capability;
    const selected = capabilities.data?.find((item) => item.slug === capabilitySlug);
    if (!tenantId || !selected) {
      setError("Select a tenant and capability before changing an entitlement.");
      return;
    }
    const current = assignedEntitlements.get(selected.slug);
    const status = current?.status === "active" ? "suspended" : "active";
    grantEntitlement.mutate(
      { capabilityId: selected.id, status, reason },
      {
        onSuccess: () => {
          setReason("");
          setNotice(
            `${selected.name} entitlement ${status === "active" ? "granted" : "suspended"}. Permissions remain unchanged.`,
          );
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function submitConfiguration(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!selectedRule) {
      setError("Select a registered configuration key.");
      return;
    }
    const scopeId =
      configurationForm.scopeType === "platform"
        ? "platform"
        : configurationForm.scopeType === "tenant"
          ? tenantId
          : configurationForm.scopeId.trim();
    if (configurationForm.scopeType !== "platform" && !scopeId) {
      setError("Enter the selected scope identifier.");
      return;
    }

    let value: unknown;
    try {
      value = parseRuleValue(configurationForm.value, selectedRule.value_type);
    } catch (caught) {
      setError(errorText(caught));
      return;
    }
    const input = {
      ...(configurationForm.scopeType === "platform" || configurationForm.scopeType === "industry"
        ? {}
        : { tenant_id: tenantId }),
      scope_type: configurationForm.scopeType,
      scope_id: scopeId,
      values: { [selectedRule.key]: value },
      reason,
    };
    proposeConfiguration.mutate(input, {
      onSuccess: (change) => {
        setReason("");
        setNotice(
          change.status === "pending"
            ? "Sensitive change submitted for independent approval. It is not active yet."
            : "Configuration change applied and versioned.",
        );
      },
      onError: (caught) => setError(errorText(caught)),
    });
  }

  function submitPack(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    createPack.mutate(packForm, {
      onSuccess: (pack) => {
        setPackForm({ slug: "", name: "", description: "" });
        setSelectedPackId(pack.id);
        setNotice("Configuration pack created. Add a draft version before assigning it.");
      },
      onError: (caught) => setError(errorText(caught)),
    });
  }

  function submitPackVersion(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    let configuration: Record<string, unknown>;
    try {
      const parsed = JSON.parse(packVersionForm.configuration) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Pack configuration must be a JSON object.");
      }
      configuration = parsed as Record<string, unknown>;
    } catch (caught) {
      setError(errorText(caught));
      return;
    }
    const capabilitySlugs = packVersionForm.capabilities
      .split(",")
      .map((slug) => slug.trim())
      .filter(Boolean);
    if (!selectedPackId || capabilitySlugs.length === 0) {
      setError("Select a pack and include at least one capability.");
      return;
    }
    createPackVersion.mutate(
      {
        configuration,
        changelog: packVersionForm.changelog,
        capabilities: capabilitySlugs.map((slug) => ({ slug, is_required: true })),
      },
      {
        onSuccess: () =>
          setNotice(
            "Draft pack version created. Publish it only after validating its dependencies and settings.",
          ),
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function submitFlag(event: FormEvent) {
    event.preventDefault();
    setError("");
    setNotice("");
    createFlag.mutate(flagForm, {
      onSuccess: () => {
        setFlagForm({ key: "", name: "", description: "", risk_level: "low" });
        setNotice(
          "Feature flag created disabled. Enabling high-risk flags requires independent approval.",
        );
      },
      onError: (caught) => setError(errorText(caught)),
    });
  }

  function submitPackAssignment(event: FormEvent) {
    event.preventDefault();
    if (!tenantId || !selectedActivityId || !selectedPackVersionId || !reason.trim()) {
      setError("Select a tenant, activity and published pack version, then provide a reason.");
      return;
    }
    setError("");
    setNotice("");
    assignPack.mutate(
      { activityId: selectedActivityId, versionId: selectedPackVersionId, priority: 100, reason },
      {
        onSuccess: (change) => {
          setReason("");
          setNotice(
            change.status === "pending"
              ? "Pack assignment requires independent approval because it contains sensitive settings."
              : "Published configuration pack assigned to the activity.",
          );
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  function handleFeatureFlagState(flagId: string, enabled: boolean, rollout: number) {
    if (!reason.trim()) {
      setError("Provide a reason before changing a feature flag.");
      return;
    }
    setError("");
    setNotice("");
    setFlagState.mutate(
      { flagId, enabled, rollout_percent: rollout, reason },
      {
        onSuccess: (change) => {
          setReason("");
          setNotice(
            change.status === "pending"
              ? "High-risk feature flag change submitted for independent approval."
              : "Feature flag state updated and audited.",
          );
        },
        onError: (caught) => setError(errorText(caught)),
      },
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader
        eyebrow="Platform control plane"
        title="Capabilities & configuration"
        description="Manage commercial entitlements separately from permissions, resolve scoped settings, publish versioned packs, and review sensitive changes."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      {tenants.isError && (
        <Alert kind="error">
          Tenant list unavailable; verify your platform tenant-view permission.
        </Alert>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[16rem]">
          <Select
            label="Tenant context"
            value={tenantId}
            onChange={(event) => setTenantId(event.target.value)}
            disabled={!tenants.data?.tenants.length}
          >
            {!tenants.data?.tenants.length && <option value="">No tenants available</option>}
            {tenants.data?.tenants.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-[16rem] flex-1">
          <Field
            label="Change reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Why is this change needed?"
          />
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Configuration center sections"
        className="flex flex-wrap gap-2 border-b border-ws-line pb-3"
      >
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-full px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ws-gold ${
              tab === item.id
                ? "bg-ws-gold text-ws-gold-ink"
                : "bg-ws-raised text-ws-muted hover:text-ws-text"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <Card title="Capabilities">
            <p className="text-3xl font-semibold text-ws-text">{capabilities.data?.length ?? 0}</p>
            <p className="mt-1 text-sm text-ws-muted">
              Registry entries; grants are assigned separately.
            </p>
          </Card>
          <Card title="Configuration packs">
            <p className="text-3xl font-semibold text-ws-text">{packs.data?.length ?? 0}</p>
            <p className="mt-1 text-sm text-ws-muted">
              Versioned defaults with capability dependencies.
            </p>
          </Card>
          <Card title="Pending approvals">
            <p className="text-3xl font-semibold text-ws-text">{pending.data?.length ?? "—"}</p>
            <p className="mt-1 text-sm text-ws-muted">
              Sensitive changes remain inactive until approved.
            </p>
          </Card>
          <Card title="Configuration rules">
            <p className="text-3xl font-semibold text-ws-text">{rules.data?.length ?? 0}</p>
            <p className="mt-1 text-sm text-ws-muted">
              Risk, type, scope and validation constraints.
            </p>
          </Card>
          <Card title="Tenant entitlement boundary">
            <p className="text-sm leading-6 text-ws-muted">
              A capability grant does not add a user permission. A user must pass both checks when
              an application route enforces an entitlement.
            </p>
          </Card>
          <Card title="Scoped configuration precedence">
            <p className="text-sm leading-6 text-ws-muted">
              Platform → industry → assigned packs → tenant → activity → branch → department →
              terminal.
            </p>
          </Card>
        </div>
      )}

      {tab === "entitlements" && (
        <div className="space-y-4">
          {!tenantId && (
            <Alert kind="info">
              Select a tenant to view or assign its capability entitlements.
            </Alert>
          )}
          {entitlements.isError && (
            <Alert kind="error">Tenant entitlements could not be loaded.</Alert>
          )}
          <Table headers={["Capability", "Entitlement", "Risk", "Status", "Action"]}>
            {(capabilities.data ?? []).map((capability) => {
              const grant = assignedEntitlements.get(capability.slug);
              const active = grant?.status === "active";
              return (
                <tr key={capability.id} className="border-t border-ws-line">
                  <td className="px-4 py-3">
                    <span className="font-medium text-ws-text">{capability.name}</span>
                    <p className="text-xs text-ws-faint">{capability.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-sm text-ws-muted">{capability.entitlement_key}</td>
                  <td className="px-4 py-3">
                    <Badge tone={capability.risk_level === "low" ? "green" : "amber"}>
                      {capability.risk_level}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={active ? "green" : "gray"}>{grant?.status ?? "not granted"}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    {canManageEntitlements && (
                      <form data-capability={capability.slug} onSubmit={submitEntitlement}>
                        <Button
                          type="submit"
                          variant={active ? "secondary" : "primary"}
                          disabled={!tenantId || !reason.trim() || grantEntitlement.isPending}
                        >
                          {active ? "Suspend" : "Grant"}
                        </Button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
          <p className="text-xs text-ws-faint">
            Granting or suspending an entitlement never changes a user’s RBAC role or permissions.
          </p>
        </div>
      )}

      {tab === "configuration" && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card title="Propose a scoped setting">
            <form onSubmit={submitConfiguration} className="space-y-4">
              <Select
                label="Configuration key"
                value={configurationForm.ruleKey}
                onChange={(event) =>
                  setConfigurationForm((current) => ({
                    ...current,
                    ruleKey: event.target.value,
                    scopeType: "",
                    scopeId: "",
                  }))
                }
              >
                <option value="">Choose a registered key</option>
                {(rules.data ?? [])
                  .filter((rule) => rule.is_active)
                  .map((rule) => (
                    <option key={rule.id} value={rule.key}>
                      {rule.name} · {rule.key}
                    </option>
                  ))}
              </Select>
              {selectedRule && (
                <Select
                  label="Scope"
                  value={configurationForm.scopeType}
                  onChange={(event) =>
                    setConfigurationForm((current) => ({
                      ...current,
                      scopeType: event.target.value,
                      scopeId: "",
                    }))
                  }
                >
                  {allowedScopes.map((scope) => (
                    <option key={scope} value={scope}>
                      {scope}
                    </option>
                  ))}
                </Select>
              )}
              {configurationForm.scopeType !== "" &&
                configurationForm.scopeType !== "tenant" &&
                configurationForm.scopeType !== "platform" && (
                  <Field
                    label={`${configurationForm.scopeType} identifier`}
                    value={configurationForm.scopeId}
                    onChange={(event) =>
                      setConfigurationForm((current) => ({
                        ...current,
                        scopeId: event.target.value,
                      }))
                    }
                    hint={
                      configurationForm.scopeType === "industry"
                        ? "Use the stable industry category key."
                        : "Use the scope public ID from the tenant record."
                    }
                  />
                )}
              <Field
                label="Value"
                value={configurationForm.value}
                onChange={(event) =>
                  setConfigurationForm((current) => ({ ...current, value: event.target.value }))
                }
                hint={
                  selectedRule
                    ? `${selectedRule.value_type} · ${selectedRule.risk_level} risk${selectedRule.auto_apply ? " · safe changes may apply immediately" : " · independent approval required"}`
                    : undefined
                }
              />
              <Button
                type="submit"
                loading={proposeConfiguration.isPending}
                disabled={!canManageConfiguration || !selectedRule || !reason.trim()}
              >
                Submit configuration change
              </Button>
              {!canManageConfiguration && (
                <p className="text-xs text-ws-faint">
                  Your platform role can review but not submit configuration changes.
                </p>
              )}
            </form>
          </Card>
          <Card title={`Effective settings${selectedTenant ? ` · ${selectedTenant.name}` : ""}`}>
            {effective.isError && (
              <Alert kind="error">Effective configuration could not be loaded.</Alert>
            )}
            {effective.data && (
              <>
                <p className="mb-3 text-xs text-ws-muted">
                  Values are resolved from lowest to highest precedence.
                </p>
                <pre className="max-h-[28rem] overflow-auto rounded-xl border border-ws-line bg-ws-sunken p-4 text-xs text-ws-text">
                  {JSON.stringify(
                    { values: effective.data.effective, sources: effective.data.sources },
                    null,
                    2,
                  )}
                </pre>
              </>
            )}
          </Card>
        </div>
      )}

      {tab === "approvals" && (
        <div className="space-y-4">
          {pending.isError && <Alert kind="error">Pending changes could not be loaded.</Alert>}
          {pending.data?.length === 0 && (
            <Alert kind="info">There are no pending control-plane changes.</Alert>
          )}
          {(pending.data ?? []).map((change) => (
            <Card
              key={change.id}
              title={`${change.entity_type.replaceAll("_", " ")} · ${change.scope_type}`}
            >
              <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
                <div>
                  <div className="mb-2 flex flex-wrap gap-2">
                    <Badge tone={change.risk_level === "critical" ? "red" : "amber"}>
                      {change.risk_level} risk
                    </Badge>
                    <Badge tone="amber">{change.status}</Badge>
                  </div>
                  <p className="text-sm font-medium text-ws-text">{change.reason}</p>
                  <p className="mt-1 text-xs text-ws-faint">Scope ID: {change.scope_id}</p>
                  <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-ws-sunken p-3 text-xs text-ws-muted">
                    {JSON.stringify({ before: change.before, proposed: change.after }, null, 2)}
                  </pre>
                </div>
                {canApprove && (
                  <div className="flex flex-col gap-2">
                    <Button
                      onClick={() =>
                        reviewChange.mutate(
                          { changeId: change.id, decision: "approve" },
                          {
                            onSuccess: () =>
                              setNotice("Change approved and applied as a new version."),
                            onError: (caught) => setError(errorText(caught)),
                          },
                        )
                      }
                      disabled={reviewChange.isPending}
                    >
                      Approve
                    </Button>
                    <Field
                      label="Rejection reason"
                      value={reviewReason}
                      onChange={(event) => setReviewReason(event.target.value)}
                    />
                    <Button
                      variant="danger"
                      onClick={() =>
                        reviewChange.mutate(
                          { changeId: change.id, decision: "reject", reason: reviewReason },
                          {
                            onSuccess: () => {
                              setReviewReason("");
                              setNotice(
                                "Change rejected; the active configuration was not modified.",
                              );
                            },
                            onError: (caught) => setError(errorText(caught)),
                          },
                        )
                      }
                      disabled={reviewChange.isPending || reviewReason.trim().length < 3}
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-4">
          {versions.isError && (
            <Alert kind="error">Configuration version history could not be loaded.</Alert>
          )}
          {versions.data?.length === 0 && (
            <Alert kind="info">No configuration versions have been recorded for this tenant.</Alert>
          )}
          {(versions.data ?? []).map((version) => (
            <Card key={version.id} title={`${version.scope_type} · v${version.version}`}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-ws-text">
                    {version.reason ?? "No change reason recorded."}
                  </p>
                  <p className="mt-1 text-xs text-ws-faint">
                    {version.scope_id} ·{" "}
                    {version.created_at
                      ? new Date(version.created_at).toLocaleString()
                      : "timestamp unavailable"}
                    {version.rollback_of_version_id ? " · rollback version" : ""}
                  </p>
                  <pre className="mt-3 max-h-48 overflow-auto rounded-lg bg-ws-sunken p-3 text-xs text-ws-muted">
                    {JSON.stringify(version.snapshot, null, 2)}
                  </pre>
                </div>
                {canManageConfiguration && (
                  <Button
                    variant="secondary"
                    disabled={rollbackVersion.isPending || !reason.trim()}
                    onClick={() =>
                      rollbackVersion.mutate(
                        { versionId: version.id, reason },
                        {
                          onSuccess: (change) => {
                            setReason("");
                            setNotice(
                              change.status === "pending"
                                ? "Rollback submitted for independent approval. Current settings remain active."
                                : "Rollback applied as a new configuration version.",
                            );
                          },
                          onError: (caught) => setError(errorText(caught)),
                        },
                      )
                    }
                  >
                    Propose rollback
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "flags" && (
        <div className="space-y-5">
          {canManageFlags && (
            <Card title="Register a feature flag">
              <form onSubmit={submitFlag} className="grid gap-4 md:grid-cols-2">
                <Field
                  label="Flag key"
                  value={flagForm.key}
                  onChange={(event) =>
                    setFlagForm((current) => ({ ...current, key: event.target.value }))
                  }
                />
                <Field
                  label="Name"
                  value={flagForm.name}
                  onChange={(event) =>
                    setFlagForm((current) => ({ ...current, name: event.target.value }))
                  }
                />
                <Field
                  label="Description"
                  value={flagForm.description}
                  onChange={(event) =>
                    setFlagForm((current) => ({ ...current, description: event.target.value }))
                  }
                />
                <Select
                  label="Risk level"
                  value={flagForm.risk_level}
                  onChange={(event) =>
                    setFlagForm((current) => ({ ...current, risk_level: event.target.value }))
                  }
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </Select>
                <Button type="submit" loading={createFlag.isPending}>
                  Create disabled flag
                </Button>
              </form>
            </Card>
          )}
          <Table
            headers={["Flag", "Risk", "Global state", "Rollout", "Tenant overrides", "Action"]}
          >
            {(flags.data ?? []).map((flag) => (
              <tr key={flag.id} className="border-t border-ws-line">
                <td className="px-4 py-3">
                  <span className="font-medium text-ws-text">{flag.name}</span>
                  <p className="text-xs text-ws-faint">{flag.key}</p>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={flag.risk_level === "low" ? "green" : "amber"}>
                    {flag.risk_level}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <Badge tone={flag.enabled ? "green" : "gray"}>
                    {flag.enabled ? "enabled" : "disabled"}
                  </Badge>
                </td>
                <td className="px-4 py-3 text-sm text-ws-muted">{flag.rollout_percent}%</td>
                <td className="px-4 py-3 text-sm text-ws-muted">
                  {flag.tenant_override_count ?? 0}
                </td>
                <td className="px-4 py-3">
                  {canManageFlags && (
                    <Button
                      variant={flag.enabled ? "secondary" : "primary"}
                      disabled={!reason.trim() || setFlagState.isPending}
                      onClick={() =>
                        handleFeatureFlagState(flag.id, !flag.enabled, flag.enabled ? 0 : 100)
                      }
                    >
                      {flag.enabled ? "Disable" : "Enable"}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </div>
      )}

      {tab === "packs" && (
        <div className="space-y-5">
          {canManageConfiguration && (
            <Card title="Assign a published pack to an activity">
              <form onSubmit={submitPackAssignment} className="grid gap-4 md:grid-cols-3">
                <Select
                  label="Configuration pack"
                  value={selectedPackId}
                  onChange={(event) => {
                    setSelectedPackId(event.target.value);
                    setSelectedPackVersionId("");
                  }}
                >
                  {(packs.data ?? []).map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name}
                    </option>
                  ))}
                </Select>
                <Select
                  label="Published version"
                  value={selectedPackVersionId}
                  onChange={(event) => setSelectedPackVersionId(event.target.value)}
                >
                  {(selectedPack?.versions ?? [])
                    .filter((version) => version.status === "published")
                    .map((version) => (
                      <option key={version.id} value={version.id}>
                        Version {version.version}
                      </option>
                    ))}
                </Select>
                <Select
                  label="Tenant activity"
                  value={selectedActivityId}
                  onChange={(event) => setSelectedActivityId(event.target.value)}
                >
                  {(activities.data ?? []).map((activity) => (
                    <option key={activity.id} value={activity.id}>
                      {activity.name}
                      {activity.category_slug ? ` · ${activity.category_slug}` : ""}
                    </option>
                  ))}
                </Select>
                <Button
                  type="submit"
                  loading={assignPack.isPending}
                  disabled={!tenantId || !selectedActivityId || !selectedPackVersion}
                >
                  Assign pack
                </Button>
                <p className="self-center text-xs text-ws-faint">
                  Required capabilities must already be explicitly entitled.
                </p>
              </form>
            </Card>
          )}
          {canManageCapabilities && (
            <Card title="Register a capability">
              <form onSubmit={submitCapability} className="grid gap-4 md:grid-cols-3">
                <Field
                  label="Stable capability key"
                  value={capabilityForm.slug}
                  onChange={(event) =>
                    setCapabilityForm((current) => ({ ...current, slug: event.target.value }))
                  }
                />
                <Field
                  label="Name"
                  value={capabilityForm.name}
                  onChange={(event) =>
                    setCapabilityForm((current) => ({ ...current, name: event.target.value }))
                  }
                />
                <Field
                  label="Description"
                  value={capabilityForm.description}
                  onChange={(event) =>
                    setCapabilityForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                />
                <Button type="submit" loading={createCapability.isPending}>
                  Register capability
                </Button>
              </form>
            </Card>
          )}
          {canManageCapabilities && (
            <Card title="Create a configuration pack">
              <form onSubmit={submitPack} className="grid gap-4 md:grid-cols-3">
                <Field
                  label="Stable pack key"
                  value={packForm.slug}
                  onChange={(event) =>
                    setPackForm((current) => ({ ...current, slug: event.target.value }))
                  }
                />
                <Field
                  label="Name"
                  value={packForm.name}
                  onChange={(event) =>
                    setPackForm((current) => ({ ...current, name: event.target.value }))
                  }
                />
                <Field
                  label="Description"
                  value={packForm.description}
                  onChange={(event) =>
                    setPackForm((current) => ({ ...current, description: event.target.value }))
                  }
                />
                <Button type="submit" loading={createPack.isPending}>
                  Create pack
                </Button>
              </form>
            </Card>
          )}
          {selectedPack && canManageCapabilities && (
            <Card title={`Draft a version · ${selectedPack.name}`}>
              <form onSubmit={submitPackVersion} className="space-y-4">
                <Select
                  label="Configuration pack"
                  value={selectedPackId}
                  onChange={(event) => setSelectedPackId(event.target.value)}
                >
                  {(packs.data ?? []).map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name} · {pack.slug}
                    </option>
                  ))}
                </Select>
                <Field
                  label="Capability slugs (comma separated)"
                  value={packVersionForm.capabilities}
                  onChange={(event) =>
                    setPackVersionForm((current) => ({
                      ...current,
                      capabilities: event.target.value,
                    }))
                  }
                  hint="All listed capabilities will be required for this pack version."
                />
                <Field label="Pack defaults (JSON object)" name="pack-configuration">
                  <textarea
                    id="pack-configuration"
                    rows={6}
                    value={packVersionForm.configuration}
                    onChange={(event) =>
                      setPackVersionForm((current) => ({
                        ...current,
                        configuration: event.target.value,
                      }))
                    }
                    className="block w-full rounded-xl border border-ws-line-strong bg-ws-sunken px-3.5 py-2.5 font-mono text-xs text-ws-text focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25"
                  />
                </Field>
                <Field
                  label="Version changelog"
                  value={packVersionForm.changelog}
                  onChange={(event) =>
                    setPackVersionForm((current) => ({ ...current, changelog: event.target.value }))
                  }
                />
                <Button type="submit" loading={createPackVersion.isPending}>
                  Create immutable draft version
                </Button>
              </form>
            </Card>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            {(packs.data ?? []).map((pack) => (
              <Card key={pack.id} title={pack.name}>
                <p className="text-xs text-ws-faint">
                  {pack.slug} · {pack.industry_category_key ?? "general"} · {pack.status}
                </p>
                <p className="mt-2 text-sm text-ws-muted">
                  {pack.description ?? "No description supplied."}
                </p>
                <div className="mt-4 space-y-3">
                  {pack.versions.length === 0 && (
                    <p className="text-sm text-ws-faint">No versions created.</p>
                  )}
                  {pack.versions.map((version) => (
                    <div
                      key={version.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ws-line bg-ws-sunken p-3"
                    >
                      <div>
                        <p className="font-medium text-ws-text">
                          Version {version.version} · {version.status}
                        </p>
                        <p className="text-xs text-ws-muted">
                          {version.capabilities.map((capability) => capability.slug).join(", ")}
                        </p>
                      </div>
                      {version.status === "draft" && canManageCapabilities && (
                        <Button
                          variant="secondary"
                          disabled={publishPackVersion.isPending}
                          onClick={() => {
                            setSelectedPackId(pack.id);
                            publishPackVersion.mutate(
                              { packId: pack.id, versionId: version.id },
                              {
                                onSuccess: () =>
                                  setNotice("Configuration pack version published and locked."),
                                onError: (caught) => setError(errorText(caught)),
                              },
                            );
                          }}
                        >
                          Publish
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
