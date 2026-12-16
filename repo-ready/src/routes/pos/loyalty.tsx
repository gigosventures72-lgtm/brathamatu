import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosLoyaltyPage } from "@/features/pos/PosLoyaltyPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/loyalty")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosLoyaltyPage />
      </RequireTenant>
    </AppShell>
  ),
});
