import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformUsersPage } from "@/features/platform/PlatformUsersPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/users")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="platform.users.manage">
          <PlatformUsersPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
