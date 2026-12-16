import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { ReferralsPage } from "@/features/tenant/ReferralsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/referrals")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <ReferralsPage />
      </RequireTenant>
    </AppShell>
  ),
});
