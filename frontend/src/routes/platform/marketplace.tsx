import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PlatformMarketplacePage } from "@/features/marketplace/PlatformMarketplacePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/platform/marketplace")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PlatformMarketplacePage,
});
