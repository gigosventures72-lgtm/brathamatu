import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAnyPermission, RequirePlatform } from "@/components/Guards";
import { DesktopReleaseManagerPage } from "@/features/platform/DesktopReleaseManagerPage";

export const Route = createFileRoute("/platform/releases")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequireAnyPermission permissions={["releases.view"]}>
          <DesktopReleaseManagerPage />
        </RequireAnyPermission>
      </RequirePlatform>
    </AppShell>
  ),
});
