import { createFileRoute, Navigate } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { PageLoader } from "@/components/ui";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { useCurrentUser } from "@/lib/auth/hooks";
import { isPortalOnlyUser } from "@/lib/auth/permissions";

function AppEntry() {
  const { data: user, isLoading } = useCurrentUser();
  if (isLoading) return <PageLoader />;
  if (isPortalOnlyUser(user ?? {})) return <Navigate to="/portal" replace />;
  return (
    <AppShell>
      <DashboardPage />
    </AppShell>
  );
}

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/app")({
  ssr: false,
  beforeLoad: requireAuth,
  component: AppEntry,
});
