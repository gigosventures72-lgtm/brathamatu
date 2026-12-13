import { z } from "zod";
import { api } from "./client";

export const tenantReferralSchema = z.object({
  uuid: z.string(),
  business_name: z.string().nullable(),
  slug: z.string().nullable(),
  status: z.string(),
  created_at: z.string().nullable(),
});

export const tenantReferralOverviewSchema = z.object({
  code: z.string(),
  share_url: z.string(),
  stats: z.object({
    total: z.number(),
    this_month: z.number(),
    signed_up: z.number(),
  }),
  referrals: z.array(tenantReferralSchema),
});

export type TenantReferral = z.infer<typeof tenantReferralSchema>;
export type TenantReferralOverview = z.infer<typeof tenantReferralOverviewSchema>;

export async function fetchTenantReferrals(tenantId: string): Promise<TenantReferralOverview> {
  return tenantReferralOverviewSchema.parse(await api.get(`/tenants/${tenantId}/referrals`));
}

export async function regenerateTenantReferralCode(
  tenantId: string,
): Promise<{ code: string; share_url: string }> {
  return z
    .object({ code: z.string(), share_url: z.string() })
    .parse(await api.post(`/tenants/${tenantId}/referrals/regenerate`));
}

export const publicReferralLookupSchema = z.union([
  z.object({ type: z.literal("agent"), name: z.string() }),
  z.object({ type: z.literal("tenant"), business_name: z.string() }),
]);

export type PublicReferralLookup = z.infer<typeof publicReferralLookupSchema>;

export function referralDisplayName(lookup: PublicReferralLookup | null | undefined): string | null {
  if (!lookup) return null;
  return lookup.type === "agent" ? lookup.name : lookup.business_name;
}

export async function lookupPublicReferral(code: string): Promise<PublicReferralLookup | null> {
  try {
    return publicReferralLookupSchema.parse(
      await api.get(`/public/referrals/${encodeURIComponent(code)}`),
    );
  } catch {
    return null;
  }
}
