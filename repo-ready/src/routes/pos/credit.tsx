import { createFileRoute, redirect } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";

// Credit sales merged into the sales history page — keep the old URL working.
export const Route = createFileRoute("/pos/credit")({
  ssr: false,
  beforeLoad: () => {
    requireAuth();
    throw redirect({ to: "/pos/sales", replace: true });
  },
});
