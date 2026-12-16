import { z } from "zod";
import { api } from "./client";

export function generateCatalogueBarcodes(tenantId: string): Promise<{ generated: number; message: string }> {
  return api.post(`/tenants/${tenantId}/catalogue/barcodes/generate`);
}

export const catalogueSetupDocumentSchema = z.object({
  id: z.string(),
  name: z.string(),
  mime: z.string().nullable().optional(),
  size: z.number().nullable().optional(),
});
export type CatalogueSetupDocument = z.infer<typeof catalogueSetupDocumentSchema>;

export const catalogueSetupRequestSchema = z.object({
  id: z.string(),
  status: z.string(),
  estimated_items: z.number().nullable().optional(),
  notes: z.string().nullable().optional(),
  quoted_price: z.number().nullable().optional(),
  quoted_setup_hours: z.number().nullable().optional(),
  quote_note: z.string().nullable().optional(),
  quote_issued_at: z.string().nullable().optional(),
  accepted_at: z.string().nullable().optional(),
  payment_method: z.string().nullable().optional(),
  payment_reference: z.string().nullable().optional(),
  payment_submitted_at: z.string().nullable().optional(),
  paid_at: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  rejected_at: z.string().nullable().optional(),
  rejection_reason: z.string().nullable().optional(),
  cancelled_at: z.string().nullable().optional(),
  requested_by: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  documents: z.array(catalogueSetupDocumentSchema).default([]),
  tenant: z.string().nullable().optional(),
  tenant_id: z.string().nullable().optional(),
});
export type CatalogueSetupRequest = z.infer<typeof catalogueSetupRequestSchema>;

export const CATALOGUE_SETUP_STATUSES = [
  "submitted",
  "quoted",
  "awaiting_payment",
  "payment_submitted",
  "paid",
  "in_progress",
  "completed",
  "rejected",
  "cancelled",
] as const;

export function fetchCatalogueSetupRequests(tenantId: string): Promise<CatalogueSetupRequest[]> {
  return api
    .get<unknown>(`/tenants/${tenantId}/catalogue-setup-requests`)
    .then((data) => z.array(catalogueSetupRequestSchema).parse(data));
}

export function submitCatalogueSetupRequest(
  tenantId: string,
  input: { estimated_items?: number; notes?: string; files?: File[] },
): Promise<CatalogueSetupRequest> {
  const form = new FormData();
  if (input.estimated_items !== undefined) {
    form.append("estimated_items", String(input.estimated_items));
  }
  if (input.notes) form.append("notes", input.notes);
  for (const file of input.files ?? []) {
    form.append("files[]", file);
  }
  return api
    .upload<unknown>(`/tenants/${tenantId}/catalogue-setup-requests`, form)
    .then((data) => catalogueSetupRequestSchema.parse(data));
}

export function acceptCatalogueSetupQuote(
  tenantId: string,
  requestId: string,
): Promise<CatalogueSetupRequest> {
  return api
    .post<unknown>(`/tenants/${tenantId}/catalogue-setup-requests/${requestId}/accept-quote`)
    .then((data) => catalogueSetupRequestSchema.parse(data));
}

export function submitCatalogueSetupPayment(
  tenantId: string,
  requestId: string,
  input: { method: "mpesa" | "card" | "bank" | "manual"; reference?: string },
): Promise<CatalogueSetupRequest> {
  return api
    .post<unknown>(`/tenants/${tenantId}/catalogue-setup-requests/${requestId}/payment`, input)
    .then((data) => catalogueSetupRequestSchema.parse(data));
}

export function cancelCatalogueSetupRequest(
  tenantId: string,
  requestId: string,
): Promise<CatalogueSetupRequest> {
  return api
    .post<unknown>(`/tenants/${tenantId}/catalogue-setup-requests/${requestId}/cancel`)
    .then((data) => catalogueSetupRequestSchema.parse(data));
}

export function catalogueSetupDocumentPath(
  tenantId: string,
  requestId: string,
  documentId: string,
): string {
  return `/tenants/${tenantId}/catalogue-setup-requests/${requestId}/documents/${documentId}/download`;
}
