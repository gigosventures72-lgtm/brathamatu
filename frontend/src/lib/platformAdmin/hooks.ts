import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  allocateDomain,
  blockDomain,
  createTaxonomyCategory,
  createTaxonomyVersion,
  fetchDomainReservations,
  fetchDomainSettings,
  fetchEmailLogs,
  fetchEmailSettings,
  fetchTaxonomies,
  fetchTenantDomains,
  publishTaxonomy,
  retryEmailLog,
  sendTestEmail,
  updateDomainSettings,
  updateEmailSettings,
  updateTaxonomyCategory,
  fetchPlatformUsers,
  fetchPlatformRoles,
  fetchPlatformReferrals,
  updatePlatformReferral,
  fetchPlatformCatalogueSetupRequests,
  platformCatalogueSetupAction,
  invitePlatformUser,
  assignPlatformRole,
  revokePlatformRole,
  fetchPlatformAgents,
  fetchPlatformAgent,
  createPlatformAgent,
  updatePlatformAgent,
  fetchPlatformAgentReferrals,
  updatePlatformAgentReferral,
  fetchPlatformAgentPayouts,
  updatePlatformAgentPayout,
} from "../api/platformAdmin";

const key = (...parts: unknown[]) => ["platform-admin", ...parts] as const;

export function useEmailSettings() {
  return useQuery({ queryKey: key("email-settings"), queryFn: fetchEmailSettings, retry: false });
}

export function useUpdateEmailSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Email settings saved" },
    mutationFn: updateEmailSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("email-settings") }),
  });
}

export function useSendTestEmail() {
  return useMutation({
    meta: { successMessage: "Test email sent" },
    mutationFn: sendTestEmail,
  });
}

export function useEmailLogs(page: number) {
  return useQuery({
    queryKey: key("email-logs", page),
    queryFn: () => fetchEmailLogs(page),
    retry: false,
  });
}

export function useRetryEmailLog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: retryEmailLog,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("email-logs") }),
  });
}

export function useTenantDomains(search: string, page: number) {
  return useQuery({
    queryKey: key("domains", search, page),
    queryFn: () => fetchTenantDomains(search || undefined, page),
    retry: false,
  });
}

export function useDomainReservations(status: string, page: number) {
  return useQuery({
    queryKey: key("domain-reservations", status, page),
    queryFn: () => fetchDomainReservations(status || undefined, page),
    retry: false,
  });
}

export function useDomainSettings() {
  return useQuery({ queryKey: key("domain-settings"), queryFn: fetchDomainSettings, retry: false });
}

export function useUpdateDomainSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateDomainSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("domain-settings") }),
  });
}

export function useAllocateDomain() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Domain allocated" },
    mutationFn: ({ tenantUuid, slug }: { tenantUuid: string; slug: string }) =>
      allocateDomain(tenantUuid, slug),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("domains") }),
  });
}

export function useBlockDomain() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ slug, reason }: { slug: string; reason?: string }) => blockDomain(slug, reason),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["platform-admin"] }),
  });
}

export function useTaxonomies() {
  return useQuery({ queryKey: key("taxonomies"), queryFn: fetchTaxonomies, retry: false });
}

export function useCreateTaxonomyVersion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createTaxonomyVersion,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("taxonomies") }),
  });
}

export function useCreateTaxonomyCategory(versionId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof createTaxonomyCategory>[1]) =>
      createTaxonomyCategory(versionId as number, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("taxonomies") }),
  });
}

export function useUpdateTaxonomyCategory(versionId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      categoryId,
      input,
    }: {
      categoryId: number;
      input: Parameters<typeof updateTaxonomyCategory>[2];
    }) => updateTaxonomyCategory(versionId as number, categoryId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("taxonomies") }),
  });
}

export function usePublishTaxonomy() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Taxonomy published" },
    mutationFn: publishTaxonomy,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("taxonomies") }),
  });
}

export function usePlatformUsers(search: string, page: number) {
  return useQuery({
    queryKey: key("platform-users", search, page),
    queryFn: () => fetchPlatformUsers(search || undefined, page),
    retry: false,
  });
}

export function usePlatformRoles() {
  return useQuery({ queryKey: key("platform-roles"), queryFn: fetchPlatformRoles, retry: false });
}

export function useInvitePlatformUser() {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Invitation sent" },
    mutationFn: invitePlatformUser,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("platform-users") }),
  });
}

export function useAssignPlatformRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, roleSlug }: { userId: string; roleSlug: string }) =>
      assignPlatformRole(userId, roleSlug),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("platform-users") }),
  });
}

export function useRevokePlatformRole() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, roleSlug }: { userId: string; roleSlug: string }) =>
      revokePlatformRole(userId, roleSlug),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("platform-users") }),
  });
}

export function usePlatformReferrals(params: { search?: string; status?: string; page?: number }) {
  return useQuery({
    queryKey: key("referrals", params),
    queryFn: () => fetchPlatformReferrals(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useUpdatePlatformReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ uuid, status }: { uuid: string; status: "signed_up" | "rewarded" | "voided" }) =>
      updatePlatformReferral(uuid, status),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("referrals") }),
  });
}

export function usePlatformCatalogueSetupRequests(params: {
  search?: string;
  status?: string;
  page?: number;
}) {
  return useQuery({
    queryKey: key("catalogue-setup-requests", params),
    queryFn: () => fetchPlatformCatalogueSetupRequests(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePlatformCatalogueSetupAction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      uuid,
      action,
      body,
    }: {
      uuid: string;
      action: "quote" | "reject" | "mark-paid" | "start" | "complete";
      body?: Record<string, unknown>;
    }) => platformCatalogueSetupAction(uuid, action, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("catalogue-setup-requests") }),
  });
}

export function usePlatformAgents(params: { search?: string; status?: string; page?: number }) {
  return useQuery({
    queryKey: key("agents", params),
    queryFn: () => fetchPlatformAgents(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePlatformAgent(uuid: string | null) {
  return useQuery({
    queryKey: key("agents", "detail", uuid),
    queryFn: () => fetchPlatformAgent(uuid as string),
    enabled: Boolean(uuid),
    retry: false,
  });
}

export function useCreatePlatformAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: createPlatformAgent,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("agents") }),
  });
}

export function useUpdatePlatformAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      uuid,
      body,
    }: {
      uuid: string;
      body: Parameters<typeof updatePlatformAgent>[1];
    }) => updatePlatformAgent(uuid, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("agents") }),
  });
}

export function usePlatformAgentReferrals(params: {
  search?: string;
  status?: string;
  page?: number;
}) {
  return useQuery({
    queryKey: key("agent-referrals", params),
    queryFn: () => fetchPlatformAgentReferrals(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useUpdatePlatformAgentReferral() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      uuid,
      action,
      amount,
    }: {
      uuid: string;
      action: "reward" | "void";
      amount?: number;
    }) => updatePlatformAgentReferral(uuid, action, amount),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key("agent-referrals") });
      queryClient.invalidateQueries({ queryKey: key("agents") });
    },
  });
}

export function usePlatformAgentPayouts(params: { search?: string; status?: string; page?: number }) {
  return useQuery({
    queryKey: key("agent-payouts", params),
    queryFn: () => fetchPlatformAgentPayouts(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useUpdatePlatformAgentPayout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      uuid,
      body,
    }: {
      uuid: string;
      body: Parameters<typeof updatePlatformAgentPayout>[1];
    }) => updatePlatformAgentPayout(uuid, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("agent-payouts") }),
  });
}
