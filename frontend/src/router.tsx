import { MutationCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { toast } from "sonner";
import { routeTree } from "./routeTree.gen";
import { ApiError, onAuthCleared } from "./lib/api/client";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  // Defaults carried over from the original BrathaMatu frontend entry (src/main.tsx).
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onError: (error) => {
        if (typeof window === "undefined") return;
        // 401s are handled by the auth layer (token cleared, guards redirect).
        if (error instanceof ApiError && error.status === 401) return;
        const message =
          error instanceof ApiError
            ? (Object.values(error.details).flat()[0] ?? error.message)
            : error instanceof Error
              ? error.message
              : "Something went wrong. Please try again.";
        toast.error(message);
      },
      onSuccess: (_data, _variables, _context, mutation) => {
        if (typeof window === "undefined") return;
        const successMessage = mutation.options.meta?.successMessage;
        if (typeof successMessage === "string" && successMessage) {
          toast.success(successMessage);
        }
      },
    }),
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
        // Serve cached data for 30s so navigating between pages doesn't
        // refetch every query; mutations still invalidate on write.
        staleTime: 30_000,
      },
    },
  });

  // Wipe the query cache whenever credentials are cleared (logout, 401,
  // account switch) so cached tenant data can never leak into a new session.
  if (typeof window !== "undefined") {
    onAuthCleared(() => queryClient.clear());
  }

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
