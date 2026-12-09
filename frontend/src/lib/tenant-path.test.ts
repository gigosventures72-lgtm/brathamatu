import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearWorkspaceContext,
  getWorkspaceContext,
  setWorkspaceContext,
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
