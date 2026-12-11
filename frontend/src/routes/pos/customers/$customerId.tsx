import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosCustomerProfilePage } from "@/features/pos/PosCustomerProfilePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/customers/$customerId")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosCustomerProfilePage />
      </RequireTenant>
    </AppShell>
  ),
});
