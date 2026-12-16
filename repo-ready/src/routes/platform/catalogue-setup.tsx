import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePlatform } from "@/components/Guards";
import { PlatformCatalogueSetupRequestsPage } from "@/features/platform/PlatformCatalogueSetupRequestsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/catalogue-setup")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <PlatformCatalogueSetupRequestsPage />
      </RequirePlatform>
    </AppShell>
  ),
});
