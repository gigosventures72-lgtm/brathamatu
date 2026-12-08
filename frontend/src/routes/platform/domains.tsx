import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformDomainsPage } from "@/features/platform/PlatformDomainsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/domains")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="domain.manage">
          <PlatformDomainsPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
