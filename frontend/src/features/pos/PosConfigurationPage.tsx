import { Link } from "@tanstack/react-router";
import {
  ChevronRight,
  CreditCard,
  MonitorSmartphone,
  Palette,
  Settings,
  Store,
  Tags,
} from "lucide-react";
import { useCurrentUser } from "@/lib/auth/hooks";
import { Alert, Card, PageHeader, PageLoader } from "@/components/ui";

interface ConfigLink {
  to: string;
  label: string;
  description: string;
  icon: typeof Settings;
  permissions: string[];
}

const CONFIG_LINKS: ConfigLink[] = [
  {
    to: "/pos/terminals",
    label: "Terminals",
    description:
      "Create and manage POS terminals, assign branches and activities, and control which devices can sell.",
    icon: MonitorSmartphone,
    permissions: ["pos.manage"],
  },
  {
    to: "/pos/devices",
    label: "Devices & printing",
    description:
      "Configure the receipt printer and barcode scanner used at POS terminals, including per-computer printer selection in the desktop app.",
    icon: MonitorSmartphone,
    permissions: ["pos.manage", "tenant.update"],
  },
  {
    to: "/settings",
    label: "Business settings",
    description:
      "Operating mode, business activities, module requests and receipt branding for the POS workspace.",
    icon: Settings,
    permissions: ["tenant.update"],
  },
  {
    to: "/pos/back-office",
    label: "Discount policies",
    description:
      "Configure discount rules and review discount approval requests raised at the till.",
    icon: Tags,
    permissions: ["pos.manage", "pos.discount.approve", "pos.sales.create"],
  },
  {
    to: "/business/integrations",
    label: "Integrations",
    description: "M-Pesa, payment and other connected services used by POS checkout.",
    icon: CreditCard,
    permissions: ["integration.manage"],
  },
];

export function PosConfigurationPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenant = user?.current_tenant;
  const permissions = user?.permissions ?? [];

  if (isLoading) return <PageLoader label="Loading POS configuration…" />;
  if (!user?.current_tenant?.id) {
    return <Alert kind="error">Select a business before configuring POS.</Alert>;
  }

  const visible = CONFIG_LINKS.filter((link) =>
    link.permissions.some((permission) => permissions.includes(permission)),
  );
  const hasPosModule =
    tenant?.operating_mode === "brathamatu_pos" ||
    (tenant?.requested_modules.includes("pos") ?? false);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Setup"
        title="POS configuration"
        description="Control how the POS workspace behaves: devices, business settings, discounts and integrations."
      />

      {!hasPosModule && (
        <Card title="Operating mode" icon={<Store />}>
          <p className="text-sm text-ws-muted">
            This business is set to{" "}
            <span className="font-medium text-ws-text">{tenant?.operating_mode ?? "manual"}</span>.
            The POS terminal and POS-only features unlock when the operating mode is upgraded to
            BrathaMatu POS in business settings.
          </p>
          {permissions.includes("tenant.update") && (
            <Link
              to="/settings"
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-ws-gold hover:underline"
            >
              Open business settings
              <ChevronRight className="h-4 w-4" />
            </Link>
          )}
        </Card>
      )}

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
              Your role does not include POS configuration access.
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
