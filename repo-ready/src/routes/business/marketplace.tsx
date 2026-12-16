import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { BusinessMarketplacePage } from "@/features/marketplace/BusinessMarketplacePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/marketplace")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <BusinessMarketplacePage />
      </RequireTenant>
    </AppShell>
  ),
});
