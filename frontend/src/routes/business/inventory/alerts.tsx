import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { InventoryAlertsPage } from "@/features/inventory/InventoryAlertsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/inventory/alerts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <InventoryAlertsPage />
      </RequireTenant>
    </AppShell>
  ),
});
