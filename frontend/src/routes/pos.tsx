import { createFileRoute, redirect } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";

// /pos is the legacy POS workspace entry — the unified workspace lives at /app.
export const Route = createFileRoute("/pos")({
  ssr: false,
  beforeLoad: () => {
    requireAuth();
    throw redirect({ to: "/app", replace: true });
  },
});
