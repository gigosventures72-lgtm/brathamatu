import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PortalReceiptsPage } from "@/features/portal/PortalReceiptsPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/portal/receipts")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PortalReceiptsPage,
});
