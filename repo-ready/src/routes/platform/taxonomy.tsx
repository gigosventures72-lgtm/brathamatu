import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequirePlatform } from "@/components/Guards";
import { PlatformTaxonomyPage } from "@/features/platform/PlatformTaxonomyPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/taxonomy")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequirePlatform>
        <RequirePermission permission="industry.taxonomy.manage">
          <PlatformTaxonomyPage />
        </RequirePermission>
      </RequirePlatform>
    </AppShell>
  ),
});
