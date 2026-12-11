import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosCreditSalesPage } from "@/features/pos/PosCreditSalesPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/credit")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosCreditSalesPage />
      </RequireTenant>
    </AppShell>
  ),
});
