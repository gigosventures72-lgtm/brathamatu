import {
  DEFAULT_POS_DEVICES,
  type PosDevicesConfig,
} from "../api/tenant-settings";
import { printDocumentHtml } from "../documents/document";

/**
 * POS device configuration.
 *
 * The tenant-level defaults live on the server (`settings/pos-devices`) so
 * every till in the business shares them. Each computer can additionally keep
 * a small local override (e.g. which physical printer is plugged into this
 * till) in localStorage — resolved config = tenant defaults ← local overrides.
 */

const LOCAL_KEY = "brathamatu.pos.devices.local.v1";
const AUTOPRINT_KEY = "brathamatu.pos.autoprint";

export interface PosDeviceLocalOverrides {
  printer?: Partial<PosDevicesConfig["printer"]>;
  scanner?: Partial<PosDevicesConfig["scanner"]>;
}

export function readLocalDeviceOverrides(): PosDeviceLocalOverrides {
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as PosDeviceLocalOverrides;
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalDeviceOverrides(overrides: PosDeviceLocalOverrides): void {
  try {
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify(overrides));
  } catch {
    // Storage may be unavailable (private mode) — tenant defaults still apply.
  }
}

export function resolvePosDevices(tenantConfig?: PosDevicesConfig | null): PosDevicesConfig {
  const local = readLocalDeviceOverrides();
  return {
    printer: {
      ...DEFAULT_POS_DEVICES.printer,
      ...(tenantConfig?.printer ?? {}),
      ...(local.printer ?? {}),
    },
    scanner: {
      ...DEFAULT_POS_DEVICES.scanner,
      ...(tenantConfig?.scanner ?? {}),
      ...(local.scanner ?? {}),
    },
  };
}

/** Remember which physical printer this computer should use. */
export function rememberThisDevicePrinter(deviceName: string): void {
  const local = readLocalDeviceOverrides();
  writeLocalDeviceOverrides({
    ...local,
    printer: { ...(local.printer ?? {}), device_name: deviceName },
  });
}

export function forgetThisDevicePrinter(): void {
  const local = readLocalDeviceOverrides();
  const printer = { ...(local.printer ?? {}) };
  delete printer.device_name;
  writeLocalDeviceOverrides({ ...local, printer });
}

export interface SystemPrinter {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: number;
}

/** Printers reported by the OS — only available inside the desktop app. */
export async function listSystemPrinters(): Promise<SystemPrinter[]> {
  const bridge = window.brathamatuDesktop;
  if (!bridge?.printers?.list) return [];
  try {
    return await bridge.printers.list();
  } catch {
    return [];
  }
}

export type ReceiptPrintOutcome = "system" | "browser" | "skipped";

/**
 * Print a receipt document using the resolved device configuration.
 * Desktop app: silent print to the configured (or OS default) printer.
 * Browser: falls back to the print dialog window.
 */
export async function printReceiptDocument(
  title: string,
  html: string,
  config: PosDevicesConfig,
): Promise<ReceiptPrintOutcome> {
  const printer = config.printer;
  if (printer.mode === "none") return "skipped";

  const bridge = window.brathamatuDesktop;
  if (bridge?.printHtml && printer.mode !== "browser") {
    try {
      await bridge.printHtml({
        title,
        html,
        deviceName: printer.device_name || undefined,
        paperWidthMm: printer.paper_width_mm,
        copies: printer.copies,
      });
      return "system";
    } catch {
      // Configured printer unreachable — fall through to the browser dialog.
    }
  }

  return printDocumentHtml(title, html, { paperWidthMm: printer.paper_width_mm })
    ? "browser"
    : "skipped";
}

/**
 * Auto-print preference: an explicit per-computer choice wins; otherwise the
 * tenant default applies.
 */
export function autoPrintEnabled(config: PosDevicesConfig): boolean {
  const stored = window.localStorage.getItem(AUTOPRINT_KEY);
  if (stored === "0") return false;
  if (stored === "1") return true;
  return config.printer.auto_print;
}

export function setAutoPrintEnabled(enabled: boolean): void {
  window.localStorage.setItem(AUTOPRINT_KEY, enabled ? "1" : "0");
}
