import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterPage } from "../features/auth/RegisterPage";

vi.mock("@tanstack/react-router", async () => {
  const actual =
    await vi.importActual<typeof import("@tanstack/react-router")>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ children }: { children: React.ReactNode }) => <a href="/login">{children}</a>,
  };
});

function renderRegister() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <RegisterPage />
    </QueryClientProvider>,
  );
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const taxonomyResponse = {
  version: "1.0.0",
  categories: [
    {
      stable_key: "retail-grocery",
      slug: "retail-grocery",
      parent_slug: null,
      name: "Retail and grocery",
      description: "Retail",
      icon: null,
      suggested_capabilities: [],
      required_onboarding_questions: [],
      configuration_pack_refs: [],
      suggested_catalogue_attributes: [],
      risk_classification: "low",
    },
    {
      stable_key: "retail-grocery-supermarkets-and-hypermarkets",
      slug: "retail-grocery-supermarkets-and-hypermarkets",
      parent_slug: "retail-grocery",
      name: "Supermarkets and hypermarkets",
      description: "Large-format grocery retail",
      icon: null,
      suggested_capabilities: [],
      required_onboarding_questions: [],
      configuration_pack_refs: [],
      suggested_catalogue_attributes: [],
      risk_classification: "low",
    },
    {
      stable_key: "restaurants-food-service",
      slug: "restaurants-food-service",
      parent_slug: null,
      name: "Restaurants and food service",
      description: "Food-service businesses",
      icon: null,
      suggested_capabilities: [],
      required_onboarding_questions: [],
      configuration_pack_refs: [],
      suggested_catalogue_attributes: [],
      risk_classification: "low",
    },
    {
      stable_key: "restaurants-food-service-cafes",
      slug: "restaurants-food-service-cafes",
      parent_slug: "restaurants-food-service",
      name: "Cafes",
      description: "Cafe businesses",
      icon: null,
      suggested_capabilities: [],
      required_onboarding_questions: [],
      configuration_pack_refs: [],
      suggested_catalogue_attributes: [],
      risk_classification: "low",
    },
  ],
};

const suggestionResponse = {
  suggestion: {
    slug: "greenvalley",
    subdomain: "greenvalley.communitygroup.co.ke",
    url: `${window.location.origin}/greenvalley`,
    available: true,
  },
  base_domain: "communitygroup.co.ke",
};

async function fillDetailsStep() {
  await userEvent.type(screen.getByLabelText("Business name"), "Green Valley Supermarket");
  const categorySelect = await screen.findByLabelText("Business category");
  const subcategorySelect = screen.getByLabelText("Business subcategory");
  expect(subcategorySelect).toBeDisabled();
  await userEvent.selectOptions(categorySelect, "retail-grocery");
  expect(subcategorySelect).toBeEnabled();
  expect(screen.getByRole("option", { name: "Supermarkets and hypermarkets" })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "Cafes" })).not.toBeInTheDocument();
  await userEvent.selectOptions(categorySelect, "restaurants-food-service");
  expect(subcategorySelect).not.toHaveDisplayValue("Supermarkets and hypermarkets");
  expect(screen.getByRole("option", { name: "Cafes" })).toBeInTheDocument();
  await userEvent.selectOptions(categorySelect, "retail-grocery");
  await userEvent.selectOptions(subcategorySelect, "retail-grocery-supermarkets-and-hypermarkets");
  await userEvent.click(screen.getByRole("radio", { name: "Stock-taking + POS" }));
  await userEvent.type(screen.getByLabelText("Owner’s full name"), "Jane Mwangi");
  await userEvent.type(screen.getByLabelText("Owner’s email"), "jane@example.com");
  expect(screen.queryByLabelText("Operating mode")).not.toBeInTheDocument();
  expect(screen.getByText(/Operating mode is set to/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Password"), "ValidPass1!");
  await userEvent.type(screen.getByLabelText("Confirm password"), "ValidPass1!");
  await userEvent.click(screen.getByRole("button", { name: /^continue$/i }));
}

describe("RegisterPage", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("registers a business, reserves its suggested address and verifies the owner email", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(taxonomyResponse))
      .mockResolvedValueOnce(jsonResponse(suggestionResponse))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            attempt_uuid: "01J9Z000000000000000000000",
            slug: "greenvalley",
            subdomain: "greenvalley.communitygroup.co.ke",
            url: `${window.location.origin}/greenvalley`,
            expires_at: "2099-01-01T00:00:00Z",
          },
          201,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({ completed: true, tenant_uuid: "01J9Z000000000000000000001" }),
      );

    renderRegister();
    await fillDetailsStep();

    const slugInput = await screen.findByLabelText("Workspace address");
    await waitFor(() => expect(slugInput).toHaveValue("greenvalley"));
    expect(screen.getByText(`${window.location.origin}/greenvalley`)).toBeInTheDocument();
    expect(await screen.findByText("Available")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /reserve address & continue/i }));

    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Verification code"), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify and create workspace/i }));

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready" }),
    ).toBeInTheDocument();
    expect(screen.getByText(`${window.location.origin}/greenvalley`)).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));

    const [, registrationRequest] = fetchMock.mock.calls[2];
    expect(JSON.parse(String(registrationRequest?.body))).toMatchObject({
      business_name: "Green Valley Supermarket",
      owner_email: "jane@example.com",
      operating_mode: "brathamatu_pos",
      module_selection: "both",
      industry: "Supermarkets and hypermarkets",
      activity_category_slugs: ["retail-grocery-supermarkets-and-hypermarkets"],
      slug: "greenvalley",
      domain_accepted: true,
    });
    expect(registrationRequest?.headers).toMatchObject({ "Idempotency-Key": expect.any(String) });
  }, 15_000);

  it("validates a manually edited address before submitting", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse(taxonomyResponse))
      .mockResolvedValueOnce(jsonResponse(suggestionResponse))
      .mockResolvedValueOnce(
        jsonResponse({ available: false, slug: "greenvalleymart", generated: true }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ available: true, slug: "greenvalley2", generated: true }),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            attempt_uuid: "01J9Z000000000000000000000",
            slug: "greenvalley2",
            subdomain: "greenvalley2.communitygroup.co.ke",
            url: `${window.location.origin}/greenvalley2`,
            expires_at: "2099-01-01T00:00:00Z",
          },
          201,
        ),
      );

    renderRegister();
    await fillDetailsStep();

    const slugInput = await screen.findByLabelText("Workspace address");
    await waitFor(() => expect(slugInput).toHaveValue("greenvalley"));

    fireEvent.change(slugInput, { target: { value: "GreenValleyMart!" } });
    expect(await screen.findByText("This address is already taken.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reserve address & continue/i })).toBeDisabled();

    fireEvent.change(slugInput, { target: { value: "greenvalley2" } });
    await waitFor(() => expect(screen.getByText("Available")).toBeInTheDocument());
    expect(screen.getByText(`${window.location.origin}/greenvalley2`)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /reserve address & continue/i }));

    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    const [, registrationRequest] = fetchMock.mock.calls[4];
    expect(JSON.parse(String(registrationRequest?.body))).toMatchObject({ slug: "greenvalley2" });
  }, 15_000);

  it("completes registration with a Google-authenticated session", async () => {
    sessionStorage.setItem("brathamatu.google_register", "1");
    localStorage.setItem("brathamatu.auth.token", "google-token");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/me")) {
        return jsonResponse({
          id: "user-1",
          name: "Jane Google",
          email: "jane@google.com",
          email_verified_at: "2026-01-01T00:00:00Z",
          must_change_password: false,
          created_at: "2026-01-01T00:00:00Z",
          roles: [],
          permissions: [],
          tenants: [],
          current_tenant: null,
        });
      }
      if (url.includes("industry-taxonomy")) return jsonResponse(taxonomyResponse);
      if (url.includes("domains/suggestion")) return jsonResponse(suggestionResponse);
      if (url.includes("domains/availability")) {
        return jsonResponse({ available: true, slug: "greenvalley", generated: true });
      }
      if (url.includes("workspace-registrations")) {
        return jsonResponse(
          {
            completed: true,
            tenant_uuid: "tenant-1",
            slug: "greenvalley",
            url: `${window.location.origin}/greenvalley`,
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });

    renderRegister();

    await waitFor(() =>
      expect(screen.getByLabelText("Owner’s full name")).toHaveValue("Jane Google"),
    );
    expect(screen.getAllByText("jane@google.com").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Owner’s email")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /continue with google/i })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Business name"), "Green Valley Supermarket");
    const categorySelect = await screen.findByLabelText("Business category");
    const subcategorySelect = screen.getByLabelText("Business subcategory");
    await userEvent.selectOptions(categorySelect, "retail-grocery");
    await userEvent.selectOptions(
      subcategorySelect,
      "retail-grocery-supermarkets-and-hypermarkets",
    );
    await userEvent.click(screen.getByRole("radio", { name: "Stock-taking + POS" }));
    await userEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    const slugInput = await screen.findByLabelText("Workspace address");
    await waitFor(() => expect(slugInput).toHaveValue("greenvalley"));
    await userEvent.click(screen.getByRole("button", { name: /reserve address & continue/i }));

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open your workspace/i })).toBeInTheDocument();
    expect(localStorage.getItem("brathamatu.active.tenant")).toBe("tenant-1");

    const registrationCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes("workspace-registrations"),
    );
    expect(registrationCall).toBeDefined();
    const body = JSON.parse(String(registrationCall?.[1]?.body));
    expect(body).toMatchObject({
      business_name: "Green Valley Supermarket",
      slug: "greenvalley",
      domain_accepted: true,
    });
    expect(body).not.toHaveProperty("password");
    expect(body).not.toHaveProperty("owner_email");
    expect(body).not.toHaveProperty("owner_name");
  }, 15_000);

  it("shows manual and external operating modes for stocktaking-only registration", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("industry-taxonomy")) return jsonResponse(taxonomyResponse);
      return jsonResponse({}, 404);
    });

    renderRegister();

    const stocktakingRadio = await screen.findByRole("radio", { name: "Stock-taking only" });
    expect(stocktakingRadio).toBeChecked();

    const operatingMode = screen.getByLabelText("Operating mode");
    expect(operatingMode).toHaveDisplayValue("Manual / spreadsheets");
    expect(screen.getByRole("option", { name: "External POS or ERP" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "BrathaMatu POS" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Point of sale (POS)" }));
    expect(screen.queryByLabelText("Operating mode")).not.toBeInTheDocument();
    expect(screen.getByText(/Operating mode is set to/)).toBeInTheDocument();

    await userEvent.click(stocktakingRadio);
    expect(screen.getByLabelText("Operating mode")).toHaveDisplayValue("Manual / spreadsheets");
  });

  it("offers Google sign-up on the details step", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("industry-taxonomy")) return jsonResponse(taxonomyResponse);
      return jsonResponse({}, 404);
    });

    renderRegister();

    expect(
      await screen.findByRole("button", { name: /continue with google/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });
});
