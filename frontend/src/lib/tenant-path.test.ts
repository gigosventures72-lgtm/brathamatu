import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWorkspaceContext,
  getWorkspaceContext,
  setWorkspaceContext,
  tenantSlugFromHost,
  tenantSlugFromPath,
  workspaceInnerPath,
} from "./tenant-path";

vi.mock("./api/client", () => ({
  api: { get: vi.fn() },
  setStoredTenantId: vi.fn(),
}));

describe("tenantSlugFromPath", () => {
  it("extracts a valid workspace slug", () => {
    expect(tenantSlugFromPath("/greenvalley")).toBe("greenvalley");
    expect(tenantSlugFromPath("/greenvalley/pos/terminal")).toBe("greenvalley");
    expect(tenantSlugFromPath("/SapienAgrovet/app")).toBe("sapienagrovet");
  });

  it("rejects reserved platform segments", () => {
    for (const segment of [
      "api",
      "login",
      "register",
      "app",
      "platform",
      "business",
      "pos",
      "settings",
      "download",
      "storage",
    ]) {
      expect(tenantSlugFromPath(`/${segment}/anything`)).toBeNull();
    }
  });

  it("rejects malformed and missing slugs", () => {
    expect(tenantSlugFromPath("/")).toBeNull();
    expect(tenantSlugFromPath("/a")).toBeNull();
    expect(tenantSlugFromPath("/has-dash")).toBeNull();
    expect(tenantSlugFromPath("/has_underscore")).toBeNull();
    expect(tenantSlugFromPath("/has space")).toBeNull();
  });
});

describe("tenantSlugFromHost", () => {
  it("extracts the slug from a tenant subdomain", () => {
    expect(tenantSlugFromHost("greenvalley.communitygroup.co.ke")).toBe("greenvalley");
    expect(tenantSlugFromHost("GREENVALLEY.communitygroup.co.ke:443")).toBe("greenvalley");
  });

  it("rejects the apex domain and platform subdomains", () => {
    expect(tenantSlugFromHost("communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("www.communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("api.communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("app.communitygroup.co.ke")).toBeNull();
  });

  it("rejects unrelated hosts and malformed subdomains", () => {
    expect(tenantSlugFromHost("localhost")).toBeNull();
    expect(tenantSlugFromHost("127.0.0.1")).toBeNull();
    expect(tenantSlugFromHost("example.com")).toBeNull();
    expect(tenantSlugFromHost("a.communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("has-dash.communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("deep.nested.communitygroup.co.ke")).toBeNull();
    expect(tenantSlugFromHost("login.communitygroup.co.ke")).toBeNull();
  });
});

describe("workspaceInnerPath", () => {
  it("maps the workspace root to the app dashboard", () => {
    expect(workspaceInnerPath("/greenvalley")).toBe("/app");
    expect(workspaceInnerPath("/greenvalley/")).toBe("/app");
  });

  it("preserves deep links inside the workspace", () => {
    expect(workspaceInnerPath("/greenvalley/pos/terminal")).toBe("/pos/terminal");
    expect(workspaceInnerPath("/greenvalley/business/catalogue")).toBe(
      "/business/catalogue",
    );
  });
});

describe("workspace context", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  it("round-trips the workspace the visitor entered through", () => {
    expect(getWorkspaceContext()).toBeNull();
    setWorkspaceContext({
      slug: "greenvalley",
      name: "Green Valley",
      tenant_uuid: "tenant-uuid-1",
      path: "/pos/terminal",
    });
    expect(getWorkspaceContext()).toEqual({
      slug: "greenvalley",
      name: "Green Valley",
      tenant_uuid: "tenant-uuid-1",
      path: "/pos/terminal",
    });
    clearWorkspaceContext();
    expect(getWorkspaceContext()).toBeNull();
  });

  it("ignores corrupt stored context", () => {
    sessionStorage.setItem("brathamatu.workspace.context", "{not json");
    expect(getWorkspaceContext()).toBeNull();
    sessionStorage.setItem("brathamatu.workspace.context", JSON.stringify({ slug: 1 }));
    expect(getWorkspaceContext()).toBeNull();
  });
});
