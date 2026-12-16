import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PortalOrdersPage } from "@/features/portal/PortalOrdersPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/portal/orders")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PortalOrdersPage,
});
