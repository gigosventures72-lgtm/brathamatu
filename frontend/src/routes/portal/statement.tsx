import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PortalStatementPage } from "@/features/portal/PortalStatementPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/portal/statement")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PortalStatementPage,
});
