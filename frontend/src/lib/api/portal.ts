import { z } from "zod";
import { api } from "./client";
import {
  posCustomerPaymentSchema,
  posCustomerSchema,
  posCustomerStatementSchema,
  posPurchaseSchema,
  posSaleSchema,
} from "./pos";

const nullableString = z.string().nullable().optional();

export const portalInviteSchema = z.object({
  email: z.string(),
  temporary_password: nullableString,
  user_name: z.string(),
  portal_user_id: z.string(),
  created: z.boolean(),
});
export type PortalInvite = z.infer<typeof portalInviteSchema>;

export const portalProductVariantSchema = z.object({
  id: z.string(),
  name: z.string(),
  sku: nullableString,
  base_unit: nullableString,
  selling_price: z.number().nullable(),
  below_cost: z.boolean().optional(),
});
export type PortalProductVariant = z.infer<typeof portalProductVariantSchema>;

export const portalProductSchema = z.object({
  id: z.string(),
  name: z.string(),
  image_url: nullableString,
  brand: nullableString,
  category: z
    .union([z.string(), z.object({ id: z.string(), name: z.string() })])
    .nullable()
    .optional(),
  description: nullableString,
  base_unit: nullableString,
  variants: z.array(portalProductVariantSchema).default([]),
});
export type PortalProduct = z.infer<typeof portalProductSchema>;

export const portalProductsSchema = z.object({
  products: z.array(portalProductSchema).default([]),
  pagination: z
    .object({
      current_page: z.number(),
      per_page: z.number(),
      total: z.number(),
      last_page: z.number(),
    })
    .partial()
    .optional(),
});
export type PortalProducts = z.infer<typeof portalProductsSchema>;

const portalPurchaseSchema = posPurchaseSchema;

export const portalCustomerStatsSchema = z.object({
  balance: z.number(),
  credit_limit: z.number().nullable(),
  available_credit: z.number().nullable(),
  overdue_balance: z.number(),
  overdue_sales: z.number(),
  open_sales: z.number(),
  total_sales: z.number(),
  lifetime_total: z.number(),
  amount_collected: z.number(),
  oldest_unpaid_at: nullableString,
});
export type PortalCustomerStats = z.infer<typeof portalCustomerStatsSchema>;

export const portalCustomerOverviewSchema = z.object({
  type: z.literal("customer"),
  tenant: z.object({ id: z.string(), name: z.string() }),
  customer: posCustomerSchema,
  stats: portalCustomerStatsSchema,
  sales: z.array(posSaleSchema).default([]),
  payments: z.array(posCustomerPaymentSchema).default([]),
});
export type PortalCustomerOverview = z.infer<typeof portalCustomerOverviewSchema>;

export const portalSupplierOverviewSchema = z.object({
  type: z.literal("supplier"),
  tenant: z.object({ id: z.string(), name: z.string() }),
  supplier: z.object({
    id: z.string(),
    name: z.string(),
    contact_person: nullableString,
    phone: nullableString,
    email: nullableString,
    address: nullableString,
    tax_pin: nullableString,
  }),
  stats: z.object({
    total_purchases: z.number(),
    open_orders: z.number(),
    lifetime_total: z.number(),
    last_order_at: nullableString,
  }),
  purchases: z.array(portalPurchaseSchema).default([]),
});
export type PortalSupplierOverview = z.infer<typeof portalSupplierOverviewSchema>;

export const portalOverviewSchema = z.discriminatedUnion("type", [
  portalCustomerOverviewSchema,
  portalSupplierOverviewSchema,
]);
export type PortalOverview = z.infer<typeof portalOverviewSchema>;

export const portalOrderRequestResultSchema = z.object({
  received: z.boolean(),
  items: z.number(),
});
export type PortalOrderRequestResult = z.infer<typeof portalOrderRequestResultSchema>;

const portalReceiptItemSchema = z.object({
  name: z.string(),
  sku: nullableString,
  quantity: z.number(),
  unit: nullableString,
  unit_price: z.number(),
  line_total: z.number(),
});
export type PortalReceiptItem = z.infer<typeof portalReceiptItemSchema>;

const portalReceiptPaymentSchema = z.object({
  method: z.string(),
  amount: z.number(),
  reference: nullableString,
  date: nullableString,
});
export type PortalReceiptPayment = z.infer<typeof portalReceiptPaymentSchema>;

const portalReceiptReturnSchema = z.object({
  reference: z.string(),
  total: z.number(),
  date: nullableString,
});
export type PortalReceiptReturn = z.infer<typeof portalReceiptReturnSchema>;

export const portalReceiptSchema = z.object({
  kind: z.string(),
  id: z.string(),
  reference: z.string(),
  order_reference: nullableString,
  date: nullableString,
  status: z.string(),
  description: z.string(),
  total: z.number(),
  subtotal: z.number().optional(),
  tax: z.number().optional(),
  currency: z.string(),
  notes: nullableString,
  items: z.array(portalReceiptItemSchema).default([]),
  payments: z.array(portalReceiptPaymentSchema).default([]),
  returns: z.array(portalReceiptReturnSchema).default([]),
});
export type PortalReceipt = z.infer<typeof portalReceiptSchema>;

export const portalReceiptsSchema = z.object({
  type: z.enum(["customer", "supplier"]),
  tenant: z.object({ id: z.string(), name: z.string() }),
  subject: z.object({ id: z.string(), name: z.string() }),
  receipts: z.array(portalReceiptSchema).default([]),
});
export type PortalReceipts = z.infer<typeof portalReceiptsSchema>;

export async function grantCustomerPortalAccess(
  tenantId: string,
  customerId: string,
  email?: string,
): Promise<PortalInvite> {
  return portalInviteSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/customers/${customerId}/portal-access`, {
      email: email || undefined,
    }),
  );
}

export async function revokeCustomerPortalAccess(
  tenantId: string,
  customerId: string,
): Promise<void> {
  await api.delete(`/tenants/${tenantId}/pos/customers/${customerId}/portal-access`);
}

export async function grantSupplierPortalAccess(
  tenantId: string,
  supplierId: string,
  email?: string,
): Promise<PortalInvite> {
  return portalInviteSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/suppliers/${supplierId}/portal-access`, {
      email: email || undefined,
    }),
  );
}

export async function revokeSupplierPortalAccess(
  tenantId: string,
  supplierId: string,
): Promise<void> {
  await api.delete(`/tenants/${tenantId}/pos/suppliers/${supplierId}/portal-access`);
}

export async function fetchPortalOverview(tenantId: string): Promise<PortalOverview> {
  return portalOverviewSchema.parse(await api.get<unknown>(`/tenants/${tenantId}/portal/overview`));
}

export async function fetchPortalProducts(
  tenantId: string,
  filters: { search?: string; page?: number } = {},
): Promise<PortalProducts> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.page) params.set("page", String(filters.page));
  const query = params.toString();
  return portalProductsSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/portal/products${query ? `?${query}` : ""}`),
  );
}

export async function fetchPortalStatement(tenantId: string) {
  return posCustomerStatementSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/portal/statement`),
  );
}

export async function fetchPortalReceipts(tenantId: string): Promise<PortalReceipts> {
  return portalReceiptsSchema.parse(await api.get<unknown>(`/tenants/${tenantId}/portal/receipts`));
}

export async function createPortalOrderRequest(
  tenantId: string,
  input: { items: Array<{ variant_id: string; quantity: number }>; note?: string },
): Promise<PortalOrderRequestResult> {
  return portalOrderRequestResultSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/portal/order-requests`, input),
  );
}
