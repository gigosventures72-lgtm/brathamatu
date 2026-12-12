import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PortalDashboardPage } from "@/features/portal/PortalDashboardPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/portal")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PortalDashboardPage,
});
