import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireTenant } from "@/components/Guards";
import { PosDocumentsPage } from "@/features/pos/PosDocumentsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/documents")({
  ssr: false,
  beforeLoad: requireAuth,
  component: () => (
    <AppShell>
      <RequireTenant>
        <PosDocumentsPage />
      </RequireTenant>
    </AppShell>
  ),
});
