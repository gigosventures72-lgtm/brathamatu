import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAgent } from "@/components/Guards";
import { AgentProfilePage } from "@/features/agent/AgentProfilePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/agent/profile")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireAgent>
        <AgentProfilePage />
      </RequireAgent>
    </AppShell>
  ),
});
