import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  ChevronRight,
  CalendarClock,
  ScanLine,
  Settings,
  Tags,
  ClipboardList,
} from "lucide-react";
import { useCurrentUser } from "../../lib/auth/hooks";
import { Alert, Button, Card, Field, PageHeader, PageLoader, Select } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  DEFAULT_POS_DEVICES,
  fetchPosDevices,
  updatePosDevices,
  type PosDevicesConfig,
} from "../../lib/api/tenant-settings";

interface ConfigLink {
  to: string;
  label: string;
  description: string;
  icon: typeof Settings;
  permissions: string[];
}

const CONFIG_LINKS: ConfigLink[] = [
  {
    to: "/business/schedules",
    label: "Recurring schedules",
    description:
      "Set weekly, monthly, quarterly or custom stock-take schedules and generate jobs automatically.",
    icon: CalendarClock,
    permissions: ["stocktake.schedule.manage", "stocktake.request.create"],
  },
  {
    to: "/business/catalogue",
    label: "Catalogue readiness",
    description:
      "Stock-taking estimates and counts rely on an accurate product catalogue with units and barcodes.",
    icon: Tags,
    permissions: ["catalogue.view"],
  },
  {
    to: "/pos/devices",
    label: "Devices & printing",
    description:
      "Receipt printer and barcode scanner settings shared by tills and stocktake counters.",
    icon: ScanLine,
    permissions: ["pos.manage", "tenant.update"],
  },
  {
    to: "/settings",
    label: "Module access",
    description:
      "Add or remove the stock-taking module for this workspace. POS configuration stays under Point of sale.",
    icon: Settings,
    permissions: ["tenant.update"],
  },
];

const SCANNER_MODES = [
  { value: "auto", label: "Automatic — keyboard wedge scanner (recommended)" },
  { value: "keyboard-wedge", label: "Keyboard wedge scanner" },
  { value: "camera", label: "Camera scanning" },
] as const;

export function StocktakeConfigurationPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const permissions = user?.permissions ?? [];
  const canUpdateDevices =
    permissions.includes("tenant.update") || permissions.includes("pos.manage");

  const queryClient = useQueryClient();
  const devicesQueryKey = ["tenants", tenantId, "settings", "pos-devices"];
  const devicesQuery = useQuery({
    queryKey: devicesQueryKey,
    queryFn: () => fetchPosDevices(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
  });
  const [devices, setDevices] = useState<PosDevicesConfig>(DEFAULT_POS_DEVICES);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceNotice, setDeviceNotice] = useState<string | null>(null);

  useEffect(() => {
    if (devicesQuery.data) setDevices(devicesQuery.data);
  }, [devicesQuery.data]);

  const saveDevices = useMutation({
    mutationFn: () => updatePosDevices(tenantId as string, devices),
    onSuccess: (result) => {
      queryClient.setQueryData(devicesQueryKey, result);
      setDeviceError(null);
      setDeviceNotice("Counting device settings saved for this business.");
    },
    onError: (err) =>
      setDeviceError(
        err instanceof ApiError ? err.message : "Could not save device settings.",
      ),
  });

  if (isLoading) return <PageLoader label="Loading stocktaking configuration…" />;
  if (!user?.current_tenant?.id) {
    return <Alert kind="error">Select a business before configuring stock-taking.</Alert>;
  }

  const visible = CONFIG_LINKS.filter((link) =>
    link.permissions.some((permission) => permissions.includes(permission)),
  );

  const canConfigure = [
    "stocktake.schedule.manage",
    "stocktake.request.create",
    "tenant.update",
  ].some((permission) => permissions.includes(permission));
  if (!canConfigure) {
    return <Alert kind="error">You do not have permission to configure stock-taking.</Alert>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Setup"
        title="Stocktaking configuration"
        description="Control how stock-taking works for this business: schedules, catalogue readiness and module access. POS settings live under Point of sale."
      />

      <Card title="Count profiles" icon={<ClipboardList />}>
        <p className="text-sm text-ws-muted">
          Count methods and team sizing are chosen per request. BrathaMatu assigns a verified count
          profile to each job after review, so there is nothing to configure here — pick the options
          that fit when you{" "}
          <Link
            to="/business/stocktaking/new"
            className="font-medium text-ws-gold underline-offset-4 hover:underline"
          >
            request a stock-take
          </Link>
          .
        </p>
      </Card>

      <Card
        title="Counting devices"
        description="Barcode scanning options used on stocktake count screens. These settings are shared with POS tills for this business."
        icon={<ScanLine />}
      >
        {devicesQuery.isLoading ? (
          <PageLoader label="Loading device settings…" />
        ) : devicesQuery.isError ? (
          <Alert kind="error">Device settings could not be loaded.</Alert>
        ) : (
          <div className="space-y-4">
            {deviceError && <Alert kind="error">{deviceError}</Alert>}
            {deviceNotice && <Alert kind="success">{deviceNotice}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                label="Scanner mode"
                value={devices.scanner.mode}
                disabled={!canUpdateDevices}
                onChange={(event) =>
                  setDevices({
                    ...devices,
                    scanner: {
                      ...devices.scanner,
                      mode: event.target.value as PosDevicesConfig["scanner"]["mode"],
                    },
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
                name="stocktake_scanner_suffix"
                value={devices.scanner.suffix}
                disabled={!canUpdateDevices}
                onChange={(event) =>
                  setDevices({
                    ...devices,
                    scanner: { ...devices.scanner, suffix: event.target.value },
                  })
                }
                placeholder="Enter"
                hint="Most scanners send Enter after each barcode."
              />
            </div>
            <label className="flex items-start gap-3 rounded-xl border border-ws-line bg-ws-sunken/50 p-3 text-sm text-ws-text">
              <input
                type="checkbox"
                checked={devices.scanner.phone_enabled}
                disabled={!canUpdateDevices}
                onChange={(event) =>
                  setDevices({
                    ...devices,
                    scanner: { ...devices.scanner, phone_enabled: event.target.checked },
                  })
                }
                className="mt-0.5 h-4 w-4 rounded border-ws-line"
              />
              <span>
                <span className="block font-medium">Enable phone scanner (QR code)</span>
                <span className="mt-1 block text-xs leading-relaxed text-ws-muted">
                  Count screens and tills show a <strong>Phone scan</strong> button. A team member
                  scans the QR code with their phone camera and every barcode they scan is sent
                  straight to that screen — ideal for stocktake crews.
                </span>
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              {canUpdateDevices && (
                <Button onClick={() => saveDevices.mutate()} loading={saveDevices.isPending}>
                  Save counting device settings
                </Button>
              )}
              <Link
                to="/pos/devices"
                className="text-xs font-medium text-ws-muted underline-offset-4 hover:text-ws-info hover:underline"
              >
                Receipt printer &amp; full device settings →
              </Link>
            </div>
            {!canUpdateDevices && (
              <p className="text-xs text-ws-muted">
                You can view these settings, but only an administrator or POS manager can change
                them.
              </p>
            )}
          </div>
        )}
      </Card>

      <Card title="Configuration areas">
        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="group flex items-start gap-3 rounded-xl border border-ws-line bg-ws-sunken/40 p-4 transition-all hover:-translate-y-0.5 hover:border-ws-info/40 hover:bg-ws-info-soft hover:text-ws-info"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-ws-gold/25 bg-ws-gold-soft text-ws-gold">
                <link.icon className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ws-text">{link.label}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ws-faint transition-transform group-hover:translate-x-0.5 group-hover:text-ws-info" />
                </span>
                <span className="mt-1 block text-xs leading-relaxed text-ws-muted">
                  {link.description}
                </span>
              </span>
            </Link>
          ))}
          {visible.length === 0 && (
            <p className="text-sm text-ws-muted">
              Your role does not include stocktaking configuration access.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
