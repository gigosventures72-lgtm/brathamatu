import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireAnyPermission, RequirePlatform } from "@/components/Guards";
import { DesktopDeviceManagementPage } from "@/features/platform/DesktopDeviceManagementPage";

export const Route = createFileRoute("/platform/devices")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequireAnyPermission permissions={["devices.view"]}>
          <DesktopDeviceManagementPage />
        </RequireAnyPermission>
      </RequirePlatform>
    </AppShell>
  ),
});
