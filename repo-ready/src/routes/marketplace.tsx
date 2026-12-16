import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { MarketplacePage } from "@/features/marketplace/MarketplacePage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/marketplace")({
  ssr: false,
  beforeLoad: requireAuth,
  component: MarketplacePage,
});
