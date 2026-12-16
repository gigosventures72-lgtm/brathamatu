import { z } from "zod";
import { api } from "./client";

const nullableString = z.string().nullable().optional();

export const marketplaceTenantRefSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: nullableString,
});
export type MarketplaceTenantRef = z.infer<typeof marketplaceTenantRefSchema>;

export const marketplaceEnrollmentSchema = z.object({
  id: z.string(),
  tenant_id: nullableString,
  tenant_name: nullableString,
  status: z.string(),
  message: nullableString,
  decision_reason: nullableString,
  reviewed_by: nullableString,
  reviewed_at: nullableString,
  created_at: nullableString,
});
export type MarketplaceEnrollment = z.infer<typeof marketplaceEnrollmentSchema>;

export const marketplaceListingSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: nullableString,
  image_url: nullableString,
  price: z.number(),
  currency: z.string(),
  stock_quantity: z.number().nullable().optional(),
  status: z.string(),
  is_featured: z.boolean(),
  purchasable: z.boolean().optional(),
  tenant: marketplaceTenantRefSchema.nullable().optional(),
  product: z.object({ id: nullableString, name: z.string() }).nullable().optional(),
  variant: z
    .object({ id: z.string(), name: nullableString, sku: nullableString })
    .nullable()
    .optional(),
  advertisement_fee: z.number().optional(),
  fee_currency: z.string().optional(),
  payment_status: z.string().optional(),
  payment_reference: nullableString,
  payment_claimed_at: nullableString,
  decision_reason: nullableString,
  reviewed_by: nullableString,
  reviewed_at: nullableString,
  orders_count: z.number().optional(),
  created_at: nullableString,
});
export type MarketplaceListing = z.infer<typeof marketplaceListingSchema>;

export const marketplaceZoneSchema = z.object({
  id: z.string(),
  name: z.string(),
  coverage: nullableString,
  fee: z.number(),
  currency: z.string(),
  active: z.boolean(),
});
export type MarketplaceZone = z.infer<typeof marketplaceZoneSchema>;

export const marketplaceDelivererSchema = z.object({
  id: z.string(),
  name: z.string(),
  phone: nullableString,
  email: nullableString,
  notes: nullableString,
  active: z.boolean(),
});
export type MarketplaceDeliverer = z.infer<typeof marketplaceDelivererSchema>;

export const marketplaceOrderSchema = z.object({
  id: z.string(),
  reference: z.string(),
  status: z.string(),
  quantity: z.number(),
  unit_price: z.number(),
  delivery_fee: z.number(),
  total_amount: z.number(),
  currency: z.string(),
  buyer_note: nullableString,
  seller_note: nullableString,
  created_at: nullableString,
  listing: z
    .object({
      id: z.string(),
      title: z.string(),
      price: z.number(),
      currency: z.string(),
      tenant: marketplaceTenantRefSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  tenant: marketplaceTenantRefSchema.nullable().optional(),
  buyer: z.object({ id: nullableString, name: z.string() }).nullable().optional(),
  buyer_tenant: marketplaceTenantRefSchema.nullable().optional(),
  delivery_zone: marketplaceZoneSchema.nullable().optional(),
  deliverer: marketplaceDelivererSchema.nullable().optional(),
});
export type MarketplaceOrder = z.infer<typeof marketplaceOrderSchema>;

const paginationSchema = z
  .object({
    current_page: z.number(),
    per_page: z.number(),
    total: z.number(),
    last_page: z.number(),
  })
  .optional();

export const marketplaceListingsResultSchema = z.object({
  listings: z.array(marketplaceListingSchema).default([]),
  pagination: paginationSchema,
});
export type MarketplaceListingsResult = z.infer<typeof marketplaceListingsResultSchema>;

export const marketplaceListingDetailSchema = marketplaceListingSchema.extend({
  delivery_zones: z.array(marketplaceZoneSchema).default([]),
});
export type MarketplaceListingDetail = z.infer<typeof marketplaceListingDetailSchema>;

export const marketplaceOrdersResultSchema = z.object({
  orders: z.array(marketplaceOrderSchema).default([]),
  pagination: paginationSchema,
});
export type MarketplaceOrdersResult = z.infer<typeof marketplaceOrdersResultSchema>;

export const marketplaceSellerStatusSchema = z.object({
  enrollment: marketplaceEnrollmentSchema.nullable(),
  active: z.boolean(),
  zones_count: z.number(),
  deliverers_count: z.number(),
  listings_count: z.number(),
  open_orders_count: z.number(),
});
export type MarketplaceSellerStatus = z.infer<typeof marketplaceSellerStatusSchema>;

export const marketplaceSellerListingsResultSchema = z.object({
  listings: z.array(marketplaceListingSchema).default([]),
  counts: z
    .object({
      total: z.number().optional(),
      active: z.number().optional(),
      pending_payment: z.number().optional(),
      pending_review: z.number().optional(),
    })
    .partial()
    .optional(),
  pagination: paginationSchema,
});
export type MarketplaceSellerListingsResult = z.infer<typeof marketplaceSellerListingsResultSchema>;

export const marketplaceSellerOrdersResultSchema = z.object({
  orders: z.array(marketplaceOrderSchema).default([]),
  counts: z
    .object({ total: z.number().optional(), open: z.number().optional() })
    .partial()
    .optional(),
  pagination: paginationSchema,
});
export type MarketplaceSellerOrdersResult = z.infer<typeof marketplaceSellerOrdersResultSchema>;

export const marketplaceDeliverySetupSchema = z.object({
  zones: z.array(marketplaceZoneSchema).default([]),
  deliverers: z.array(marketplaceDelivererSchema).default([]),
});
export type MarketplaceDeliverySetup = z.infer<typeof marketplaceDeliverySetupSchema>;

export const platformMarketplaceEnrollmentsSchema = z.object({
  enrollments: z.array(marketplaceEnrollmentSchema).default([]),
  counts: z
    .object({ pending: z.number().optional(), active: z.number().optional() })
    .partial()
    .optional(),
  pagination: paginationSchema,
});
export type PlatformMarketplaceEnrollments = z.infer<typeof platformMarketplaceEnrollmentsSchema>;

export const platformMarketplaceListingsSchema = z.object({
  listings: z.array(marketplaceListingSchema).default([]),
  counts: z
    .object({
      pending_review: z.number().optional(),
      pending_payment: z.number().optional(),
      active: z.number().optional(),
    })
    .partial()
    .optional(),
  pagination: paginationSchema,
});
export type PlatformMarketplaceListings = z.infer<typeof platformMarketplaceListingsSchema>;

// ------------------------------------------------------------------
// Buyer endpoints (any authenticated user)
// ------------------------------------------------------------------

export async function fetchMarketplaceListings(
  filters: {
    search?: string;
    tenant_id?: string;
    featured?: boolean;
    page?: number;
  } = {},
): Promise<MarketplaceListingsResult> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.tenant_id) params.set("tenant_id", filters.tenant_id);
  if (filters.featured) params.set("featured", "1");
  if (filters.page) params.set("page", String(filters.page));
  const query = params.toString();
  return marketplaceListingsResultSchema.parse(
    await api.get<unknown>(`/marketplace/listings${query ? `?${query}` : ""}`),
  );
}

export async function fetchMarketplaceListing(id: string): Promise<MarketplaceListingDetail> {
  return marketplaceListingDetailSchema.parse(
    await api.get<unknown>(`/marketplace/listings/${id}`),
  );
}

export async function placeMarketplaceOrder(
  listingId: string,
  input: { quantity: number; delivery_zone_id?: string; buyer_note?: string },
): Promise<MarketplaceOrder> {
  return marketplaceOrderSchema.parse(
    await api.post<unknown>(`/marketplace/listings/${listingId}/orders`, input),
  );
}

export async function fetchMyMarketplaceOrders(): Promise<MarketplaceOrdersResult> {
  return marketplaceOrdersResultSchema.parse(await api.get<unknown>("/marketplace/orders"));
}

// ------------------------------------------------------------------
// Tenant seller endpoints
// ------------------------------------------------------------------

export async function fetchMarketplaceSellerStatus(
  tenantId: string,
): Promise<MarketplaceSellerStatus> {
  return marketplaceSellerStatusSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/marketplace/status`),
  );
}

export async function requestMarketplaceActivation(
  tenantId: string,
  message?: string,
): Promise<MarketplaceEnrollment> {
  return marketplaceEnrollmentSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/marketplace/enroll`, { message }),
  );
}

export async function fetchSellerListings(
  tenantId: string,
  filters: { status?: string; page?: number } = {},
): Promise<MarketplaceSellerListingsResult> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.page) params.set("page", String(filters.page));
  const query = params.toString();
  return marketplaceSellerListingsResultSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/marketplace/listings${query ? `?${query}` : ""}`),
  );
}

export interface MarketplaceListingInput {
  variant_id?: string;
  title: string;
  description?: string;
  image_url?: string;
  price: number;
  currency?: string;
  stock_quantity?: number | null;
  advertisement_fee?: number;
  fee_currency?: string;
}

export async function createMarketplaceListing(
  tenantId: string,
  input: MarketplaceListingInput,
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/marketplace/listings`, input),
  );
}

export async function updateMarketplaceListing(
  tenantId: string,
  listingId: string,
  input: Partial<MarketplaceListingInput>,
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/marketplace/listings/${listingId}`, input),
  );
}

export async function withdrawMarketplaceListing(
  tenantId: string,
  listingId: string,
): Promise<void> {
  await api.delete(`/tenants/${tenantId}/marketplace/listings/${listingId}`);
}

export async function claimMarketplaceListingPayment(
  tenantId: string,
  listingId: string,
  paymentReference: string,
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/marketplace/listings/${listingId}/payment`, {
      payment_reference: paymentReference,
    }),
  );
}

export async function fetchSellerMarketplaceOrders(
  tenantId: string,
  filters: { status?: string; page?: number } = {},
): Promise<MarketplaceSellerOrdersResult> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.page) params.set("page", String(filters.page));
  const query = params.toString();
  return marketplaceSellerOrdersResultSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/marketplace/orders${query ? `?${query}` : ""}`),
  );
}

export async function updateSellerMarketplaceOrder(
  tenantId: string,
  orderId: string,
  input: { status?: string; deliverer_id?: string | null; seller_note?: string },
): Promise<MarketplaceOrder> {
  return marketplaceOrderSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/marketplace/orders/${orderId}`, input),
  );
}

export async function fetchMarketplaceDeliverySetup(
  tenantId: string,
): Promise<MarketplaceDeliverySetup> {
  return marketplaceDeliverySetupSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/marketplace/delivery-setup`),
  );
}

export async function createDeliveryZone(
  tenantId: string,
  input: { name: string; coverage?: string; fee?: number; currency?: string; active?: boolean },
): Promise<MarketplaceZone> {
  return marketplaceZoneSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/marketplace/delivery-zones`, input),
  );
}

export async function updateDeliveryZone(
  tenantId: string,
  zoneId: string,
  input: Partial<{
    name: string;
    coverage: string | null;
    fee: number;
    currency: string;
    active: boolean;
  }>,
): Promise<MarketplaceZone> {
  return marketplaceZoneSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/marketplace/delivery-zones/${zoneId}`, input),
  );
}

export async function deleteDeliveryZone(tenantId: string, zoneId: string): Promise<void> {
  await api.delete(`/tenants/${tenantId}/marketplace/delivery-zones/${zoneId}`);
}

export async function createDeliverer(
  tenantId: string,
  input: { name: string; phone?: string; email?: string; notes?: string; active?: boolean },
): Promise<MarketplaceDeliverer> {
  return marketplaceDelivererSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/marketplace/deliverers`, input),
  );
}

export async function updateDeliverer(
  tenantId: string,
  delivererId: string,
  input: Partial<{
    name: string;
    phone: string | null;
    email: string | null;
    notes: string | null;
    active: boolean;
  }>,
): Promise<MarketplaceDeliverer> {
  return marketplaceDelivererSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/marketplace/deliverers/${delivererId}`, input),
  );
}

export async function deleteDeliverer(tenantId: string, delivererId: string): Promise<void> {
  await api.delete(`/tenants/${tenantId}/marketplace/deliverers/${delivererId}`);
}

// ------------------------------------------------------------------
// Platform admin endpoints
// ------------------------------------------------------------------

export async function fetchPlatformMarketplaceEnrollments(
  filters: {
    status?: string;
  } = {},
): Promise<PlatformMarketplaceEnrollments> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  const query = params.toString();
  return platformMarketplaceEnrollmentsSchema.parse(
    await api.get<unknown>(`/platform/marketplace/enrollments${query ? `?${query}` : ""}`),
  );
}

export async function reviewMarketplaceEnrollment(
  enrollmentId: string,
  input: { decision: "approve" | "reject"; reason?: string },
): Promise<MarketplaceEnrollment> {
  return marketplaceEnrollmentSchema.parse(
    await api.post<unknown>(`/platform/marketplace/enrollments/${enrollmentId}/review`, input),
  );
}

export async function fetchPlatformMarketplaceListings(
  filters: {
    status?: string;
  } = {},
): Promise<PlatformMarketplaceListings> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  const query = params.toString();
  return platformMarketplaceListingsSchema.parse(
    await api.get<unknown>(`/platform/marketplace/listings${query ? `?${query}` : ""}`),
  );
}

export async function reviewMarketplaceListing(
  listingId: string,
  input: { decision: "approve" | "reject"; reason?: string; featured?: boolean },
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.post<unknown>(`/platform/marketplace/listings/${listingId}/review`, input),
  );
}

export async function featureMarketplaceListing(
  listingId: string,
  featured: boolean,
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.post<unknown>(`/platform/marketplace/listings/${listingId}/feature`, { featured }),
  );
}

export async function suspendMarketplaceListing(
  listingId: string,
  suspend: boolean,
  reason?: string,
): Promise<MarketplaceListing> {
  return marketplaceListingSchema.parse(
    await api.post<unknown>(`/platform/marketplace/listings/${listingId}/suspend`, {
      suspend,
      reason,
    }),
  );
}
