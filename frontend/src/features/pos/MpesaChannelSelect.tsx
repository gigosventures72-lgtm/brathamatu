import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Select } from "../../components/ui";
import { fetchTenantMpesaSettings } from "../../lib/api/tenant-settings";

export type MpesaChannel = "stk" | "paybill" | "till";

export interface MpesaChannelInfo {
  shortcode?: string | null;
  account_reference?: string | null;
  transaction_type?: string | null;
  /** Whether Daraja STK credentials are configured for the tenant. */
  stk_configured?: boolean;
}

export const MPESA_CHANNEL_LABELS: Record<MpesaChannel, string> = {
  stk: "STK push",
  paybill: "Paybill",
  till: "Till number",
};

/**
 * Fetch the tenant's M-Pesa shortcode details so channel pickers can show the
 * customer exactly where to pay. Fails soft — callers still get the picker
 * without shortcode hints when settings are unavailable.
 */
export function useMpesaChannelInfo(tenantId: string | undefined): MpesaChannelInfo | undefined {
  const query = useQuery({
    queryKey: ["tenants", tenantId, "settings", "mpesa", "channel-info"],
    queryFn: () => fetchTenantMpesaSettings(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const settings = query.data;
  if (!settings) return undefined;
  return {
    shortcode: settings.shortcode || null,
    account_reference: settings.account_reference || null,
    transaction_type: settings.transaction_type,
    stk_configured:
      settings.configured &&
      settings.credentials_configured.consumer_key &&
      settings.credentials_configured.consumer_secret &&
      settings.credentials_configured.passkey,
  };
}

function channelHint(channel: MpesaChannel, info?: MpesaChannelInfo): ReactNode {
  const shortcode = info?.shortcode?.trim();
  switch (channel) {
    case "stk":
      return info?.stk_configured === false
        ? "STK is not fully configured — the payment is recorded without a phone prompt. Add Daraja credentials in Settings → M-Pesa to enable it."
        : "An STK prompt is sent to the customer's phone for approval.";
    case "paybill":
      return shortcode
        ? `Customer pays Paybill ${shortcode}${info?.account_reference ? `, Account: ${info.account_reference}` : ""} — enter the M-Pesa confirmation code in Reference.`
        : "Customer pays via Paybill — enter the Paybill number and M-Pesa confirmation code in Reference.";
    case "till":
      return shortcode
        ? `Customer pays Till ${shortcode} — enter the M-Pesa confirmation code in Reference.`
        : "Customer pays via a Till number — enter the Till number and M-Pesa confirmation code in Reference.";
  }
}

/**
 * M-Pesa channel picker shown wherever an M-Pesa tender is taken: STK push,
 * Paybill or Till number. Manual channels record the payment immediately and
 * expect the M-Pesa confirmation code in the reference field.
 */
export function MpesaChannelSelect({
  value,
  onChange,
  info,
  name = "mpesa_channel",
  label = "M-Pesa channel",
  stkHint,
}: {
  value: MpesaChannel;
  onChange: (channel: MpesaChannel) => void;
  info?: MpesaChannelInfo;
  name?: string;
  label?: string;
  /** Overrides the default STK hint — e.g. where no push is sent. */
  stkHint?: ReactNode;
}) {
  const hint =
    value === "stk" && stkHint !== undefined ? stkHint : channelHint(value, info);
  return (
    <Select
      label={label}
      name={name}
      value={value}
      onChange={(event) => onChange(event.target.value as MpesaChannel)}
      hint={hint}
    >
      <option value="stk">STK push — approve on phone</option>
      <option value="paybill">Paybill — customer pays manually</option>
      <option value="till">Till number — customer pays manually</option>
    </Select>
  );
}
