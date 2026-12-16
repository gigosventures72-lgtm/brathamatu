import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { StocktakeReviewsPage } from "@/features/stocktake/StocktakeReviewsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/stocktaking/reviews")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <StocktakeReviewsPage />
      </RequireTenant>
    </AppShell>
  ),
});
