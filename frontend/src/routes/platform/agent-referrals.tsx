import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformAgentReferralsPage } from "@/features/platform/PlatformAgentReferralsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/agent-referrals")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="agents.manage">
          <PlatformAgentReferralsPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
