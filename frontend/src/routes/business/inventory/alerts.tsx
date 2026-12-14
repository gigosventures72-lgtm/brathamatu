import { createFileRoute, redirect } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";

// Alerts now live inside the Inventory page tab; keep this route as a redirect.
export const Route = createFileRoute("/business/inventory/alerts")({
  ssr: false,
  beforeLoad: () => {
    requireAuth();
    throw redirect({ to: "/business/inventory", search: { tab: "alerts" }, replace: true });
  },
});
