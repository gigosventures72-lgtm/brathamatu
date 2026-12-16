import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  assertAuthStorageAvailable,
  api,
  clearStoredToken,
  hasAuthSession,
  setSessionHint,
  setStoredTenantId,
  setStoredToken,
  setStoredUserId,
} from "../api/client";
import {
  auditLogSchema,
  authResponseSchema,
  branchSchema,
  catalogueImportSchema,
  catalogueSummarySchema,
  dashboardSchema,
  departmentSchema,
  invitationPreviewSchema,
  invitationSchema,
  memberSchema,
  mfaChallengeResponseSchema,
  onboardingProgressSchema,
  paginatedMetaSchema,
  platformOverviewSchema,
  platformPricingSchema,
  pricingEstimateSchema,
  pricingPolicySchema,
  productCategorySchema,
  productPriceOverridesResponseSchema,
  productSchema,
  stockBinSchema,
  stockLocationSchema,
  stockZoneSchema,
  tenantRoleSchema,
  tenantSchema,
  tenantActivitySchema,
  unitDirectorySchema,
  userSchema,
  warehouseSchema,
  type AuditLog,
  type Branch,
  type BranchOption,
  type CatalogueDeclaration,
  type CatalogueImport,
  type CatalogueInvoice,
  type CatalogueSummary,
  type Dashboard,
  type Department,
  type Invitation,
  type InvitationPreview,
  type LoginInput,
  type Member,
  type OnboardingProgress,
  type PlatformOverview,
  type PlatformPricing,
  type PricingEstimate,
  type Product,
  type ProductCategory,
  type RegisterInput,
  type StockBin,
  type StockLocation,
  type StockZone,
  type Tenant,
  type TenantRole,
  type TenantActivity,
  type UnitDirectory,
  type User,
  type Warehouse,
} from "../api/schemas";
import { fetchProductPurchaseHistory } from "../api/pos";

export function useCurrentUser() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const user = userSchema.parse(await api.get<User>("/me"));
      setStoredUserId(user.id);
      return user;
    },
    enabled: hasAuthSession(),
    retry: false,
    staleTime: 60_000,
  });
}

export function useTenantOnboarding(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "onboarding"],
    queryFn: async () =>
      onboardingProgressSchema.parse(
        await api.get<OnboardingProgress>(`/tenants/${tenantId}/onboarding`),
      ),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useUpdateTenantOnboarding(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      step,
      action,
    }: {
      step: string;
      action: "skip" | "resume" | "continue" | "finish";
    }) =>
      onboardingProgressSchema.parse(
        await api.patch(`/tenants/${tenantId}/onboarding/${step}`, { action }),
      ),
    onSuccess: async (progress) => {
      queryClient.setQueryData(["tenants", tenantId, "onboarding"], progress);
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

function storeAuthSession(result: {
  token: string | null;
  session?: boolean;
  user: { id: string; current_tenant?: { id: string } | null; tenants: Array<{ id: string }> };
}) {
  if (result.token) {
    setStoredToken(result.token);
    setSessionHint(false);
  } else {
    // First-party cookie session: keep only non-sensitive hints locally.
    setStoredToken(null);
    setSessionHint(true);
  }
  setStoredUserId(result.user.id);
  setStoredTenantId(result.user.current_tenant?.id ?? result.user.tenants[0]?.id ?? null);
}

export type LoginResult =
  | { mfaRequired: true; mfaToken: string }
  | { mfaRequired: false; user: User };

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: LoginInput): Promise<LoginResult> => {
      assertAuthStorageAvailable();
      const desktopDevice =
        typeof window !== "undefined" && window.brathamatuDesktop?.isDesktop
          ? window.brathamatuDesktop.device.getInfo()
          : undefined;
      const payload = (await api.post("/auth/login", {
        ...input,
        device_name: desktopDevice ? "desktop" : "web",
        ...(desktopDevice ? { desktop_device: desktopDevice } : {}),
      })) as Record<string, unknown>;

      const challenge = mfaChallengeResponseSchema.safeParse(payload);
      if (challenge.success) {
        return { mfaRequired: true, mfaToken: challenge.data.mfa_token };
      }

      const result = authResponseSchema.parse(payload);
      storeAuthSession(result);
      return { mfaRequired: false, user: result.user };
    },
    onSuccess: (result) => {
      if (result.mfaRequired) return;
      // A different account may be signing in on this browser session:
      // drop every cached query before seeding the new identity.
      queryClient.clear();
      queryClient.setQueryData(["me"], result.user);
    },
  });
}

export function useMfaChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      mfa_token: string;
      code: string;
      device_name?: string;
      desktop_device?: unknown;
    }) => {
      const payload = (await api.post("/auth/mfa/challenge", input)) as Record<string, unknown>;
      const result = authResponseSchema.parse(payload);
      storeAuthSession(result);
      return result.user;
    },
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(["me"], user);
    },
  });
}

export function useMfaEnroll() {
  return useMutation({
    mutationFn: async () =>
      api.post<{ secret: string; otpauth_url: string }>("/auth/mfa/enroll"),
  });
}

export function useMfaConfirm() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) =>
      api.post<{ mfa_enabled: boolean; recovery_codes: string[] }>("/auth/mfa/confirm", {
        code,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useMfaDisable() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { password: string; code: string }) =>
      api.post<{ mfa_enabled: boolean }>("/auth/mfa/disable", input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useGoogleSignIn(intent: "login" | "register" = "login") {
  return useMutation({
    mutationFn: async () => {
      const data = await api.get<{ url: string }>(`/auth/google/redirect?intent=${intent}`);
      window.location.assign(data.url);
    },
  });
}

export function useGoogleExchange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (exchange: string) => {
      assertAuthStorageAvailable();
      const result = authResponseSchema.parse(
        await api.post("/auth/google/exchange", { exchange }),
      );
      storeAuthSession(result);
      return result.user;
    },
    onSuccess: (user) => {
      // A different account may be signing in on this browser session:
      // drop every cached query before seeding the new identity.
      queryClient.clear();
      queryClient.setQueryData(["me"], user);
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RegisterInput) => {
      assertAuthStorageAvailable();
      const result = authResponseSchema.parse(await api.post("/auth/register", input));
      storeAuthSession(result);
      sessionStorage.setItem("brathamatu.verification_email_sent", "sent");
      if (result.verification_test_code) {
        sessionStorage.setItem("brathamatu.verify.test_code", result.verification_test_code);
      }
      return result.user;
    },
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(["me"], user);
    },
  });
}

export function useChangeInitialPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { password: string; password_confirmation: string }) =>
      api.post<{ password_changed: boolean }>("/auth/change-initial-password", input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: async (input: { email: string }) =>
      api.post<{ sent: boolean }>("/auth/forgot-password", input),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: async (input: {
      email: string;
      token: string;
      password: string;
      password_confirmation: string;
    }) => api.post<{ password_reset: boolean }>("/auth/reset-password", input),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await api.post("/auth/logout");
      } finally {
        clearStoredToken();
        setStoredTenantId(null);
        sessionStorage.removeItem("brathamatu.verify.test_code");
        sessionStorage.removeItem("brathamatu.verification_email_sent");
      }
    },
    onSettled: () => {
      // Clear on success AND failure: a failed logout request must not leave
      // the previous user's cached tenant data in memory.
      queryClient.clear();
    },
  });
}

export function useSwitchTenant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (tenantId: string) => {
      setStoredTenantId(tenantId);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

/**
 * Persist the caller's active branch for the current tenant (null = all
 * branches), then refresh every cached query so branch-scoped views reload.
 */
export function useSwitchBranch(tenantId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (branchId: string | null) => {
      if (!tenantId) throw new Error("No active business selected.");
      const result = await api.patch<{ active_branch: BranchOption | null }>(
        `/tenants/${tenantId}/me/active-branch`,
        { branch_id: branchId },
      );
      return result.active_branch ?? null;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

export function useDashboard() {
  return useQuery({
    queryKey: ["dashboard"],
    queryFn: async () => dashboardSchema.parse(await api.get<Dashboard>("/dashboard")),
    enabled: hasAuthSession(),
    retry: false,
  });
}

export function usePlatformOverview(enabled = true) {
  return useQuery({
    queryKey: ["platform", "overview"],
    queryFn: async () =>
      platformOverviewSchema.parse(await api.get<PlatformOverview>("/platform/overview")),
    enabled,
    retry: false,
  });
}

export function useTenants() {
  return useQuery({
    queryKey: ["tenants"],
    queryFn: async () => {
      const result = await api.get<Tenant[]>("/tenants");
      return result.map((tenant) => tenantSchema.parse(tenant));
    },
    enabled: hasAuthSession(),
    retry: false,
  });
}

export function useCreateTenant() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      industry?: string;
      business_type?: string;
      module_selection?: "pos" | "stocktaking" | "both";
      activity_category_slugs?: string[];
      operating_mode?: string;
      timezone?: string;
    }) => tenantSchema.parse(await api.post("/tenants", input)),
    onSuccess: async (tenant) => {
      setStoredTenantId(tenant.id);
      await queryClient.invalidateQueries();
    },
  });
}

export function useUpdateTenant(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      input: Partial<Tenant> & { module_selection?: "pos" | "stocktaking" | "both" },
    ) => tenantSchema.parse(await api.patch(`/tenants/${tenantId}`, input)),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
    },
  });
}

export function useMembers(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "members"],
    queryFn: async () => {
      const result = await api.get<Member[]>(`/tenants/${tenantId}/members`);
      return result.map((member) => memberSchema.parse(member));
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function usePlatformTenants(params: { search?: string; status?: string; page?: number }) {
  return useQuery({
    queryKey: ["platform", "tenants", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.search) query.set("search", params.search);
      if (params.status) query.set("status", params.status);
      if (params.page) query.set("page", String(params.page));
      const { data, meta } = await api.getWithMeta<Tenant[]>(
        `/platform/tenants?${query.toString()}`,
      );
      return {
        tenants: data.map((tenant) => tenantSchema.parse(tenant)),
        pagination: paginatedMetaSchema.parse({
          current_page: meta?.current_page ?? 1,
          per_page: meta?.per_page ?? 20,
          total: meta?.total ?? data.length,
          last_page: meta?.last_page ?? 1,
        }),
      };
    },
    retry: false,
  });
}

export function usePlatformTenant(tenantId: string | undefined) {
  return useQuery({
    queryKey: ["platform", "tenants", tenantId],
    queryFn: async () => tenantSchema.parse(await api.get<Tenant>(`/tenants/${tenantId}`)),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useAuditLogs(params: { action?: string; page?: number }) {
  return useQuery({
    queryKey: ["platform", "audit", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.action) query.set("action", params.action);
      if (params.page) query.set("page", String(params.page));
      const { data, meta } = await api.getWithMeta<AuditLog[]>(
        `/platform/audit-logs?${query.toString()}`,
      );
      return {
        logs: data.map((log) => auditLogSchema.parse(log)),
        pagination: paginatedMetaSchema.parse({
          current_page: meta?.current_page ?? 1,
          per_page: meta?.per_page ?? 25,
          total: meta?.total ?? data.length,
          last_page: meta?.last_page ?? 1,
        }),
      };
    },
    retry: false,
  });
}

export function useTenantAuditLogs(
  tenantId: string | undefined,
  params: { action?: string; actor?: string; from?: string; to?: string; page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "audit-logs", params],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (params.action) query.set("action", params.action);
      if (params.actor) query.set("actor", params.actor);
      if (params.from) query.set("from", params.from);
      if (params.to) query.set("to", params.to);
      if (params.page) query.set("page", String(params.page));
      const { data, meta } = await api.getWithMeta<AuditLog[]>(
        `/tenants/${tenantId}/audit-logs?${query.toString()}`,
      );
      return {
        logs: data.map((log) => auditLogSchema.parse(log)),
        pagination: paginatedMetaSchema.parse({
          current_page: meta?.current_page ?? 1,
          per_page: meta?.per_page ?? 25,
          total: meta?.total ?? data.length,
          last_page: meta?.last_page ?? 1,
        }),
      };
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useSendVerification() {
  return useMutation({
    mutationFn: async () => {
      const result = await api.post<{
        sent?: boolean;
        already_verified?: boolean;
        test_code?: string;
      }>("/auth/email/verification-notification");
      if (result.sent || result.already_verified) {
        sessionStorage.setItem("brathamatu.verification_email_sent", "sent");
      }
      return result;
    },
  });
}

export function useConfirmVerification() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) =>
      userSchema.parse(await api.post<User>("/auth/verify-email", { code })),
    onSuccess: (user) => {
      sessionStorage.removeItem("brathamatu.verify.test_code");
      sessionStorage.removeItem("brathamatu.verification_email_sent");
      queryClient.setQueryData(["me"], user);
    },
  });
}

function useTenantStructureInvalidator(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "team"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };
}

export interface BranchInput {
  name: string;
  code?: string | null;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  timezone?: string | null;
  status?: string;
  is_default?: boolean;
  activity_ids?: string[];
}

export function useBranches(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "branches"],
    queryFn: async () => {
      const result = await api.get<Branch[]>(`/tenants/${tenantId}/branches`);
      return result.map((branch) => branchSchema.parse(branch));
    },
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useTenantActivities(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "activities"],
    queryFn: async () => {
      const result = await api.get<TenantActivity[]>(`/tenants/${tenantId}/activities`);
      return result.map((activity) => tenantActivitySchema.parse(activity));
    },
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useCreateTenantActivity(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: { name: string; category_slug?: string | null }) =>
      tenantActivitySchema.parse(await api.post(`/tenants/${tenantId}/activities`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateTenantActivity(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      activityId,
      input,
    }: {
      activityId: string;
      input: {
        name?: string;
        category_slug?: string | null;
        status?: string;
        is_primary?: boolean;
      };
    }) =>
      tenantActivitySchema.parse(
        await api.patch(`/tenants/${tenantId}/activities/${activityId}`, input),
      ),
    onSuccess: invalidate,
  });
}

export interface MixedActivityTerminal {
  id: string | null;
  name: string | null;
  profile_key: string | null;
}

export interface MixedActivitySummary {
  tenant: { id: string; name: string; catalogue_policy: string };
  activities: Array<{
    id: string;
    name: string;
    is_primary: boolean;
    category: { stable_key: string; slug: string; name: string } | null;
    branch_ids: string[];
    department_ids: string[];
    catalogue_scope: "shared" | "separated";
    terminals: MixedActivityTerminal[];
  }>;
  open_conflicts: Array<{
    id: string;
    activity_id: string | null;
    type: string;
    severity: string;
    description: string;
    context: Record<string, unknown>;
    created_at: string | null;
  }>;
}

export function useMixedActivitySummary(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "mixed-activities"],
    queryFn: () => api.get<MixedActivitySummary>(`/tenants/${tenantId}/mixed-activities/summary`),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useAssignActivityTerminal(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({ activityId, terminalId }: { activityId: string; terminalId: string }) =>
      api.put<{ activity_id: string; terminal_id: string; status: string }>(
        `/tenants/${tenantId}/activities/${activityId}/terminals/${terminalId}`,
      ),
    onSuccess: invalidate,
  });
}

export function useUnassignActivityTerminal(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({ activityId, terminalId }: { activityId: string; terminalId: string }) =>
      api.delete<{ activity_id: string; terminal_id: string; status: string }>(
        `/tenants/${tenantId}/activities/${activityId}/terminals/${terminalId}`,
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateActivityCataloguePolicy(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      activityId,
      catalogueScope,
      configuration,
    }: {
      activityId: string;
      catalogueScope: "shared" | "separated";
      configuration?: Record<string, unknown>;
    }) =>
      api.put<{
        activity_id: string;
        catalogue_scope: string;
        configuration: Record<string, unknown>;
      }>(`/tenants/${tenantId}/activities/${activityId}/catalogue-policy`, {
        catalogue_scope: catalogueScope,
        configuration: configuration ?? {},
      }),
    onSuccess: invalidate,
  });
}

export function useCreateBranch(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: BranchInput) =>
      branchSchema.parse(await api.post(`/tenants/${tenantId}/branches`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateBranch(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({ branchId, input }: { branchId: string; input: Partial<BranchInput> }) =>
      branchSchema.parse(await api.patch(`/tenants/${tenantId}/branches/${branchId}`, input)),
    onSuccess: invalidate,
  });
}

export function useDeactivateBranch(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (branchId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/branches/${branchId}`),
    onSuccess: invalidate,
  });
}

export function useDepartments(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "departments"],
    queryFn: async () => {
      const result = await api.get<Department[]>(`/tenants/${tenantId}/departments`);
      return result.map((department) => departmentSchema.parse(department));
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useCreateDepartment(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: {
      name: string;
      code?: string | null;
      branch_id?: string | null;
      activity_ids?: string[];
    }) => departmentSchema.parse(await api.post(`/tenants/${tenantId}/departments`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateDepartment(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      departmentId,
      input,
    }: {
      departmentId: string;
      input: {
        name?: string;
        code?: string | null;
        branch_id?: string | null;
        status?: string;
        activity_ids?: string[];
      };
    }) =>
      api.patch<{ id: string; name: string; status: string }>(
        `/tenants/${tenantId}/departments/${departmentId}`,
        input,
      ),
    onSuccess: invalidate,
  });
}

export function useDeactivateDepartment(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (departmentId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/departments/${departmentId}`),
    onSuccess: invalidate,
  });
}

export function useWarehouses(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "warehouses"],
    queryFn: async () => {
      const result = await api.get<Warehouse[]>(`/tenants/${tenantId}/warehouses`);
      return result.map((warehouse) => warehouseSchema.parse(warehouse));
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useCreateWarehouse(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: {
      name: string;
      code?: string | null;
      branch_id?: string | null;
      address?: string | null;
    }) => warehouseSchema.parse(await api.post(`/tenants/${tenantId}/warehouses`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateWarehouse(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      warehouseId,
      input,
    }: {
      warehouseId: string;
      input: {
        name?: string;
        code?: string | null;
        branch_id?: string | null;
        address?: string | null;
        status?: string;
      };
    }) =>
      api.patch<{ id: string; name: string; status: string }>(
        `/tenants/${tenantId}/warehouses/${warehouseId}`,
        input,
      ),
    onSuccess: invalidate,
  });
}

export function useDeactivateWarehouse(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (warehouseId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/warehouses/${warehouseId}`),
    onSuccess: invalidate,
  });
}

export function useStockLocations(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "stock-locations"],
    queryFn: async () => {
      const result = await api.get<StockLocation[]>(`/tenants/${tenantId}/stock-locations`);
      return result.map((location) => stockLocationSchema.parse(location));
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useCreateStockLocation(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: {
      name: string;
      code?: string | null;
      branch_id?: string | null;
      warehouse_id?: string | null;
      type?: string;
      is_default?: boolean;
    }) => stockLocationSchema.parse(await api.post(`/tenants/${tenantId}/stock-locations`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateStockLocation(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      locationId,
      input,
    }: {
      locationId: string;
      input: { is_default?: boolean; status?: string };
    }) =>
      api.patch<{ id: string; name: string; status: string; is_default: boolean }>(
        `/tenants/${tenantId}/stock-locations/${locationId}`,
        input,
      ),
    onSuccess: invalidate,
  });
}

export function useDeactivateStockLocation(tenantId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (locationId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/stock-locations/${locationId}`),
    onSuccess: invalidate,
  });
}

export function useStockZones(
  tenantId: string | null | undefined,
  locationId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "stock-locations", locationId, "zones"],
    queryFn: async () => {
      const result = await api.get<StockZone[]>(
        `/tenants/${tenantId}/stock-locations/${locationId}/zones`,
      );
      return result.map((zone) => stockZoneSchema.parse(zone));
    },
    enabled: Boolean(tenantId && locationId),
    retry: false,
  });
}

export function useCreateStockZone(tenantId: string | undefined, locationId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: { name: string; code?: string | null }) =>
      stockZoneSchema.parse(
        await api.post(`/tenants/${tenantId}/stock-locations/${locationId}/zones`, input),
      ),
    onSuccess: invalidate,
  });
}

export function useStockBins(
  tenantId: string | null | undefined,
  zoneId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "stock-zones", zoneId, "bins"],
    queryFn: async () => {
      const result = await api.get<StockBin[]>(`/tenants/${tenantId}/stock-zones/${zoneId}/bins`);
      return result.map((bin) => stockBinSchema.parse(bin));
    },
    enabled: Boolean(tenantId && zoneId),
    retry: false,
  });
}

export function useCreateStockBin(tenantId: string | undefined, zoneId: string | undefined) {
  const invalidate = useTenantStructureInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: { name: string; code?: string | null }) =>
      stockBinSchema.parse(
        await api.post(`/tenants/${tenantId}/stock-zones/${zoneId}/bins`, input),
      ),
    onSuccess: invalidate,
  });
}

export function useInvitations(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "invitations"],
    queryFn: async () => {
      const result = await api.get<Invitation[]>(`/tenants/${tenantId}/invitations`);
      return result.map((invitation) => invitationSchema.parse(invitation));
    },
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useCreateInvitation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Invitation sent" },
    mutationFn: async (input: {
      email: string;
      role: string;
      branch_id?: string | null;
      branch_ids?: string[];
      activity_ids?: string[];
      department_ids?: string[];
      terminal_ids?: string[];
      permissions?: string[];
      discount_limit_percent?: number | null;
    }) => invitationSchema.parse(await api.post(`/tenants/${tenantId}/invitations`, input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "invitations"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useUpdateInvitation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      invitationId,
      role,
      branch_ids,
      activity_ids,
      department_ids,
      terminal_ids,
      permissions,
      discount_limit_percent,
    }: {
      invitationId: string;
      role: string;
      branch_ids?: string[];
      activity_ids?: string[];
      department_ids?: string[];
      terminal_ids?: string[];
      permissions?: string[];
      discount_limit_percent?: number | null;
    }) =>
      invitationSchema.parse(
        await api.patch(`/tenants/${tenantId}/invitations/${invitationId}`, {
          role,
          ...(branch_ids !== undefined ? { branch_ids } : {}),
          ...(activity_ids !== undefined ? { activity_ids } : {}),
          ...(department_ids !== undefined ? { department_ids } : {}),
          ...(terminal_ids !== undefined ? { terminal_ids } : {}),
          ...(permissions !== undefined ? { permissions } : {}),
          ...(discount_limit_percent !== undefined ? { discount_limit_percent } : {}),
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "invitations"] });
    },
  });
}

export function useRevokeInvitation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Invitation revoked" },
    mutationFn: async (invitationId: string) =>
      api.post<{ status: string }>(`/tenants/${tenantId}/invitations/${invitationId}/revoke`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "invitations"] });
    },
  });
}

export function useResendInvitation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Invitation resent" },
    mutationFn: async (invitationId: string) =>
      api.post<{ email_status: string; status: string }>(
        `/tenants/${tenantId}/invitations/${invitationId}/resend`,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "invitations"] });
    },
  });
}

export function useInvitationPreview(token: string | undefined) {
  return useQuery({
    queryKey: ["invitations", "preview", token],
    queryFn: async () =>
      invitationPreviewSchema.parse(
        await api.get<InvitationPreview>(`/public/invitations/${token}`),
      ),
    enabled: Boolean(token),
    retry: false,
  });
}

export function useActivateInvitation() {
  return useMutation({
    mutationFn: async ({ token, ...input }: { token: string; name: string }) =>
      api.post<{ activated: boolean; email: string }>(
        `/public/invitations/${token}/activate`,
        input,
      ),
  });
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (token: string) =>
      tenantSchema.parse(await api.post(`/invitations/${token}/accept`)),
    onSuccess: async (tenant) => {
      setStoredTenantId(tenant.id);
      await queryClient.invalidateQueries();
    },
  });
}

export function useTenantRoles(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "roles"],
    queryFn: async () => {
      const result = await api.get<TenantRole[]>(`/tenants/${tenantId}/roles`);
      return result.map((role) => tenantRoleSchema.parse(role));
    },
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useMemberDirectory(
  tenantId: string | null | undefined,
  enabled = true,
  view: "active" | "archived" = "active",
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "team", view],
    queryFn: async () => {
      const { data, meta } = await api.getWithMeta<Member[]>(
        `/tenants/${tenantId}/members?view=${view}`,
      );
      return {
        members: data.map((member) => memberSchema.parse(member)),
        canManage: Boolean(meta?.can_manage),
      };
    },
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useUpdateMember(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Member updated" },
    mutationFn: async ({
      userId,
      roles,
      branch_ids,
      activity_ids,
      department_ids,
      terminal_ids,
      permissions,
      discount_limit_percent,
    }: {
      userId: string;
      roles?: string[];
      branch_ids?: string[];
      activity_ids?: string[];
      department_ids?: string[];
      terminal_ids?: string[];
      permissions?: string[];
      discount_limit_percent?: number | null;
    }) =>
      memberSchema.parse(
        await api.patch(`/tenants/${tenantId}/members/${userId}`, {
          ...(roles !== undefined ? { roles } : {}),
          ...(branch_ids !== undefined ? { branch_ids } : {}),
          ...(activity_ids !== undefined ? { activity_ids } : {}),
          ...(department_ids !== undefined ? { department_ids } : {}),
          ...(terminal_ids !== undefined ? { terminal_ids } : {}),
          ...(permissions !== undefined ? { permissions } : {}),
          ...(discount_limit_percent !== undefined ? { discount_limit_percent } : {}),
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "team"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "members"] });
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

export function useRemoveMember(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Member removed" },
    mutationFn: async (userId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/members/${userId}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "team"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "members"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useArchiveMember(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Member archived" },
    mutationFn: async ({ userId, reason }: { userId: string; reason?: string }) =>
      api.post<{ status: string }>(`/tenants/${tenantId}/members/${userId}/archive`, {
        ...(reason ? { reason } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "team"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "members"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export function useRestoreMember(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      api.post<Member>(`/tenants/${tenantId}/members/${userId}/restore`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "team"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "members"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}

export interface ProductInput {
  name: string;
  sku: string;
  variant_name?: string | null;
  barcode?: string | null;
  barcode_type?: string | null;
  generate_barcode?: boolean;
  brand?: string | null;
  category?: string | null;
  category_id?: string | null;
  description?: string | null;
  pos_options?: Array<{ id: string; label: string; price: number }>;
  base_unit?: string | null;
  packaging_unit?: string | null;
  packaging_factor?: number | null;
  reorder_level?: number | null;
  tracking_mode?: string;
  status?: string;
  supplier_ref?: string | null;
  cost_price?: number | null;
  discount_percent?: number | null;
  discount_amount?: number | null;
  max_discount_percent?: number | null;
  max_discount_amount?: number | null;
  selling_price?: number | null;
  second_price?: number | null;
  attributes?: Record<string, unknown> | null;
  activities?: Array<{
    id: string;
    is_available?: boolean;
    price_override?: number | null;
    pos_settings?: unknown;
    sort_order?: number;
  }>;
}

export interface ProductFilters {
  search?: string;
  status?: string;
  category?: string;
  include?: "variants";
  missing_barcodes?: boolean;
  page?: number;
}

function useCatalogueInvalidator(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "catalogue"] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "catalogue-imports"] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "products"] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "product-categories"] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "categories"] });
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "units"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };
}

export function useCatalogueSummary(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "catalogue"],
    queryFn: async () =>
      catalogueSummarySchema.parse(
        await api.get<CatalogueSummary>(`/tenants/${tenantId}/catalogue`),
      ),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useProducts(tenantId: string | null | undefined, filters: ProductFilters = {}) {
  return useQuery({
    queryKey: ["tenants", tenantId, "products", filters],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (filters.search) query.set("search", filters.search);
      if (filters.status) query.set("status", filters.status);
      if (filters.category) query.set("category", filters.category);
      if (filters.include) query.set("include", filters.include);
      if (filters.missing_barcodes) query.set("missing_barcodes", "1");
      if (filters.page) query.set("page", String(filters.page));
      const { data, meta } = await api.getWithMeta<Product[]>(
        `/tenants/${tenantId}/products?${query.toString()}`,
      );
      return {
        products: data.map((product) => productSchema.parse(product)),
        pagination: paginatedMetaSchema.parse({
          current_page: meta?.current_page ?? 1,
          per_page: meta?.per_page ?? 24,
          total: meta?.total ?? data.length,
          last_page: meta?.last_page ?? 1,
        }),
      };
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useProduct(
  tenantId: string | null | undefined,
  productId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "products", productId],
    queryFn: async () =>
      productSchema.parse(await api.get<Product>(`/tenants/${tenantId}/products/${productId}`)),
    enabled: Boolean(tenantId && productId),
    retry: false,
  });
}

export function useProductPurchaseHistory(
  tenantId: string | null | undefined,
  productId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "products", productId, "purchase-history"],
    queryFn: () => fetchProductPurchaseHistory(tenantId as string, productId as string),
    enabled: Boolean(tenantId && productId),
    retry: false,
  });
}

export function useCreateProduct(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Product created" },
    mutationFn: async (input: ProductInput) =>
      productSchema.parse(await api.post(`/tenants/${tenantId}/products`, input)),
    onSuccess: invalidate,
  });
}

export function useUpdateProduct(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Product updated" },
    mutationFn: async ({ productId, input }: { productId: string; input: Partial<ProductInput> }) =>
      productSchema.parse(await api.patch(`/tenants/${tenantId}/products/${productId}`, input)),
    onSuccess: invalidate,
  });
}

export function useUploadProductImage(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({ productId, file }: { productId: string; file: File }) => {
      const form = new FormData();
      form.append("image", file);
      return productSchema.parse(
        await api.upload(`/tenants/${tenantId}/products/${productId}/image`, form),
      );
    },
    onSuccess: invalidate,
  });
}

export function useDiscontinueProduct(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Product discontinued" },
    mutationFn: async (productId: string) =>
      api.delete<{ status: string }>(`/tenants/${tenantId}/products/${productId}`),
    onSuccess: invalidate,
  });
}

export function useProductPriceOverrides(
  tenantId: string | null | undefined,
  productId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "products", productId, "price-overrides"],
    queryFn: async () =>
      productPriceOverridesResponseSchema.parse(
        await api.get(`/tenants/${tenantId}/products/${productId}/price-overrides`),
      ),
    enabled: Boolean(tenantId && productId),
    retry: false,
  });
}

export function useSaveProductPriceOverride(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Location price saved" },
    mutationFn: async ({
      productId,
      input,
    }: {
      productId: string;
      input: {
        variant_id: string;
        target_type: "branch" | "terminal";
        branch_id?: string;
        terminal_id?: string;
        price: number;
      };
    }) =>
      api.post<{ id: string; price: number }>(
        `/tenants/${tenantId}/products/${productId}/price-overrides`,
        input,
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteProductPriceOverride(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Location price removed" },
    mutationFn: async ({ productId, overrideId }: { productId: string; overrideId: string }) =>
      api.delete<{ status: string }>(
        `/tenants/${tenantId}/products/${productId}/price-overrides/${overrideId}`,
      ),
    onSuccess: invalidate,
  });
}

export function useCreateProductVariant(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Variant added" },
    mutationFn: async ({
      productId,
      input,
    }: {
      productId: string;
      input: {
        variant_name: string;
        sku: string;
        base_unit?: string | null;
        packaging_unit?: string | null;
        packaging_factor?: number | null;
        reorder_level?: number | null;
        cost_price?: number | null;
        selling_price: number;
        barcode?: string | null;
        barcode_type?: string | null;
        generate_barcode?: boolean;
      };
    }) =>
      productSchema.parse(
        await api.post(`/tenants/${tenantId}/products/${productId}/variants`, input),
      ),
    onSuccess: invalidate,
  });
}

export function useAddProductBarcode(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      productId,
      barcode,
      type,
      is_primary,
    }: {
      productId: string;
      barcode: string;
      type?: string;
      is_primary?: boolean;
    }) =>
      api.post(`/tenants/${tenantId}/products/${productId}/barcodes`, {
        barcode,
        ...(type ? { type } : {}),
        ...(is_primary !== undefined ? { is_primary } : {}),
      }),
    onSuccess: invalidate,
  });
}

export function useRemoveProductBarcode(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({ productId, barcodeId }: { productId: string; barcodeId: string }) =>
      api.delete<{ status: string }>(
        `/tenants/${tenantId}/products/${productId}/barcodes/${barcodeId}`,
      ),
    onSuccess: invalidate,
  });
}

export function useProductCategories(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "product-categories"],
    queryFn: async () => {
      const result = await api.get<ProductCategory[]>(`/tenants/${tenantId}/product-categories`);
      return result.map((category) => productCategorySchema.parse(category));
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useCreateProductCategory(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Category created" },
    mutationFn: async (input: { name: string; code?: string | null; parent_id?: string | null }) =>
      productCategorySchema.parse(await api.post(`/tenants/${tenantId}/product-categories`, input)),
    onSuccess: invalidate,
  });
}

export function useUnitDirectory(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "units"],
    queryFn: async () =>
      unitDirectorySchema.parse(await api.get<UnitDirectory>(`/tenants/${tenantId}/units`)),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useCreateUnit(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: {
      code: string;
      name: string;
      dimension?: string;
      factor_to_base?: number;
      is_base?: boolean;
      description?: string;
      example?: string;
    }) => api.post(`/tenants/${tenantId}/units`, input),
    onSuccess: invalidate,
  });
}

export function useCreateUnitConversion(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async (input: { from: string; to: string; factor: number }) =>
      api.post(`/tenants/${tenantId}/units/conversions`, input),
    onSuccess: invalidate,
  });
}

export function useCatalogueImports(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "catalogue-imports"],
    queryFn: async () => {
      const result = await api.get<CatalogueImport[]>(`/tenants/${tenantId}/catalogue/imports`);
      return result.map((item) => catalogueImportSchema.parse(item));
    },
    enabled: Boolean(tenantId),
    retry: false,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((item) =>
        ["queued", "processing", "committing"].includes(item.status),
      )
        ? 3000
        : false,
  });
}

export function useCatalogueImport(
  tenantId: string | null | undefined,
  importId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "catalogue-imports", importId],
    queryFn: async () =>
      catalogueImportSchema.parse(
        await api.get<CatalogueImport>(`/tenants/${tenantId}/catalogue/imports/${importId}`),
      ),
    enabled: Boolean(tenantId && importId),
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return ["queued", "processing", "committing"].includes(status ?? "") ? 1500 : false;
    },
  });
}

const CHUNKED_UPLOAD_THRESHOLD = 100 * 1024 * 1024;
const CATALOGUE_CHUNK_SIZE = 8 * 1024 * 1024;

async function uploadCatalogueInChunks(
  tenantId: string,
  file: File,
  partialPolicy?: "partial" | "all_or_nothing",
): Promise<CatalogueImport> {
  const init = await api.post<{ upload_id: string; chunk_size: number }>(
    `/tenants/${tenantId}/catalogue/imports/uploads`,
    {
      filename: file.name,
      size: file.size,
      partial_policy: partialPolicy,
      chunk_size: CATALOGUE_CHUNK_SIZE,
    },
  );

  const totalChunks = Math.ceil(file.size / CATALOGUE_CHUNK_SIZE);
  for (let index = 0; index < totalChunks; index++) {
    const form = new FormData();
    form.append("index", String(index));
    form.append(
      "chunk",
      file.slice(index * CATALOGUE_CHUNK_SIZE, (index + 1) * CATALOGUE_CHUNK_SIZE),
      `part-${index}`,
    );
    await api.upload(
      `/tenants/${tenantId}/catalogue/imports/uploads/${init.upload_id}/chunks`,
      form,
    );
  }

  return api.post<CatalogueImport>(
    `/tenants/${tenantId}/catalogue/imports/uploads/${init.upload_id}/complete`,
    {},
  );
}

export function useUploadCatalogueImport(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      file,
      partialPolicy,
    }: {
      file: File;
      partialPolicy?: "partial" | "all_or_nothing";
    }) => {
      if (file.size > CHUNKED_UPLOAD_THRESHOLD) {
        return catalogueImportSchema.parse(
          await uploadCatalogueInChunks(tenantId as string, file, partialPolicy),
        );
      }
      const form = new FormData();
      form.append("file", file);
      if (partialPolicy) form.append("partial_policy", partialPolicy);
      return catalogueImportSchema.parse(
        await api.upload<CatalogueImport>(`/tenants/${tenantId}/catalogue/imports`, form),
      );
    },
    onSuccess: invalidate,
  });
}

export function useUpdateImportMapping(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      importId,
      mapping,
    }: {
      importId: string;
      mapping: Record<string, string>;
    }) =>
      catalogueImportSchema.parse(
        await api.patch(`/tenants/${tenantId}/catalogue/imports/${importId}/mapping`, { mapping }),
      ),
    onSuccess: invalidate,
  });
}

export function useCommitCatalogueImport(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Import started — processing in the background" },
    mutationFn: async ({
      importId,
      strategy,
      generateBarcodes,
    }: {
      importId: string;
      strategy: "skip" | "update";
      generateBarcodes?: boolean;
    }) =>
      api.post<{ import: CatalogueImport }>(
        `/tenants/${tenantId}/catalogue/imports/${importId}/commit`,
        { duplicate_strategy: strategy, generate_barcodes: generateBarcodes ?? false },
      ),
    onSuccess: invalidate,
  });
}

export function useDeclareCatalogue(tenantId: string | undefined) {
  const invalidate = useCatalogueInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Declaration submitted" },
    mutationFn: async ({
      catalogueId,
      declarationText,
      exceptions,
      declarationVersion,
    }: {
      catalogueId: string;
      declarationText: string;
      exceptions?: string;
      declarationVersion?: string;
    }) =>
      api.post<{ declaration: CatalogueDeclaration; invoice: CatalogueInvoice | null }>(
        `/tenants/${tenantId}/catalogues/${catalogueId}/declarations`,
        {
          declaration_text: declarationText,
          ...(exceptions ? { exceptions } : {}),
          ...(declarationVersion ? { declaration_version: declarationVersion } : {}),
          confirm_accuracy: true,
        },
      ),
    onSuccess: invalidate,
  });
}

export interface CatalogueAttribute {
  id: string;
  key: string;
  label: string;
  value_type: "string" | "number" | "boolean" | "integer" | "array";
  allowed_values: unknown[] | null;
  required: boolean;
  status: string;
}

export interface CatalogueRecommendation {
  id: string;
  product_id: string | null;
  product_name: string | null;
  type: string;
  status: "pending" | "approved" | "rejected";
  risk_level: string;
  title: string;
  explanation: string;
  proposed_changes: Record<string, unknown>;
  evidence: Record<string, unknown>;
  source: string;
  created_at: string | null;
  reviewed_at: string | null;
  decision_reason: string | null;
}

export function useCatalogueAttributes(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "catalogue-attributes"],
    queryFn: () => api.get<CatalogueAttribute[]>(`/tenants/${tenantId}/catalogue/attributes`),
    enabled: Boolean(tenantId),
  });
}

export function useCreateCatalogueAttribute(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      key: string;
      label: string;
      value_type: CatalogueAttribute["value_type"];
      allowed_values?: unknown[];
      required?: boolean;
    }) => api.post<CatalogueAttribute>(`/tenants/${tenantId}/catalogue/attributes`, input),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "catalogue-attributes"],
      });
    },
  });
}

export function useCatalogueRecommendations(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "catalogue-recommendations"],
    queryFn: () =>
      api.get<CatalogueRecommendation[]>(`/tenants/${tenantId}/catalogue/recommendations`),
    enabled: Boolean(tenantId),
  });
}

export function useAnalyzeCatalogue(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input?: { product_id?: string }) =>
      api.post<{
        products_analyzed: number;
        signals_created: number;
        recommendations_created: number;
      }>(`/tenants/${tenantId}/catalogue/intelligence/analyze`, input ?? {}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "catalogue-recommendations"],
      });
    },
  });
}

export function useReviewCatalogueRecommendation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      recommendationId,
      decision,
      reason,
    }: {
      recommendationId: string;
      decision: "approve" | "reject";
      reason?: string;
    }) =>
      api.post<CatalogueRecommendation>(
        `/tenants/${tenantId}/catalogue/recommendations/${recommendationId}/${decision === "approve" ? "approve" : "reject"}`,
        decision === "reject" ? { reason } : reason ? { reason } : {},
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "catalogue-recommendations"],
      });
      await queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "products"] });
    },
  });
}

export function usePricingEstimate(tenantId: string | null | undefined, productCount?: number) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pricing-estimate", productCount ?? "current"],
    queryFn: async () => {
      const query = new URLSearchParams();
      if (productCount !== undefined) query.set("product_count", String(productCount));
      return pricingEstimateSchema.parse(
        await api.get<PricingEstimate>(`/catalogue-pricing/estimate?${query.toString()}`),
      );
    },
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function usePlatformPricing(enabled = true) {
  return useQuery({
    queryKey: ["platform", "catalogue-pricing"],
    queryFn: async () =>
      platformPricingSchema.parse(await api.get<PlatformPricing>("/platform/catalogue-pricing")),
    enabled,
    retry: false,
  });
}

export interface PricingPolicyInput {
  name?: string;
  pricing_model?: string;
  currency?: string;
  product_count_basis?: string;
  base_charge?: number;
  included_products?: number;
  scale_products?: number;
  max_charge?: number;
  tax_rate?: number;
  notes?: string | null;
}

export function useUpdatePricingPolicy() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: PricingPolicyInput) =>
      pricingPolicySchema.parse(await api.patch("/platform/catalogue-pricing", input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "catalogue-pricing"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants"] });
    },
  });
}

export function useGenerateCatalogueBarcodes(tenantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<{ generated: number; message: string }>(`/tenants/${tenantId}/catalogue/barcodes/generate`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "catalogue"] });
    },
  });
}

