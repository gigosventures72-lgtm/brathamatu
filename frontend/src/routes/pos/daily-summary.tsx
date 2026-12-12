import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosDailySummaryPage } from "@/features/pos/PosDailySummaryPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/daily-summary")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosDailySummaryPage />
      </RequireTenant>
    </AppShell>
  ),
});
