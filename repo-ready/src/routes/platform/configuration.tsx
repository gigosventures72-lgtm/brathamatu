import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePlatform } from "@/components/Guards";
import { ConfigurationCenterPage } from "@/features/platform/ConfigurationCenterPage";

export const Route = createFileRoute("/platform/configuration")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <ConfigurationCenterPage />
      </RequirePlatform>
    </AppShell>
  ),
});
