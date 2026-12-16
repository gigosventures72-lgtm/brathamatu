import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PortalShopPage } from "@/features/portal/PortalShopPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/portal/shop")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PortalShopPage,
});
