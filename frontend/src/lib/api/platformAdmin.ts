import { z } from "zod";
import { api } from "./client";
import { catalogueSetupRequestSchema, type CatalogueSetupRequest } from "./catalogueSetup";

const paginatedSchema = <T extends z.ZodTypeAny>(row: T) =>
  z.object({
    data: z.array(row),
    current_page: z.number(),
    last_page: z.number(),
    total: z.number(),
  });

export const emailSettingsSchema = z.object({
  provider: z.string(),
  host: z.string().nullable().optional(),
  port: z.number().nullable().optional(),
  encryption: z.string().nullable().optional(),
  username: z.string().nullable().optional(),
  password_set: z.boolean(),
  from_address: z.string().nullable().optional(),
  from_name: z.string().nullable().optional(),
  reply_to_address: z.string().nullable().optional(),
  active: z.boolean(),
});
export type EmailSettings = z.infer<typeof emailSettingsSchema>;

export const emailDeliveryLogSchema = z.object({
  uuid: z.string(),
  recipient: z.string(),
  template: z.string(),
  status: z.string(),
  attempt_count: z.number(),
  failure_reason: z.string().nullable().optional(),
  provider_message_id: z.string().nullable().optional(),
  queued_at: z.string().nullable().optional(),
  accepted_at: z.string().nullable().optional(),
  delivered_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
});
export type EmailDeliveryLog = z.infer<typeof emailDeliveryLogSchema>;
export type EmailDeliveryLogPage = z.infer<
  ReturnType<typeof paginatedSchema<typeof emailDeliveryLogSchema>>
>;

export const tenantDomainSchema = z.object({
  uuid: z.string(),
  slug: z.string(),
  subdomain: z.string().nullable().optional(),
  custom_domain: z.string().nullable().optional(),
  status: z.string(),
  allocated_at: z.string().nullable().optional(),
  tenant: z.object({ uuid: z.string(), name: z.string() }).nullable().optional(),
});
export type TenantDomain = z.infer<typeof tenantDomainSchema>;

export const domainReservationSchema = z.object({
  uuid: z.string(),
  slug: z.string(),
  business_name: z.string(),
  owner_email: z.string().nullable().optional(),
  status: z.string(),
  expires_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
});
export type DomainReservation = z.infer<typeof domainReservationSchema>;

export const domainSettingsSchema = z.object({
  reservation_minutes: z.number(),
  verification_minutes: z.number(),
  invitation_days: z.number(),
});
export type DomainSettings = z.infer<typeof domainSettingsSchema>;

export const taxonomyCategorySchema = z.object({
  id: z.number(),
  stable_key: z.string(),
  slug: z.string(),
  parent_slug: z.string().nullable().optional(),
  name: z.string(),
  description: z.string().nullable().optional(),
  status: z.string(),
  icon: z.string().nullable().optional(),
  risk_classification: z.string().nullable().optional(),
  sort_order: z.number(),
});
export type TaxonomyCategory = z.infer<typeof taxonomyCategorySchema>;

export const taxonomyVersionSchema = z.object({
  id: z.number(),
  version: z.string(),
  status: z.string(),
  published_at: z.string().nullable().optional(),
  categories_count: z.number().optional(),
  categories: z.array(taxonomyCategorySchema).default([]),
});
export type TaxonomyVersion = z.infer<typeof taxonomyVersionSchema>;

function qs(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}

export function fetchEmailSettings(): Promise<EmailSettings> {
  return api
    .get<EmailSettings>("/platform/email/settings")
    .then((data) => emailSettingsSchema.parse(data));
}

export function updateEmailSettings(input: {
  provider: string;
  host?: string | null;
  port?: number | null;
  encryption?: string | null;
  username?: string | null;
  password?: string | null;
  from_address: string;
  from_name: string;
  reply_to_address?: string | null;
}): Promise<EmailSettings> {
  return api
    .post<EmailSettings>("/platform/email/settings", input)
    .then((data) => emailSettingsSchema.parse(data));
}

export function sendTestEmail(recipient: string): Promise<{ status: string; delivery_id: string }> {
  return api.post("/platform/email/test", { recipient });
}

export function fetchEmailLogs(page = 1): Promise<EmailDeliveryLogPage> {
  return api
    .get<EmailDeliveryLogPage>(`/platform/email/logs${qs({ page, per_page: 50 })}`)
    .then((data) => paginatedSchema(emailDeliveryLogSchema).parse(data));
}

export function retryEmailLog(uuid: string): Promise<{ status: string; delivery_id: string }> {
  return api.post(`/platform/email/logs/${uuid}/retry`, {});
}

export function fetchTenantDomains(
  search?: string,
  page = 1,
): Promise<z.infer<ReturnType<typeof paginatedSchema<typeof tenantDomainSchema>>>> {
  return api
    .get(`/platform/domains${qs({ search, page, per_page: 50 })}`)
    .then((data) => paginatedSchema(tenantDomainSchema).parse(data));
}

export function fetchDomainReservations(
  status?: string,
  page = 1,
): Promise<z.infer<ReturnType<typeof paginatedSchema<typeof domainReservationSchema>>>> {
  return api
    .get(`/platform/domains/reservations${qs({ status, page, per_page: 50 })}`)
    .then((data) => paginatedSchema(domainReservationSchema).parse(data));
}

export function fetchDomainSettings(): Promise<DomainSettings> {
  return api
    .get<DomainSettings>("/platform/domains/settings")
    .then((data) => domainSettingsSchema.parse(data));
}

export function updateDomainSettings(input: Partial<DomainSettings>): Promise<DomainSettings> {
  return api
    .post<DomainSettings>("/platform/domains/settings", input)
    .then((data) => domainSettingsSchema.parse(data));
}

export function allocateDomain(
  tenantUuid: string,
  slug: string,
): Promise<{ slug: string; subdomain: string }> {
  return api.post("/platform/domains/allocate", { tenant_uuid: tenantUuid, slug });
}

export function blockDomain(
  slug: string,
  reason?: string,
): Promise<{ blocked: boolean; slug: string }> {
  return api.post("/platform/domains/block", { slug, reason });
}

export function fetchTaxonomies(): Promise<TaxonomyVersion[]> {
  return api
    .get<TaxonomyVersion[]>("/platform/industry-taxonomies")
    .then((data) => z.array(taxonomyVersionSchema).parse(data));
}

export function createTaxonomyVersion(version: string): Promise<TaxonomyVersion> {
  return api.post<TaxonomyVersion>("/platform/industry-taxonomies", { version });
}

export function createTaxonomyCategory(
  versionId: number,
  input: {
    stable_key: string;
    slug: string;
    parent_slug?: string | null;
    name: string;
    description?: string | null;
    status?: string;
    sort_order?: number;
    risk_classification?: string;
  },
): Promise<TaxonomyCategory> {
  return api
    .post<TaxonomyCategory>(`/platform/industry-taxonomies/${versionId}/categories`, input)
    .then((data) => taxonomyCategorySchema.parse(data));
}

export function updateTaxonomyCategory(
  versionId: number,
  categoryId: number,
  input: Partial<{
    stable_key: string;
    slug: string;
    parent_slug: string | null;
    name: string;
    description: string | null;
    status: string;
    sort_order: number;
    risk_classification: string;
  }>,
): Promise<TaxonomyCategory> {
  return api
    .patch<TaxonomyCategory>(
      `/platform/industry-taxonomies/${versionId}/categories/${categoryId}`,
      input,
    )
    .then((data) => taxonomyCategorySchema.parse(data));
}

export function publishTaxonomy(versionId: number): Promise<TaxonomyVersion> {
  return api.post<TaxonomyVersion>(`/platform/industry-taxonomies/${versionId}/publish`, {});
}

export const platformUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  email_verified: z.boolean(),
  must_change_password: z.boolean(),
  tenant_memberships: z.number(),
  roles: z.array(z.object({ slug: z.string(), name: z.string() })),
  created_at: z.string().nullable().optional(),
});
export type PlatformUser = z.infer<typeof platformUserSchema>;
export type PlatformUserPage = z.infer<
  ReturnType<typeof paginatedSchema<typeof platformUserSchema>>
>;

export const platformRoleSchema = z.object({
  slug: z.string(),
  name: z.string(),
  permissions_count: z.number(),
});
export type PlatformRole = z.infer<typeof platformRoleSchema>;

export function fetchPlatformUsers(search?: string, page = 1): Promise<PlatformUserPage> {
  return api
    .get(`/platform/users${qs({ search, page, per_page: 50 })}`)
    .then((data) => paginatedSchema(platformUserSchema).parse(data));
}

export function fetchPlatformRoles(): Promise<PlatformRole[]> {
  return api.get("/platform/roles").then((data) => z.array(platformRoleSchema).parse(data));
}

export function invitePlatformUser(input: {
  name: string;
  email: string;
  role_slug: string;
}): Promise<PlatformUser> {
  return api.post("/platform/users", input).then((data) => platformUserSchema.parse(data));
}

export function assignPlatformRole(userId: string, roleSlug: string): Promise<PlatformUser> {
  return api
    .post(`/platform/users/${userId}/roles`, { role_slug: roleSlug })
    .then((data) => platformUserSchema.parse(data));
}

export function revokePlatformRole(userId: string, roleSlug: string): Promise<PlatformUser> {
  return api
    .delete(`/platform/users/${userId}/roles/${roleSlug}`)
    .then((data) => platformUserSchema.parse(data));
}

export const platformReferralTenantSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
  slug: z.string().nullable(),
});

export const platformReferralSchema = z.object({
  uuid: z.string(),
  referral_code: z.string(),
  status: z.string(),
  created_at: z.string().nullable(),
  referrer: platformReferralTenantSchema.nullable(),
  referred: platformReferralTenantSchema.nullable(),
});
export type PlatformReferral = z.infer<typeof platformReferralSchema>;

export const platformReferralStatsSchema = z.object({
  total: z.number(),
  signed_up: z.number(),
  rewarded: z.number(),
  voided: z.number(),
  this_month: z.number(),
});
export type PlatformReferralStats = z.infer<typeof platformReferralStatsSchema>;

export interface PlatformReferralPage {
  referrals: PlatformReferral[];
  stats: PlatformReferralStats;
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPlatformReferrals(params: {
  search?: string;
  status?: string;
  page?: number;
}): Promise<PlatformReferralPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/platform/referrals${qs({ search: params.search, status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    referrals: z.array(platformReferralSchema).parse(data),
    stats: platformReferralStatsSchema.parse(extra?.stats ?? {}),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function updatePlatformReferral(
  uuid: string,
  status: "signed_up" | "rewarded" | "voided",
): Promise<{ uuid: string; status: string }> {
  return api
    .patch<{ uuid: string; status: string }>(`/platform/referrals/${uuid}`, { status })
    .then((data) => z.object({ uuid: z.string(), status: z.string() }).parse(data));
}

export interface PlatformCatalogueSetupRequestPage {
  requests: CatalogueSetupRequest[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPlatformCatalogueSetupRequests(params: {
  search?: string;
  status?: string;
  page?: number;
}): Promise<PlatformCatalogueSetupRequestPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/platform/catalogue-setup-requests${qs({ search: params.search, status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    requests: z.array(catalogueSetupRequestSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function platformCatalogueSetupAction(
  uuid: string,
  action: "quote" | "reject" | "mark-paid" | "start" | "complete",
  body?: Record<string, unknown>,
): Promise<CatalogueSetupRequest> {
  return api
    .post<unknown>(`/platform/catalogue-setup-requests/${uuid}/${action}`, body)
    .then((data) => catalogueSetupRequestSchema.parse(data));
}

/* ------------------------------------------------------------------ */
/* Referral agents                                                     */
/* ------------------------------------------------------------------ */

export const platformAgentSchema = z.object({
  uuid: z.string(),
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
  referral_code: z.string(),
  status: z.string(),
  commission_type: z.string(),
  commission_value: z.number(),
  phone: z.string().nullable(),
  payout_method: z.string().nullable(),
  payout_account: z.string().nullable(),
  notes: z.string().nullable(),
  referrals_count: z.number(),
  earnings_total: z.number(),
  created_at: z.string().nullable(),
});
export type PlatformAgent = z.infer<typeof platformAgentSchema>;

export const platformAgentStatsSchema = z.object({
  total: z.number(),
  active: z.number(),
  pending: z.number(),
  suspended: z.number(),
  referrals: z.number(),
  rewarded: z.number(),
  earnings_payable: z.number(),
  payouts_requested: z.number(),
});
export type PlatformAgentStats = z.infer<typeof platformAgentStatsSchema>;

export interface PlatformAgentPage {
  agents: PlatformAgent[];
  stats: PlatformAgentStats;
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPlatformAgents(params: {
  search?: string;
  status?: string;
  page?: number;
}): Promise<PlatformAgentPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/platform/agents${qs({ search: params.search, status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    agents: z.array(platformAgentSchema).parse(data),
    stats: platformAgentStatsSchema.parse(extra?.stats ?? {}),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function createPlatformAgent(body: {
  name: string;
  email: string;
  password: string;
  password_confirmation: string;
  phone?: string;
  commission_type?: "flat" | "percent";
  commission_value?: number;
  notes?: string;
}): Promise<PlatformAgent> {
  return api
    .post<unknown>("/platform/agents", body)
    .then((data) => platformAgentSchema.parse(data));
}

export const platformAgentDetailSchema = z.object({
  profile: platformAgentSchema,
  share_url: z.string(),
  referrals: z.array(
    z.object({
      uuid: z.string(),
      business_name: z.string().nullable(),
      slug: z.string().nullable(),
      tenant_status: z.string().nullable(),
      status: z.string(),
      referral_code: z.string(),
      earning_amount: z.number().nullable(),
      earning_status: z.string().nullable(),
      created_at: z.string().nullable(),
    }),
  ),
  earnings: z.array(
    z.object({
      uuid: z.string(),
      business_name: z.string().nullable(),
      amount: z.number(),
      status: z.string(),
      payout_uuid: z.string().nullable(),
      created_at: z.string().nullable(),
    }),
  ),
  payouts: z.array(
    z.object({
      uuid: z.string(),
      amount: z.number(),
      status: z.string(),
      method: z.string().nullable(),
      account_details: z.string().nullable(),
      admin_notes: z.string().nullable(),
      processed_at: z.string().nullable(),
      created_at: z.string().nullable(),
    }),
  ),
});
export type PlatformAgentDetail = z.infer<typeof platformAgentDetailSchema>;

export async function fetchPlatformAgent(uuid: string): Promise<PlatformAgentDetail> {
  return platformAgentDetailSchema.parse(await api.get(`/platform/agents/${uuid}`));
}

export function updatePlatformAgent(
  uuid: string,
  body: {
    status?: "pending" | "active" | "suspended";
    commission_type?: "flat" | "percent";
    commission_value?: number;
    phone?: string | null;
    payout_method?: string | null;
    payout_account?: string | null;
    notes?: string | null;
  },
): Promise<PlatformAgent> {
  return api
    .patch<unknown>(`/platform/agents/${uuid}`, body)
    .then((data) => platformAgentSchema.parse(data));
}

export const platformAgentReferralSchema = z.object({
  uuid: z.string(),
  referral_code: z.string(),
  status: z.string(),
  agent: z.object({ uuid: z.string(), name: z.string().nullable(), email: z.string().nullable() }).nullable(),
  tenant: z
    .object({ id: z.string(), name: z.string(), slug: z.string().nullable(), status: z.string().nullable() })
    .nullable(),
  earning_amount: z.number().nullable(),
  earning_status: z.string().nullable(),
  created_at: z.string().nullable(),
});
export type PlatformAgentReferral = z.infer<typeof platformAgentReferralSchema>;

export interface PlatformAgentReferralPage {
  referrals: PlatformAgentReferral[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPlatformAgentReferrals(params: {
  search?: string;
  status?: string;
  page?: number;
}): Promise<PlatformAgentReferralPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/platform/agent-referrals${qs({ search: params.search, status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    referrals: z.array(platformAgentReferralSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function updatePlatformAgentReferral(
  uuid: string,
  action: "reward" | "void",
  amount?: number,
): Promise<{ uuid: string; status: string; earning: { uuid: string; amount: number; status: string } | null }> {
  return api
    .patch<unknown>(`/platform/agent-referrals/${uuid}`, { action, ...(amount !== undefined ? { amount } : {}) })
    .then((data) =>
      z
        .object({
          uuid: z.string(),
          status: z.string(),
          earning: z.object({ uuid: z.string(), amount: z.number(), status: z.string() }).nullable(),
        })
        .parse(data),
    );
}

export const platformAgentPayoutSchema = z.object({
  uuid: z.string(),
  amount: z.number(),
  status: z.string(),
  method: z.string().nullable(),
  account_details: z.string().nullable(),
  admin_notes: z.string().nullable(),
  processed_at: z.string().nullable(),
  created_at: z.string().nullable(),
  agent: z
    .object({ uuid: z.string(), name: z.string().nullable(), email: z.string().nullable(), referral_code: z.string() })
    .nullable(),
  earnings_count: z.number().optional(),
  processed_by: z.number().nullable().optional(),
});
export type PlatformAgentPayout = z.infer<typeof platformAgentPayoutSchema>;

export interface PlatformAgentPayoutPage {
  payouts: PlatformAgentPayout[];
  stats: { requested: number; approved: number; paid: number; rejected: number };
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPlatformAgentPayouts(params: {
  search?: string;
  status?: string;
  page?: number;
}): Promise<PlatformAgentPayoutPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/platform/agent-payouts${qs({ search: params.search, status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    payouts: z.array(platformAgentPayoutSchema).parse(data),
    stats: z
      .object({ requested: z.number(), approved: z.number(), paid: z.number(), rejected: z.number() })
      .parse(extra?.stats ?? {}),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function updatePlatformAgentPayout(
  uuid: string,
  body: { status: "approved" | "rejected" | "paid"; admin_notes?: string; method?: string; account_details?: string },
): Promise<PlatformAgentPayout> {
  return api
    .patch<unknown>(`/platform/agent-payouts/${uuid}`, body)
    .then((data) => platformAgentPayoutSchema.parse(data));
}
