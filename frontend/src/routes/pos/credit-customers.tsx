import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { PosCreditCustomersPage } from "@/features/pos/PosCreditCustomersPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/pos/credit-customers")({
  ssr: false,
  beforeLoad: requireAuth,
  component: PosCreditCustomersPage,
});
