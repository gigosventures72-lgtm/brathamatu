import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer, ScanLine, MonitorSmartphone } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  PageHeader,
  PageLoader,
  Select,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useCurrentUser } from "../../lib/auth/hooks";
import {
  DEFAULT_POS_DEVICES,
  fetchPosDevices,
  updatePosDevices,
  type PosDevicesConfig,
} from "../../lib/api/tenant-settings";
import {
  forgetThisDevicePrinter,
  listSystemPrinters,
  printReceiptDocument,
  readLocalDeviceOverrides,
  rememberThisDevicePrinter,
  resolvePosDevices,
  type SystemPrinter,
} from "../../lib/pos/deviceConfig";

const PRINTER_MODES = [
  { value: "auto", label: "Automatic — use this device's configured printer" },
  { value: "system", label: "System printer (desktop app)" },
  { value: "browser", label: "Browser print dialog" },
  { value: "none", label: "Disabled — do not print receipts" },
] as const;

const SCANNER_MODES = [
  { value: "auto", label: "Automatic — keyboard wedge scanner (recommended)" },
  { value: "keyboard-wedge", label: "Keyboard wedge scanner" },
  { value: "camera", label: "Camera scanning" },
] as const;

function testReceiptHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Printer test</title>
<style>body{font:14px/1.5 monospace;max-width:280px;margin:24px auto;padding:0 8px}
h1{text-align:center;font-size:16px}p{text-align:center}.rule{border-top:1px dashed #000;margin:12px 0}</style>
</head><body><h1>BRATHAMATU</h1><p>Device test receipt</p><div class="rule"></div>
<p>If you can read this, your receipt printer is configured correctly.</p>
<p>58/80mm · auto-print OK</p><div class="rule"></div><p>Powered by BrathaMatu Technologies</p></body></html>`;
}

export function PosDevicesPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canUpdate =
    permissions.includes("tenant.update") || permissions.includes("pos.manage");
  const isDesktop = Boolean(window.brathamatuDesktop?.isDesktop);

  const queryClient = useQueryClient();
  const queryKey = ["tenants", tenantId, "settings", "pos-devices"];
  const devicesQuery = useQuery({
    queryKey,
    queryFn: () => fetchPosDevices(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
  });

  const [printer, setPrinter] = useState<PosDevicesConfig["printer"]>(
    DEFAULT_POS_DEVICES.printer,
  );
  const [scanner, setScanner] = useState<PosDevicesConfig["scanner"]>(
    DEFAULT_POS_DEVICES.scanner,
  );
  const [printers, setPrinters] = useState<SystemPrinter[]>([]);
  const [scanningPrinters, setScanningPrinters] = useState(false);
  const [showPrinterList, setShowPrinterList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [testState, setTestState] = useState<"idle" | "printing" | "done" | "error">("idle");

  useEffect(() => {
    const config = devicesQuery.data;
    if (!config) return;
    // Seed the form with tenant defaults; this computer's saved printer
    // override is shown separately so it is never silently overwritten.
    const local = readLocalDeviceOverrides();
    setPrinter({ ...config.printer, device_name: local.printer?.device_name ?? "" });
    setScanner(config.scanner);
  }, [devicesQuery.data]);

  const resolved = resolvePosDevices(devicesQuery.data);
  const localPrinter = readLocalDeviceOverrides().printer?.device_name ?? "";
  const effectivePrinterName = resolved.printer.device_name;
  const matchedPrinter = printers.find((p) => p.name === effectivePrinterName);

  const save = useMutation({
    mutationFn: () =>
      updatePosDevices(tenantId as string, { printer, scanner }),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result);
      setError(null);
      setNotice("Device settings saved for this business.");
    },
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Could not save device settings."),
  });

  async function detectPrinters() {
    setScanningPrinters(true);
    setError(null);
    const found = await listSystemPrinters();
    setPrinters(found);
    setScanningPrinters(false);
    if (found.length === 0) {
      setError(
        isDesktop
          ? "No printers were reported by this computer. Check that the printer is installed and switched on, then scan again."
          : "Printer detection is only available in the BrathaMatu desktop app. In a browser, receipts print through the browser's print dialog.",
      );
    } else {
      setShowPrinterList(true);
    }
  }

  async function runPrinterTest() {
    setTestState("printing");
    setError(null);
    const outcome = await printReceiptDocument(
      "Printer test",
      testReceiptHtml(),
      resolvePosDevices({ printer, scanner }),
    );
    if (outcome === "skipped") {
      setTestState("error");
      setError("Printing is disabled or the print window was blocked.");
      return;
    }
    setTestState("done");
    setNotice(
      outcome === "system"
        ? "Test receipt sent to the configured printer."
        : "Test receipt opened in the browser print dialog.",
    );
  }

  if (isLoading) return <PageLoader label="Loading…" />;
  if (!tenantId) {
    return <Alert kind="error">Select a business before configuring devices.</Alert>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="POS configuration"
        title="Devices & printing"
        description="Configure the receipt printer and barcode scanner used at POS terminals. Settings apply to every till in this business; each computer can override its own printer."
      />

      {error && (
        <Alert kind="error">{error}</Alert>
      )}
      {notice && <Alert kind="success">{notice}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Receipt printer"
          description="Thermal printer settings for receipts printed at the till."
          icon={<Printer />}
        >
          <div className="space-y-4">
            <Select
              label="Printing mode"
              value={printer.mode}
              disabled={!canUpdate}
              onChange={(e) =>
                setPrinter({ ...printer, mode: e.target.value as PosDevicesConfig["printer"]["mode"] })
              }
            >
              {PRINTER_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </Select>

            <Select
              label="Paper width"
              value={String(printer.paper_width_mm)}
              disabled={!canUpdate}
              onChange={(e) =>
                setPrinter({
                  ...printer,
                  paper_width_mm: e.target.value === "58" ? 58 : 80,
                })
              }
            >
              <option value="80">80 mm (standard thermal)</option>
              <option value="58">58 mm (narrow thermal)</option>
            </Select>

            <Field
              label="Printer name (optional)"
              value={printer.device_name}
              disabled={!canUpdate}
              onChange={(e) => setPrinter({ ...printer, device_name: e.target.value })}
              placeholder="Leave empty to use this device's default printer"
              hint="Exact name as shown by the operating system, e.g. POS-80 or XP-80C."
            />

            {isDesktop && (
              <div className="rounded-xl border border-ws-line bg-ws-sunken/50 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-ws-text">This computer</p>
                    <p className="text-xs text-ws-muted">
                      {matchedPrinter
                        ? `Detected: ${matchedPrinter.displayName}${matchedPrinter.isDefault ? " (system default)" : ""}`
                        : effectivePrinterName
                          ? `Saved printer "${effectivePrinterName}" is not currently installed.`
                          : "No printer selected — the system default will be used."}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => void detectPrinters()}
                    loading={scanningPrinters}
                  >
                    Detect printers
                  </Button>
                </div>
                <label className="mt-3 flex items-center gap-2 text-xs text-ws-muted">
                  <input
                    type="checkbox"
                    checked={showPrinterList}
                    onChange={(e) => setShowPrinterList(e.target.checked)}
                    className="h-4 w-4 rounded border-ws-line"
                  />
                  Show detected printers list
                </label>
                {showPrinterList && printers.length > 0 && (
                  <ul className="mt-3 max-h-44 space-y-1 overflow-y-auto">
                    {printers.map((printerDevice) => {
                      const selected = effectivePrinterName === printerDevice.name;
                      return (
                        <li key={printerDevice.name}>
                          <button
                            type="button"
                            disabled={!canUpdate}
                            onClick={() => {
                              rememberThisDevicePrinter(printerDevice.name);
                              setNotice(
                                `${printerDevice.displayName} will be used on this computer.`,
                              );
                            }}
                            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                              selected
                                ? "border-ws-gold/60 bg-ws-gold/10 text-ws-text"
                                : "border-ws-line text-ws-muted hover:border-ws-info/40 hover:text-ws-text"
                            }`}
                          >
                            <span className="truncate">
                              {printerDevice.displayName}
                              {printerDevice.isDefault && (
                                <span className="ml-2 text-xs text-ws-faint">default</span>
                              )}
                            </span>
                            {selected && <Badge tone="green">in use</Badge>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {localPrinter && canUpdate && (
                  <button
                    type="button"
                    className="mt-2 text-xs font-medium text-ws-muted hover:text-ws-danger"
                    onClick={() => {
                      forgetThisDevicePrinter();
                    }}
                  >
                    Clear this computer's printer override
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Copies"
                value={String(printer.copies)}
                disabled={!canUpdate}
                onChange={(e) =>
                  setPrinter({ ...printer, copies: Number(e.target.value) })
                }
              >
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
              </Select>
              <Select
                label="This till's printer"
                value={localPrinter || "__default__"}
                disabled={!isDesktop || !canUpdate}
                onChange={(e) => {
                  if (e.target.value === "__default__") {
                    forgetThisDevicePrinter();
                  } else {
                    rememberThisDevicePrinter(e.target.value);
                  }
                  setNotice("This computer's printer selection was updated.");
                }}
              >
                <option value="__default__">System default printer</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName}
                    {p.isDefault ? " (default)" : ""}
                  </option>
                ))}
                {localPrinter && !printers.some((p) => p.name === localPrinter) && (
                  <option value={localPrinter}>{localPrinter} (saved)</option>
                )}
              </Select>
            </div>

            <label className="flex items-center gap-3 text-sm text-ws-text">
              <input
                type="checkbox"
                checked={printer.auto_print}
                disabled={!canUpdate}
                onChange={(e) => setPrinter({ ...printer, auto_print: e.target.checked })}
                className="h-4 w-4 rounded border-ws-line"
              />
              Print receipts automatically after payment
            </label>

            <div className="flex flex-wrap gap-2">
              {canUpdate && (
                <Button onClick={() => save.mutate()} loading={save.isPending}>
                  Save device settings
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={() => void runPrinterTest()}
                loading={testState === "printing"}
              >
                Print test receipt
              </Button>
            </div>
            {testState === "done" && (
              <p className="text-xs text-ws-muted">
                Last test used mode “{printer.mode}” with the resolved configuration.
              </p>
            )}
          </div>
        </Card>

        <Card
          title="Barcode scanner"
          description="USB/Bluetooth scanners and camera scanning for product lookup."
          icon={<ScanLine />}
        >
          <div className="space-y-4">
            <Select
              label="Scanner mode"
              value={scanner.mode}
              disabled={!canUpdate}
              onChange={(e) =>
                setScanner({
                  ...scanner,
                  mode: e.target.value as PosDevicesConfig["scanner"]["mode"],
                })
              }
            >
              {SCANNER_MODES.map((mode) => (
                <option key={mode.value} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </Select>

            <Field
              label="Scan terminator"
              value={scanner.suffix}
              disabled={!canUpdate}
              onChange={(e) => setScanner({ ...scanner, suffix: e.target.value })}
              placeholder="Enter"
              hint="Most scanners send Enter after the barcode. Keep as Enter unless your scanner is configured differently."
            />

            <div className="rounded-xl border border-ws-line bg-ws-sunken/50 p-3">
              <label className="flex items-center gap-3 text-sm font-medium text-ws-text">
                <input
                  type="checkbox"
                  checked={scanner.phone_enabled}
                  disabled={!canUpdate}
                  onChange={(e) =>
                    setScanner({ ...scanner, phone_enabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-ws-line"
                />
                Enable phone scanner (QR code)
              </label>
              <p className="mt-2 text-xs leading-relaxed text-ws-muted">
                When enabled, tills and stocktake counters show a <strong>Phone scan</strong>{" "}
                button. Tapping it displays a QR code — any team member scans it with their
                phone camera and every barcode they scan is sent straight to that screen. Works
                alongside keyboard-wedge and camera scanners; choose whichever fits each task.
              </p>
            </div>

            <div className="rounded-xl border border-ws-line bg-ws-sunken/50 p-3 text-sm text-ws-muted">
              <p className="font-medium text-ws-text">How scanning works</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed">
                <li>
                  <strong>Keyboard wedge</strong> scanners act like a keyboard — plug in via USB or
                  Bluetooth and scan anywhere on the terminal. No setup needed; this is the
                  recommended mode.
                </li>
                <li>
                  <strong>Camera scanning</strong> opens the scanner dialog on the POS terminal so a
                  phone or tablet camera can read barcodes.
                </li>
                <li>
                  <strong>Phone scanner (QR)</strong> lets a second phone act as a dedicated
                  scanner — ideal for stocktake crews and busy tills. Enable it above, then use
                  the Phone scan button on the terminal or count screen.
                </li>
                <li>
                  If a scanned code is not in your catalogue, the terminal flags it so you can add
                  the product instead of losing the scan.
                </li>
              </ul>
            </div>

            {canUpdate && (
              <Button onClick={() => save.mutate()} loading={save.isPending}>
                Save scanner settings
              </Button>
            )}
          </div>
        </Card>
      </div>

      <Card title="About device detection" icon={<MonitorSmartphone />}>
        <p className="text-sm text-ws-muted">
          The BrathaMatu desktop app can see the printers installed on this computer and will
          automatically print to the configured device — including the operating system default
          when no specific printer is chosen. In a web browser, receipt printing always opens the
          browser print dialog where you pick the printer once per device.
        </p>
      </Card>
    </div>
  );
}
