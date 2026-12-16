import { redirect } from "@tanstack/react-router";
import { hasAuthSession } from "../lib/api/client";

// Route guards carried over unchanged from the original code-based router.
export function requireAuth() {
  if (!hasAuthSession()) throw redirect({ to: "/login" });
}

export function redirectIfAuthed() {
  if (hasAuthSession()) throw redirect({ to: "/app" });
}
