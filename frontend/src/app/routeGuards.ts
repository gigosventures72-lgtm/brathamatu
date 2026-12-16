import { redirect } from "@tanstack/react-router";
import { hasAuthSession } from "../lib/api/client";

// Route guards carried over unchanged from the original code-based router.
export function requireAuth(
  context?: { location?: { href?: string; pathname: string } },
) {
  if (!hasAuthSession()) {
    const href =
      context?.location?.href ??
      context?.location?.pathname ??
      (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/app");
    throw redirect({
      to: "/login",
      search: { redirect: href },
    });
  }
}

export function redirectIfAuthed() {
  if (hasAuthSession()) throw redirect({ to: "/app" });
}
