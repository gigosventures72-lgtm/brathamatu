import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformEmailPage } from "@/features/platform/PlatformEmailPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/email")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="email.manage">
          <PlatformEmailPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
