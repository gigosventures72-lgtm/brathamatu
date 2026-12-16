import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosFraudPage } from "@/features/pos/PosFraudPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/fraud")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosFraudPage />
      </RequireTenant>
    </AppShell>
  ),
});
