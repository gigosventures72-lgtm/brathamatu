import { createFileRoute } from "@tanstack/react-router";
import { redirectIfAuthed } from "@/app/routeGuards";
import { ResetPasswordPage } from "@/features/auth/ResetPasswordPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/reset-password")({
  ssr: false,
  beforeLoad: redirectIfAuthed,
  validateSearch: (search: Record<string, unknown>) => ({
    token: typeof search.token === "string" ? search.token : "",
    email: typeof search.email === "string" ? search.email : "",
  }),
  component: ResetPasswordRoute,
});

function ResetPasswordRoute() {
  const { token, email } = Route.useSearch();
  return <ResetPasswordPage token={token} email={email} />;
}
