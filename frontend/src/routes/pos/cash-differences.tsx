import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosCashDifferencesPage } from "@/features/pos/PosCashDifferencesPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/cash-differences")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosCashDifferencesPage />
      </RequireTenant>
    </AppShell>
  ),
});
