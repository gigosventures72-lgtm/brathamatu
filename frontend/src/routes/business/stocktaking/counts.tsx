import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { StocktakeCountsPage } from "@/features/stocktake/StocktakeCountsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/stocktaking/counts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <StocktakeCountsPage />
      </RequireTenant>
    </AppShell>
  ),
});
