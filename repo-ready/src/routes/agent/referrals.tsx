import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAgent } from "@/components/Guards";
import { AgentReferralsPage } from "@/features/agent/AgentReferralsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/agent/referrals")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireAgent>
        <AgentReferralsPage />
      </RequireAgent>
    </AppShell>
  ),
});
