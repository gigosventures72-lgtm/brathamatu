import { z } from "zod";
import { api } from "./client";

const qs = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
};

export const agentProfileSchema = z.object({
  uuid: z.string(),
  referral_code: z.string(),
  share_url: z.string(),
  status: z.string(),
  commission_type: z.string(),
  commission_value: z.number(),
  phone: z.string().nullable(),
  payout_method: z.string().nullable(),
  payout_account: z.string().nullable(),
});
export type AgentProfile = z.infer<typeof agentProfileSchema>;

export const agentStatsSchema = z.object({
  total_referrals: z.number(),
  rewarded_referrals: z.number(),
  earnings_approved: z.number(),
  earnings_paid: z.number(),
  earnings_void: z.number(),
  available_balance: z.number(),
  payouts_requested: z.number(),
});
export type AgentStats = z.infer<typeof agentStatsSchema>;

export const agentPayoutSchema = z.object({
  uuid: z.string(),
  amount: z.number(),
  status: z.string(),
  method: z.string().nullable(),
  account_details: z.string().nullable(),
  admin_notes: z.string().nullable(),
  processed_at: z.string().nullable(),
  created_at: z.string().nullable(),
});
export type AgentPayout = z.infer<typeof agentPayoutSchema>;

export const agentDashboardSchema = z.object({
  profile: agentProfileSchema,
  stats: agentStatsSchema,
  recent_payouts: z.array(agentPayoutSchema),
});
export type AgentDashboard = z.infer<typeof agentDashboardSchema>;

export async function fetchAgentDashboard(): Promise<AgentDashboard> {
  return agentDashboardSchema.parse(await api.get("/agent/dashboard"));
}

export const agentReferralRowSchema = z.object({
  uuid: z.string(),
  business_name: z.string().nullable(),
  slug: z.string().nullable(),
  tenant_status: z.string().nullable(),
  status: z.string(),
  earning_amount: z.number().nullable(),
  earning_status: z.string().nullable(),
  created_at: z.string().nullable(),
  rewarded_at: z.string().nullable(),
});
export type AgentReferralRow = z.infer<typeof agentReferralRowSchema>;

export interface AgentReferralPage {
  referrals: AgentReferralRow[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchAgentReferrals(params: {
  page?: number;
}): Promise<AgentReferralPage> {
  const { data, meta } = await api.getWithMeta<unknown>(`/agent/referrals${qs({ page: params.page })}`);
  const extra = meta as Record<string, unknown> | undefined;
  return {
    referrals: z.array(agentReferralRowSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export const agentEarningRowSchema = z.object({
  uuid: z.string(),
  business_name: z.string().nullable(),
  amount: z.number(),
  status: z.string(),
  payout_uuid: z.string().nullable(),
  payout_status: z.string().nullable(),
  created_at: z.string().nullable(),
});
export type AgentEarningRow = z.infer<typeof agentEarningRowSchema>;

export interface AgentEarningPage {
  earnings: AgentEarningRow[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchAgentEarnings(params: {
  status?: string;
  page?: number;
}): Promise<AgentEarningPage> {
  const { data, meta } = await api.getWithMeta<unknown>(
    `/agent/earnings${qs({ status: params.status, page: params.page })}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    earnings: z.array(agentEarningRowSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export interface AgentPayoutPage {
  payouts: AgentPayout[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchAgentPayouts(params: {
  page?: number;
}): Promise<AgentPayoutPage> {
  const { data, meta } = await api.getWithMeta<unknown>(`/agent/payouts${qs({ page: params.page })}`);
  const extra = meta as Record<string, unknown> | undefined;
  return {
    payouts: z.array(agentPayoutSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 20,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export function requestAgentPayout(): Promise<AgentPayout> {
  return api.post<AgentPayout>("/agent/payouts").then((data) => agentPayoutSchema.parse(data));
}

export function updateAgentProfile(body: {
  phone?: string | null;
  payout_method?: string | null;
  payout_account?: string | null;
}): Promise<AgentProfile> {
  return api
    .patch<AgentProfile>("/agent/profile", body)
    .then((data) => agentProfileSchema.parse(data));
}

export const agentRegisterSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(190),
  password: z.string().min(8),
  password_confirmation: z.string(),
  phone: z.string().max(32).optional(),
});
export type AgentRegisterInput = z.infer<typeof agentRegisterSchema>;
