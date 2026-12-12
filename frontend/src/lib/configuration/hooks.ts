import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, getStoredToken } from "../api/client";

const relationSchema = z.object({
  slug: z.string(),
  relationship: z.enum(["requires", "conflicts"]),
});

export const capabilitySchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  status: z.enum(["active", "inactive"]),
  risk_level: z.enum(["low", "medium", "high", "critical"]),
  metadata: z.record(z.string(), z.unknown()).nullable(),
  entitlement_key: z.string().nullable(),
  relations: z.array(relationSchema),
});

export const packVersionSchema = z.object({
  id: z.string(),
  version: z.number(),
  status: z.enum(["draft", "published", "retired"]),
  configuration: z.record(z.string(), z.unknown()),
  changelog: z.string().nullable(),
  published_at: z.string().nullable(),
  capabilities: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      is_required: z.boolean(),
    }),
  ),
});

export const configurationPackSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  industry_category_key: z.string().nullable(),
  status: z.string(),
  versions: z.array(packVersionSchema),
});

export const configurationRuleSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  value_type: z.enum(["boolean", "integer", "number", "string", "array", "object"]),
  allowed_scopes: z.array(z.string()),
  risk_level: z.enum(["low", "medium", "high", "critical"]),
  auto_apply: z.boolean(),
  validation: z.record(z.string(), z.unknown()).nullable(),
  is_system: z.boolean(),
  is_active: z.boolean(),
  dependencies: z.array(
    z.object({
      key: z.string(),
      relationship: z.enum(["requires", "conflicts"]),
    }),
  ),
});

export const configurationChangeSchema = z.object({
  id: z.string(),
  tenant_id: z.string().nullable(),
  entity_type: z.string(),
  scope_type: z.string(),
  scope_id: z.string(),
  status: z.enum(["pending", "applied", "approved", "rejected"]),
  risk_level: z.string(),
  before: z.unknown().nullable(),
  after: z.unknown(),
  reason: z.string(),
  requested_by: z.number().nullable(),
  approved_by: z.number().nullable(),
  reviewed_at: z.string().nullable(),
  decision_reason: z.string().nullable(),
  created_at: z.string().nullable(),
  applied_version_id: z.string().nullable(),
});

export const configurationVersionSchema = z.object({
  id: z.string(),
  tenant_id: z.string().nullable(),
  scope_type: z.string(),
  scope_id: z.string(),
  version: z.number(),
  snapshot: z.record(z.string(), z.unknown()),
  reason: z.string().nullable(),
  rollback_of_version_id: z.string().nullable(),
  created_at: z.string().nullable(),
});

export const featureFlagSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  rollout_percent: z.number(),
  risk_level: z.enum(["low", "medium", "high", "critical"]),
  is_active: z.boolean(),
  tenant_override_count: z.number().nullable(),
});

export const tenantEntitlementSchema = z.object({
  id: z.string(),
  capability: z.object({
    id: z.string().nullable(),
    slug: z.string().nullable(),
    name: z.string().nullable(),
  }),
  key: z.string().nullable(),
  status: z.enum(["active", "suspended"]),
  value: z.unknown().nullable(),
  limits: z.record(z.string(), z.unknown()).nullable(),
  starts_at: z.string().nullable(),
  ends_at: z.string().nullable(),
  reason: z.string().nullable(),
});

export const tenantActivitySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  is_primary: z.boolean(),
  category_slug: z.string().nullable(),
  category_key: z.string().nullable(),
});

export type Capability = z.infer<typeof capabilitySchema>;
export type ConfigurationPack = z.infer<typeof configurationPackSchema>;
export type ConfigurationPackVersion = z.infer<typeof packVersionSchema>;
export type ConfigurationRule = z.infer<typeof configurationRuleSchema>;
export type ConfigurationChange = z.infer<typeof configurationChangeSchema>;
export type ConfigurationVersion = z.infer<typeof configurationVersionSchema>;
export type FeatureFlag = z.infer<typeof featureFlagSchema>;
export type TenantEntitlement = z.infer<typeof tenantEntitlementSchema>;

function useControlPlaneMutation<TInput, TOutput>(mutationFn: (input: TInput) => Promise<TOutput>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["control-plane"] });
    },
  });
}

export function useCapabilities() {
  return useQuery({
    queryKey: ["control-plane", "capabilities"],
    queryFn: async () =>
      z.array(capabilitySchema).parse(await api.get<unknown>("/platform/capabilities")),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function useConfigurationPacks() {
  return useQuery({
    queryKey: ["control-plane", "packs"],
    queryFn: async () =>
      z
        .array(configurationPackSchema)
        .parse(await api.get<unknown>("/platform/configuration-packs")),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function useConfigurationRules() {
  return useQuery({
    queryKey: ["control-plane", "rules"],
    queryFn: async () =>
      z
        .array(configurationRuleSchema)
        .parse(await api.get<unknown>("/platform/configuration-rules")),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function usePendingConfigurationChanges() {
  return useQuery({
    queryKey: ["control-plane", "changes", "pending"],
    queryFn: async () =>
      z
        .array(configurationChangeSchema)
        .parse(await api.get<unknown>("/platform/configuration/changes?status=pending")),
    enabled: getStoredToken() !== null,
    retry: false,
    refetchInterval: 30_000,
  });
}

export function useConfigurationVersions(tenantId: string | null) {
  return useQuery({
    queryKey: ["control-plane", "versions", tenantId],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (tenantId) query.set("tenant_id", tenantId);
      return z
        .array(configurationVersionSchema)
        .parse(await api.get<unknown>(`/platform/configuration/versions?${query.toString()}`));
    },
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function useFeatureFlags() {
  return useQuery({
    queryKey: ["control-plane", "feature-flags"],
    queryFn: async () =>
      z.array(featureFlagSchema).parse(await api.get<unknown>("/platform/feature-flags")),
    enabled: getStoredToken() !== null,
    retry: false,
  });
}

export function useTenantEntitlements(tenantId: string | null) {
  return useQuery({
    queryKey: ["control-plane", "entitlements", tenantId],
    queryFn: async () => {
      const result = await api.get<{
        tenant: { id: string; name: string };
        entitlements: unknown;
      }>(`/platform/tenants/${tenantId}/entitlements`);
      return {
        tenant: result.tenant,
        entitlements: z.array(tenantEntitlementSchema).parse(result.entitlements),
      };
    },
    enabled: Boolean(tenantId) && getStoredToken() !== null,
    retry: false,
  });
}

export function useTenantActivities(tenantId: string | null) {
  return useQuery({
    queryKey: ["control-plane", "activities", tenantId],
    queryFn: async () =>
      z
        .array(tenantActivitySchema)
        .parse(await api.get<unknown>(`/platform/tenants/${tenantId}/activities`)),
    enabled: Boolean(tenantId) && getStoredToken() !== null,
    retry: false,
  });
}

export function useEffectiveConfiguration(tenantId: string | null) {
  return useQuery({
    queryKey: ["control-plane", "effective", tenantId],
    queryFn: async () => {
      const result = await api.get<{
        tenant: { id: string; name: string };
        effective: Record<string, unknown>;
        sources: Record<string, string>;
        precedence: string[];
      }>(`/platform/configuration/tenants/${tenantId}/effective`);
      return result;
    },
    enabled: Boolean(tenantId) && getStoredToken() !== null,
    retry: false,
  });
}

export function useGrantEntitlement(tenantId: string) {
  return useControlPlaneMutation<
    { capabilityId: string; status: "active" | "suspended"; reason: string },
    TenantEntitlement
  >(async ({ capabilityId, status, reason }) =>
    tenantEntitlementSchema.parse(
      await api.put<unknown>(`/platform/tenants/${tenantId}/entitlements/${capabilityId}`, {
        status,
        reason,
        value: true,
      }),
    ),
  );
}

export function useProposeConfiguration() {
  return useControlPlaneMutation<
    {
      tenant_id?: string;
      scope_type: string;
      scope_id: string;
      values: Record<string, unknown>;
      reason: string;
    },
    ConfigurationChange
  >(async (input) =>
    configurationChangeSchema.parse(
      await api.post<unknown>("/platform/configuration/changes", input),
    ),
  );
}

export function useReviewConfigurationChange() {
  return useControlPlaneMutation<
    { changeId: string; decision: "approve" | "reject"; reason?: string },
    ConfigurationChange
  >(async ({ changeId, decision, reason }) => {
    const result =
      decision === "approve"
        ? await api.post<unknown>(`/platform/configuration/changes/${changeId}/approve`)
        : await api.post<unknown>(`/platform/configuration/changes/${changeId}/reject`, { reason });
    return configurationChangeSchema.parse(result);
  });
}

export function useCreateFeatureFlag() {
  return useControlPlaneMutation<
    { key: string; name: string; description: string; risk_level: string },
    FeatureFlag
  >(async (input) =>
    featureFlagSchema.parse(await api.post<unknown>("/platform/feature-flags", input)),
  );
}

export function useRollbackConfigurationVersion() {
  return useControlPlaneMutation<{ versionId: string; reason: string }, ConfigurationChange>(
    async ({ versionId, reason }) =>
      configurationChangeSchema.parse(
        await api.post<unknown>(`/platform/configuration/versions/${versionId}/rollback`, {
          reason,
        }),
      ),
  );
}

export function useSetFeatureFlagState() {
  return useControlPlaneMutation<
    { flagId: string; enabled: boolean; rollout_percent: number; reason: string },
    ConfigurationChange
  >(async ({ flagId, enabled, rollout_percent, reason }) =>
    configurationChangeSchema.parse(
      await api.post<unknown>(`/platform/feature-flags/${flagId}/state`, {
        enabled,
        rollout_percent,
        reason,
      }),
    ),
  );
}

export function useCreateCapability() {
  return useControlPlaneMutation<
    { slug: string; name: string; description: string; risk_level: string },
    Capability
  >(async (input) =>
    capabilitySchema.parse(await api.post<unknown>("/platform/capabilities", input)),
  );
}

export function useCreateConfigurationPack() {
  return useControlPlaneMutation<
    { slug: string; name: string; description: string; industry_category_key?: string },
    ConfigurationPack
  >(async (input) =>
    configurationPackSchema.parse(await api.post<unknown>("/platform/configuration-packs", input)),
  );
}

export function useCreatePackVersion(packId: string) {
  return useControlPlaneMutation<
    {
      configuration: Record<string, unknown>;
      changelog: string;
      capabilities: Array<{ slug: string; is_required: boolean }>;
    },
    ConfigurationPackVersion
  >(async (input) =>
    packVersionSchema.parse(
      await api.post<unknown>(`/platform/configuration-packs/${packId}/versions`, input),
    ),
  );
}

export function usePublishPackVersion() {
  return useControlPlaneMutation<{ packId: string; versionId: string }, ConfigurationPackVersion>(
    async ({ packId, versionId }) =>
      packVersionSchema.parse(
        await api.post<unknown>(
          `/platform/configuration-packs/${packId}/versions/${versionId}/publish`,
        ),
      ),
  );
}

export function useAssignPack(tenantId: string) {
  return useControlPlaneMutation<
    { activityId: string; versionId: string; priority: number; reason: string },
    ConfigurationChange
  >(async ({ activityId, versionId, priority, reason }) =>
    configurationChangeSchema.parse(
      await api.post<unknown>(
        `/platform/tenants/${tenantId}/activities/${activityId}/configuration-packs/${versionId}/assign`,
        { priority, reason },
      ),
    ),
  );
}
