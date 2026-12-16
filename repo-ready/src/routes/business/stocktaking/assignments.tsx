import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { StocktakeAssignmentsPage } from "@/features/stocktake/StocktakeAssignmentsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/stocktaking/assignments")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <StocktakeAssignmentsPage />
      </RequireTenant>
    </AppShell>
  ),
});
