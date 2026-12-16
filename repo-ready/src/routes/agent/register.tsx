import { createFileRoute } from "@tanstack/react-router";
import { redirectIfAuthed } from "@/app/routeGuards";
import { AgentRegisterPage } from "@/features/auth/AgentRegisterPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/agent/register")({
  ssr: false,
  beforeLoad: redirectIfAuthed,
  component: AgentRegisterPage,
});
