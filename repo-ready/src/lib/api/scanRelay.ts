import { z } from "zod";
import { api } from "./client";

/**
 * Phone-as-scanner relay: the till/stocktake page creates a short-lived
 * session, shows its QR code, and polls for barcodes the phone submits.
 * The phone side uses only the unguessable session token — no login.
 */

export const scanSessionSchema = z.object({
  id: z.string(),
  token: z.string(),
  mode: z.enum(["pos", "stocktake"]),
  label: z.string().nullable(),
  active: z.boolean(),
  expires_at: z.string(),
});
export type ScanSession = z.infer<typeof scanSessionSchema>;

export const scanEventSchema = z.object({
  id: z.number(),
  barcode: z.string(),
  created_at: z.string().nullable(),
});
export type ScanEvent = z.infer<typeof scanEventSchema>;

export const scanEventsResponseSchema = z.object({
  active: z.boolean(),
  expires_at: z.string(),
  events: z.array(scanEventSchema),
});
export type ScanEventsResponse = z.infer<typeof scanEventsResponseSchema>;

export const publicScanSessionSchema = z.object({
  business: z.string(),
  mode: z.enum(["pos", "stocktake"]),
  label: z.string().nullable(),
  active: z.boolean(),
  expires_at: z.string(),
});
export type PublicScanSession = z.infer<typeof publicScanSessionSchema>;

export async function createScanSession(
  tenantId: string,
  input: { mode: "pos" | "stocktake"; label?: string },
): Promise<ScanSession> {
  return scanSessionSchema.parse(
    await api.post(`/tenants/${tenantId}/scan-sessions`, input),
  );
}

export async function fetchScanEvents(
  tenantId: string,
  sessionId: string,
  afterId: number,
): Promise<ScanEventsResponse> {
  return scanEventsResponseSchema.parse(
    await api.get(
      `/tenants/${tenantId}/scan-sessions/${sessionId}/events?after_id=${afterId}`,
    ),
  );
}

export async function revokeScanSession(
  tenantId: string,
  sessionId: string,
): Promise<void> {
  await api.delete(`/tenants/${tenantId}/scan-sessions/${sessionId}`);
}

export async function fetchPublicScanSession(token: string): Promise<PublicScanSession> {
  return publicScanSessionSchema.parse(
    await api.get(`/public/scan-sessions/${encodeURIComponent(token)}`),
  );
}

export async function submitPublicScan(token: string, barcode: string): Promise<void> {
  await api.post(`/public/scan-sessions/${encodeURIComponent(token)}/scans`, { barcode });
}
