import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { TenantAuditPage } from "@/features/tenant/TenantAuditPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/audit")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <TenantAuditPage />
      </RequireTenant>
    </AppShell>
  ),
});
