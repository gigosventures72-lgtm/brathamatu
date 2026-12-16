import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { LoginPage } from "../features/auth/LoginPage";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ children }: { children: React.ReactNode }) => <a href="/register">{children}</a>,
    useRouter: () => ({ navigate: vi.fn() }),
  };
});

function renderLogin() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <LoginPage />
    </QueryClientProvider>,
  );
}

describe("LoginPage", () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, "", "/");
    window.brathamatuDesktop = undefined;
    vi.restoreAllMocks();
  });

  it("shows client-side validation errors for empty submit", async () => {
    renderLogin();
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
  });

  it("submits valid credentials to the API", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "01J9Z000000000000000000000",
              name: "Test User",
              email: "test@example.co.ke",
              email_verified_at: null,
              created_at: "2026-11-11T00:00:00Z",
            },
            token: "1|abc",
          },
          meta: { request_id: "req-1", timestamp: "2026-11-11T00:00:00Z" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    renderLogin();
    await userEvent.type(screen.getByLabelText("Email"), "test@example.co.ke");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/auth/login");
    expect(JSON.parse(String(init?.body))).toMatchObject({ email: "test@example.co.ke" });
    // Web bearer tokens stay in memory only — never persisted to storage.
    expect(localStorage.getItem("brathamatu.auth.token")).toBeNull();
  });

  it("stores Electron login tokens through secure storage and registers the desktop device", async () => {
    const device = {
      installation_id: "fa87a559-2c96-4ff7-a418-ccfe173bb76b",
      platform: "windows" as const,
      architecture: "x64" as const,
      app_version: "0.1.0",
    };
    const setToken = vi.fn();
    const getDeviceInfo = vi.fn(() => device);
    window.brathamatuDesktop = {
      isDesktop: true,
      auth: {
        isAvailable: vi.fn(() => true),
        getToken: vi.fn(() => null),
        setToken,
        clearToken: vi.fn(),
      },
      device: { getInfo: getDeviceInfo },
      notify: vi.fn(async () => ({ supported: true })),
      print: vi.fn(async () => {}),
      reportSyncState: vi.fn(),
      updates: {
        check: vi.fn(async () => null),
        install: vi.fn(async () => {}),
      },
    };
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "01J9Z000000000000000000000",
              name: "Test User",
              email: "test@example.co.ke",
              email_verified_at: null,
              created_at: "2026-11-11T00:00:00Z",
            },
            token: "1|abc",
          },
          meta: { request_id: "req-1", timestamp: "2026-11-11T00:00:00Z" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderLogin();
    await userEvent.type(screen.getByLabelText("Email"), "test@example.co.ke");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(setToken).toHaveBeenCalledWith("1|abc"));
    expect(getDeviceInfo).toHaveBeenCalledOnce();
    expect(localStorage.getItem("brathamatu.auth.token")).toBeNull();
    const [, init] = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      device_name: "desktop",
      desktop_device: device,
    });
  });

  it("explains when a Google account has no BrathaMatu registration", async () => {
    window.history.replaceState({}, "", "/login?google=error&reason=account_not_found");
    renderLogin();

    expect(
      await screen.findByText(/No BrathaMatu account uses that Google email/),
    ).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("exchanges a Google callback code for a session token", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "01J9Z000000000000000000000",
              name: "Test User",
              email: "test@example.co.ke",
              email_verified_at: "2026-11-11T00:00:00Z",
              created_at: "2026-11-11T00:00:00Z",
            },
            token: "1|google",
          },
          meta: { request_id: "req-3", timestamp: "2026-11-11T00:00:00Z" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    window.history.replaceState({}, "", `/login?google_exchange=${"a".repeat(64)}`);

    renderLogin();

    await waitFor(() => expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/auth/google/exchange"));
    // The exchanged token is held in memory only, not written to storage.
    expect(localStorage.getItem("brathamatu.auth.token")).toBeNull();
  });

  it("shows the workspace name and denies sign-in for non-members", async () => {
    sessionStorage.setItem(
      "brathamatu.workspace.context",
      JSON.stringify({
        slug: "greenvalley",
        name: "Green Valley",
        tenant_uuid: "tenant-greenvalley",
        path: "/app",
      }),
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "01J9Z000000000000000000000",
              name: "Test User",
              email: "test@example.co.ke",
              email_verified_at: null,
              created_at: "2026-11-11T00:00:00Z",
              tenants: [
                {
                  id: "tenant-other",
                  name: "Other Shop",
                  status: "active",
                  operating_mode: "manual",
                },
              ],
            },
            token: "1|abc",
          },
          meta: { request_id: "req-1", timestamp: "2026-11-11T00:00:00Z" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    renderLogin();

    expect(await screen.findByText(/Green Valley workspace link/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "test@example.co.ke");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText(/does not have access to Green Valley/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /open my workspace instead/i })).toBeInTheDocument();
    // The stored tenant must never point at a workspace the user cannot enter.
    expect(localStorage.getItem("brathamatu.active.tenant")).not.toBe("tenant-greenvalley");
  });

  it("scopes the session to the workspace tenant for members", async () => {
    sessionStorage.setItem(
      "brathamatu.workspace.context",
      JSON.stringify({
        slug: "greenvalley",
        name: "Green Valley",
        tenant_uuid: "tenant-greenvalley",
        path: "/app",
      }),
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            user: {
              id: "01J9Z000000000000000000000",
              name: "Test User",
              email: "test@example.co.ke",
              email_verified_at: null,
              created_at: "2026-11-11T00:00:00Z",
              tenants: [
                {
                  id: "tenant-greenvalley",
                  name: "Green Valley",
                  status: "active",
                  operating_mode: "manual",
                },
              ],
              current_tenant: {
                id: "tenant-greenvalley",
                name: "Green Valley",
                operating_mode: "manual",
                requested_modules: ["stocktaking"],
              },
            },
            token: "1|abc",
          },
          meta: { request_id: "req-1", timestamp: "2026-11-11T00:00:00Z" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    renderLogin();

    await userEvent.type(screen.getByLabelText("Email"), "test@example.co.ke");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() =>
      expect(localStorage.getItem("brathamatu.active.tenant")).toBe("tenant-greenvalley"),
    );
    expect(sessionStorage.getItem("brathamatu.workspace.context")).toBeNull();
  });

  it("surfaces API validation errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "VALIDATION_FAILED",
            message: "The supplied data is invalid.",
            details: { email: ["These credentials do not match our records."] },
            request_id: "req-2",
          },
        }),
        { status: 422, headers: { "Content-Type": "application/json" } },
      ),
    );
    renderLogin();
    await userEvent.type(screen.getByLabelText("Email"), "test@example.co.ke");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: /sign in/i }));
    expect(
      await screen.findByText("These credentials do not match our records."),
    ).toBeInTheDocument();
  });
});
