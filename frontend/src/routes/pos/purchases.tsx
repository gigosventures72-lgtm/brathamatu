import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosPurchasesPage } from "@/features/pos/PosPurchasesPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/purchases")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosPurchasesPage />
      </RequireTenant>
    </AppShell>
  ),
});
