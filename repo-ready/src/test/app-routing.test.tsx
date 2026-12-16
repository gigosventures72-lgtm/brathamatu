import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
function makeRouter() {
  return createRouter({ routeTree, context: { queryClient: new QueryClient() } });
}

type RouteInfo = { options: { beforeLoad?: unknown }; parentRoute?: { id: string } };
const routesById = (router: ReturnType<typeof makeRouter>) =>
  router.routesById as unknown as Record<string, RouteInfo | undefined>;

describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const matches = makeRouter().matchRoutes("/");
    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("serves the public homepage at / without a sign-in redirect", () => {
    const router = makeRouter();
    const home = router.matchRoutes("/").at(-1);
    expect(home?.routeId).toBe("/");
    expect(routesById(router)["/"]?.options.beforeLoad).toBeUndefined();
  });

  it("keeps every workspace page flat under the root so route IDs equal their URLs", () => {
    const router = makeRouter();
    for (const path of [
      "/download",
      "/platform/devices",
      "/platform/releases",
      "/pos/terminals",
      "/business/stocktaking/$jobId/review",
      "/platform/marketing/leads/$leadId",
      "/business/catalogue/products/$productId",
    ]) {
      const leaf = router.matchRoutes(path).at(-1);
      expect(leaf?.routeId).toBe(path);
      expect(routesById(router)[path]?.parentRoute?.id).toBe(rootRouteId);
    }
  });

  it("keeps downloads public and release management behind authentication", () => {
    const router = makeRouter();
    expect(router.matchRoutes("/download").at(-1)?.routeId).toBe("/download");
    expect(routesById(router)["/download"]?.options.beforeLoad).toBeUndefined();

    expect(router.matchRoutes("/platform/releases").at(-1)?.routeId).toBe("/platform/releases");
    expect(routesById(router)["/platform/releases"]?.options.beforeLoad).toBeTypeOf("function");

    expect(router.matchRoutes("/platform/devices").at(-1)?.routeId).toBe("/platform/devices");
    expect(routesById(router)["/platform/devices"]?.options.beforeLoad).toBeTypeOf("function");
  });

  it("still requires sign-in for workspace pages", () => {
    const router = makeRouter();
    expect(router.matchRoutes("/app").at(-1)?.routeId).toBe("/app");
    expect(routesById(router)["/app"]?.options.beforeLoad).toBeTypeOf("function");
  });

  it("keeps every POS workspace destination flat, authenticated and routed", () => {
    const router = makeRouter();
    for (const path of [
      "/pos/terminal",
      "/pos/sales",
      "/pos/stocktake",
      "/pos/transfers",
      "/pos/purchases",
      "/pos/suppliers",
      "/pos/customers",
      "/pos/back-office",
      "/pos/shifts",
      "/pos/terminals",
      "/pos/configuration",
      "/business/inventory/alerts",
      "/business/stocktaking/assignments",
      "/business/stocktaking/counts",
      "/business/stocktaking/reviews",
    ]) {
      const leaf = router.matchRoutes(path).at(-1);
      expect(leaf?.routeId).toBe(path);
      const route = routesById(router)[path];
      expect(route?.parentRoute?.id).toBe(rootRouteId);
      expect(route?.options.beforeLoad).toBeTypeOf("function");
    }
  });

  it("redirects the legacy /pos entry into the unified workspace", () => {
    const router = makeRouter();
    const leaf = router.matchRoutes("/pos").at(-1);
    expect(leaf?.routeId).toBe("/pos");
    expect(routesById(router)["/pos"]?.options.beforeLoad).toBeTypeOf("function");
  });
});
