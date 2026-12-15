import { z } from "zod";
import { api } from "./client";

export const tenantEtimsSchema = z.object({
  enabled: z.boolean(),
  kra_pin: z.string(),
  branch_id: z.string(),
  device_serial: z.string(),
});
export type TenantEtims = z.infer<typeof tenantEtimsSchema>;
export type TenantEtimsInput = TenantEtims;

export const tenantBrandingSchema = z.object({
  receipt_title: z.string(),
  header_text: z.string(),
  footer_text: z.string(),
  primary_color: z.string(),
  logo_url: z.string().nullable(),
  business_phone: z.string(),
  business_email: z.string(),
  business_address: z.string(),
  advertisement: z
    .object({
      title: z.string(),
      body: z.string().nullable(),
      image_url: z.string().nullable(),
      link_url: z.string().nullable(),
    })
    .nullable(),
  etims: tenantEtimsSchema,
});

export type TenantBranding = z.infer<typeof tenantBrandingSchema>;
export type TenantBrandingInput = Omit<
  TenantBranding,
  "logo_url" | "business_phone" | "business_email" | "business_address" | "advertisement" | "etims"
>;

export const tenantMpesaSettingsSchema = z.object({
  configured: z.boolean(),
  environment: z.enum(["sandbox", "production"]),
  shortcode: z.string(),
  transaction_type: z.enum(["CustomerPayBillOnline", "CustomerBuyGoodsOnline"]),
  credentials_configured: z.object({
    consumer_key: z.boolean(),
    consumer_secret: z.boolean(),
    passkey: z.boolean(),
  }),
  account_reference: z.string(),
  checkout_mode: z.enum(["sandbox", "production"]),
});

export type TenantMpesaSettings = z.infer<typeof tenantMpesaSettingsSchema>;

export async function fetchTenantBranding(tenantId: string): Promise<TenantBranding> {
  return tenantBrandingSchema.parse(await api.get(`/tenants/${tenantId}/settings/branding`));
}

export async function updateTenantBranding(
  tenantId: string,
  input: TenantBrandingInput,
): Promise<TenantBranding> {
  return tenantBrandingSchema.parse(await api.put(`/tenants/${tenantId}/settings/branding`, input));
}

export async function uploadTenantLogo(tenantId: string, file: File): Promise<TenantBranding> {
  const form = new FormData();
  form.append("logo", file);

  return tenantBrandingSchema.parse(
    await api.upload(`/tenants/${tenantId}/settings/branding/logo`, form),
  );
}

export async function removeTenantLogo(tenantId: string): Promise<TenantBranding> {
  return tenantBrandingSchema.parse(
    await api.delete(`/tenants/${tenantId}/settings/branding/logo`),
  );
}

export async function fetchTenantEtims(tenantId: string): Promise<TenantEtims> {
  return tenantEtimsSchema.parse(await api.get(`/tenants/${tenantId}/settings/etims`));
}

export async function updateTenantEtims(
  tenantId: string,
  input: TenantEtimsInput,
): Promise<TenantEtims> {
  return tenantEtimsSchema.parse(await api.put(`/tenants/${tenantId}/settings/etims`, input));
}

export const posDevicesSchema = z.object({
  printer: z.object({
    mode: z.enum(["auto", "browser", "system", "none"]),
    device_name: z.string(),
    paper_width_mm: z.union([z.literal(58), z.literal(80)]),
    auto_print: z.boolean(),
    copies: z.number().int().min(1).max(3),
  }),
  scanner: z.object({
    mode: z.enum(["auto", "keyboard-wedge", "camera"]),
    suffix: z.string(),
    phone_enabled: z.boolean(),
  }),
});

export type PosDevicesConfig = z.infer<typeof posDevicesSchema>;

export const DEFAULT_POS_DEVICES: PosDevicesConfig = {
  printer: {
    mode: "auto",
    device_name: "",
    paper_width_mm: 80,
    auto_print: true,
    copies: 1,
  },
  scanner: { mode: "auto", suffix: "Enter", phone_enabled: false },
};

export async function fetchPosDevices(tenantId: string): Promise<PosDevicesConfig> {
  return posDevicesSchema.parse(await api.get(`/tenants/${tenantId}/settings/pos-devices`));
}

export async function updatePosDevices(
  tenantId: string,
  input: PosDevicesConfig,
): Promise<PosDevicesConfig> {
  return posDevicesSchema.parse(
    await api.put(`/tenants/${tenantId}/settings/pos-devices`, input),
  );
}

export async function fetchTenantMpesaSettings(tenantId: string): Promise<TenantMpesaSettings> {
  return tenantMpesaSettingsSchema.parse(await api.get(`/tenants/${tenantId}/settings/mpesa`));
}

export async function updateTenantMpesaSettings(
  tenantId: string,
  input: {
    environment: "sandbox" | "production";
    shortcode: string;
    transaction_type: "CustomerPayBillOnline" | "CustomerBuyGoodsOnline";
    consumer_key: string;
    consumer_secret: string;
    passkey: string;
    account_reference?: string;
  },
): Promise<TenantMpesaSettings> {
  return tenantMpesaSettingsSchema.parse(
    await api.put(`/tenants/${tenantId}/settings/mpesa`, input),
  );
}

export async function removeTenantMpesaSettings(tenantId: string): Promise<TenantMpesaSettings> {
  return tenantMpesaSettingsSchema.parse(await api.delete(`/tenants/${tenantId}/settings/mpesa`));
}

export const operatingHoursDaySchema = z.object({
  open: z.string(),
  close: z.string(),
  closed: z.boolean(),
});
export type OperatingHoursDay = z.infer<typeof operatingHoursDaySchema>;

export const tenantOperatingHoursSchema = z.object({
  enabled: z.boolean(),
  timezone: z.string(),
  days: z.object({
    mon: operatingHoursDaySchema,
    tue: operatingHoursDaySchema,
    wed: operatingHoursDaySchema,
    thu: operatingHoursDaySchema,
    fri: operatingHoursDaySchema,
    sat: operatingHoursDaySchema,
    sun: operatingHoursDaySchema,
  }),
  status: z.object({
    enabled: z.boolean(),
    open: z.boolean(),
    timezone: z.string(),
    now: z.string(),
    opens_at: z.string().nullable(),
    closes_at: z.string().nullable(),
    message: z.string(),
  }),
});
export type TenantOperatingHours = z.infer<typeof tenantOperatingHoursSchema>;
export type TenantOperatingHoursInput = Pick<TenantOperatingHours, "enabled" | "days">;

export async function fetchTenantOperatingHours(tenantId: string): Promise<TenantOperatingHours> {
  return tenantOperatingHoursSchema.parse(
    await api.get(`/tenants/${tenantId}/settings/operating-hours`),
  );
}

export async function updateTenantOperatingHours(
  tenantId: string,
  input: TenantOperatingHoursInput,
): Promise<TenantOperatingHours> {
  return tenantOperatingHoursSchema.parse(
    await api.put(`/tenants/${tenantId}/settings/operating-hours`, input),
  );
}
