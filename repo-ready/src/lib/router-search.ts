import { useSearch } from "@tanstack/react-router";

/**
 * Reads the current URL search params. Returns an empty object when no router
 * is mounted (e.g. component tests that render pages without a RouterProvider).
 */
export function useRouteSearch(): Record<string, unknown> {
  try {
    return (useSearch({ strict: false }) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}
