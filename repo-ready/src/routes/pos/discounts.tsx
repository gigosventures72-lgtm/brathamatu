import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosDiscountsPage } from "@/features/pos/PosDiscountsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/discounts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosDiscountsPage />
      </RequireTenant>
    </AppShell>
  ),
});
