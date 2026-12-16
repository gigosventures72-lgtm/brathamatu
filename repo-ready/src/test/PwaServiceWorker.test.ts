import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const serviceWorkerSource = readFileSync(resolve(process.cwd(), "public", "sw.js"), "utf8");

type FetchRequest = {
  method: string;
  url: string;
  mode: string;
  destination: string;
};

type FetchEvent = {
  request: FetchRequest;
  respondWith: (response: Promise<Response>) => void;
};

function loadServiceWorker(fetcher: typeof fetch) {
  const handlers = new Map<string, (event: FetchEvent) => void>();
  const assetCache = {
    match: vi.fn(async () => undefined),
    put: vi.fn(async () => undefined),
  };
  const caches = {
    open: vi.fn(async () => assetCache),
    match: vi.fn(async () => new Response("offline page")),
    keys: vi.fn(async () => []),
    delete: vi.fn(async () => true),
  };
  const self = {
    location: new URL("https://brathamatu.test/sw.js"),
    clients: { claim: vi.fn(async () => undefined) },
    addEventListener: vi.fn((name: string, handler: (event: FetchEvent) => void) => {
      handlers.set(name, handler);
    }),
  };

  runInNewContext(serviceWorkerSource, { self, caches, fetch: fetcher, URL, Response });
  return { handlers, assetCache, caches };
}

function makeFetchEvent(url: string, options: Partial<FetchRequest> = {}) {
  let response: Promise<Response> | undefined;
  const event: FetchEvent = {
    request: {
      method: "GET",
      url,
      mode: "cors",
      destination: "",
      ...options,
    },
    respondWith: (nextResponse) => {
      response = nextResponse;
    },
  };
  return { event, getResponse: () => response };
}

describe("PWA service worker", () => {
  it("does not intercept API requests or tenant-upload paths", () => {
    const fetcher = vi.fn<typeof fetch>();
    const worker = loadServiceWorker(fetcher);
    const onFetch = worker.handlers.get("fetch");
    if (!onFetch) throw new Error("Fetch handler was not registered");

    const apiRequest = makeFetchEvent("https://brathamatu.test/api/v1/tenant/products");
    onFetch(apiRequest.event);
    const tenantImage = makeFetchEvent(
      "https://brathamatu.test/storage/tenant-logo-Abcdef123.png",
      { destination: "image" },
    );
    onFetch(tenantImage.event);

    expect(apiRequest.getResponse()).toBeUndefined();
    expect(tenantImage.getResponse()).toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
    expect(worker.assetCache.put).not.toHaveBeenCalled();
  });

  it("caches only successful versioned application assets", async () => {
    const response = new Response("bundle", {
      headers: { "Content-Type": "text/javascript" },
    });
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response);
    const worker = loadServiceWorker(fetcher);
    const onFetch = worker.handlers.get("fetch");
    if (!onFetch) throw new Error("Fetch handler was not registered");

    const assetRequest = makeFetchEvent("https://brathamatu.test/assets/app-Abcdef123.js", {
      destination: "script",
    });
    onFetch(assetRequest.event);

    await assetRequest.getResponse();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(worker.assetCache.put).toHaveBeenCalledTimes(1);
  });

  it("serves the offline page for failed document navigations", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
    const worker = loadServiceWorker(fetcher);
    const onFetch = worker.handlers.get("fetch");
    if (!onFetch) throw new Error("Fetch handler was not registered");

    const navigation = makeFetchEvent("https://brathamatu.test/business/stocktaking", {
      mode: "navigate",
    });
    onFetch(navigation.event);

    expect(await (await navigation.getResponse())?.text()).toBe("offline page");
    expect(worker.caches.match).toHaveBeenCalledWith("/offline.html");
    expect(fetcher).toHaveBeenCalledWith(expect.anything(), { cache: "no-store" });
  });
});
