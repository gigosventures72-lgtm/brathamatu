import { createFileRoute, redirect } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";

// Debtors now live inside the Customers page as a tab; keep this route as a redirect.
export const Route = createFileRoute("/pos/credit-customers")({
  ssr: false,
  beforeLoad: () => {
    requireAuth();
    throw redirect({
      to: "/pos/customers",
      search: { tab: "debts" },
      replace: true,
    });
  },
});
