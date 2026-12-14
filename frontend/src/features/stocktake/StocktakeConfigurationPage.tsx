import { Link } from "@tanstack/react-router";
import { ChevronRight, CalendarClock, Settings, Tags, ClipboardList } from "lucide-react";
import { useCurrentUser } from "../../lib/auth/hooks";
import { Alert, Card, PageHeader, PageLoader } from "../../components/ui";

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
    to: "/settings",
    label: "Module access",
    description:
      "Add or remove the stock-taking module for this workspace. POS configuration stays under Point of sale.",
    icon: Settings,
    permissions: ["tenant.update"],
  },
];

export function StocktakeConfigurationPage() {
  const { data: user, isLoading } = useCurrentUser();
  const permissions = user?.permissions ?? [];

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
