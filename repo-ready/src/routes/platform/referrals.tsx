import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePlatform } from "@/components/Guards";
import { PlatformReferralsPage } from "@/features/platform/PlatformReferralsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/referrals")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <PlatformReferralsPage />
      </RequirePlatform>
    </AppShell>
  ),
});
