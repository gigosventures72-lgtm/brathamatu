import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { DataImportsPage } from "@/features/imports/DataImportsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/imports")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <DataImportsPage />
      </RequireTenant>
    </AppShell>
  ),
});
