import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAnyPermission, RequireTenant } from "@/components/Guards";
import { StocktakingBackOfficePage } from "@/features/stocktake/StocktakingBackOfficePage";
import { TENANT_STOCKTAKE_VIEW_PERMISSIONS } from "@/lib/auth/permissions";

const BACK_OFFICE_PERMISSIONS = [
  ...TENANT_STOCKTAKE_VIEW_PERMISSIONS,
  "stocktake.request.create",
  "stocktake.schedule.manage",
  "stocktake.count.view",
  "stocktake.results.review",
  "pos.manage",
  "tenant.update",
];

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/stocktaking/back-office")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <RequireAnyPermission permissions={BACK_OFFICE_PERMISSIONS}>
          <StocktakingBackOfficePage />
        </RequireAnyPermission>
      </RequireTenant>
    </AppShell>
  ),
});
