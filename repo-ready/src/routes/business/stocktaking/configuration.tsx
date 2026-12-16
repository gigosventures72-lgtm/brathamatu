import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { StocktakeConfigurationPage } from "@/features/stocktake/StocktakeConfigurationPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/stocktaking/configuration")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <StocktakeConfigurationPage />
      </RequireTenant>
    </AppShell>
  ),
});
