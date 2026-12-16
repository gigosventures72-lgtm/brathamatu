import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformAgentsPage } from "@/features/platform/PlatformAgentsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/agents")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="agents.manage">
          <PlatformAgentsPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
