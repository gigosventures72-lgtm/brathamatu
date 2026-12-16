import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequirePermission, RequireTenant } from "@/components/Guards";
import { PosSupplierProfilePage } from "@/features/pos/PosSupplierProfilePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/suppliers/$supplierId")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <RequirePermission permission="pos.manage">
          <PosSupplierProfilePage />
        </RequirePermission>
      </RequireTenant>
    </AppShell>
  ),
});
