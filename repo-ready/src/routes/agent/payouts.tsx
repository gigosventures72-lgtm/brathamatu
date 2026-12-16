import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAgent } from "@/components/Guards";
import { AgentPayoutsPage } from "@/features/agent/AgentPayoutsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/agent/payouts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireAgent>
        <AgentPayoutsPage />
      </RequireAgent>
    </AppShell>
  ),
});
