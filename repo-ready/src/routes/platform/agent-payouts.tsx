import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformAgentPayoutsPage } from "@/features/platform/PlatformAgentPayoutsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/agent-payouts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="agents.manage">
          <PlatformAgentPayoutsPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
