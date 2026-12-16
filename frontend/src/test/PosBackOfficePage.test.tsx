import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PosBackOfficePage } from "../features/pos/PosBackOfficePage";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: React.ReactNode; to?: string }) => (
    <a href={typeof props.to === "string" ? props.to : "#"}>{children}</a>
  ),
}));

vi.mock("../lib/auth/hooks", () => ({
  useCurrentUser: () => ({
    data: {
      current_tenant: { id: "tenant-1" },
      permissions: [
        "pos.sales.create",
        "pos.sales.view",
        "pos.manage",
        "pos.refund.create",
        "pos.discount.approve",
        "pos.shift.open",
        "pos.shift.close",
        "inventory.movement.create",
      ],
    },
    isLoading: false,
  }),
  useBranches: () => ({ data: [] }),
  useProducts: () => ({ data: { products: [] } }),
}));

vi.mock("../lib/pos/hooks", () => ({
  usePosShifts: () => ({ data: { shifts: [], pagination: { total: 0 } }, isLoading: false }),
  useClosePosShift: () => ({ mutate: vi.fn(), isPending: false }),
  useReconcilePosShift: () => ({ mutate: vi.fn(), isPending: false }),
  usePosShiftReconciliation: () => ({ data: null, isLoading: false }),
  usePosReturns: () => ({ data: { returns: [], pagination: { total: 0 } }, isLoading: false }),
  useCreatePosReturn: () => ({ mutate: vi.fn(), isPending: false }),
  usePosSales: () => ({ data: { sales: [], pagination: { total: 0 } }, isLoading: false }),
  usePosDailySummary: () => ({ data: null, isLoading: false }),
  usePosSummary: () => ({ data: null, isLoading: false }),
  usePosCashDifferences: () => ({
    data: { differences: [], pagination: { total: 0 } },
    isLoading: false,
  }),
  useApprovePosCashDifference: () => ({ mutate: vi.fn(), isPending: false }),
  usePosFraudIncidents: () => ({
    data: { incidents: [], pagination: { total: 0 } },
    isLoading: false,
  }),
  usePosSuppliers: () => ({ data: { suppliers: [] }, isLoading: false }),
  useCreatePosCustomer: () => ({ mutate: vi.fn(), isPending: false }),
  useCreatePosSupplier: () => ({ mutate: vi.fn(), isPending: false }),
  useCreatePosPurchase: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdatePosPurchase: () => ({ mutate: vi.fn(), isPending: false }),
  useCreatePosTransfer: () => ({ mutate: vi.fn(), isPending: false }),
}));

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PosBackOfficePage />
    </QueryClientProvider>,
  );
}

describe("PosBackOfficePage", () => {
  it("renders the header, quick access links and the shift and return panels", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "POS Back Office" })).toBeInTheDocument();

    // Quick access exposes the everyday workspaces (each also appears in
    // the full tools directory, so match any rendered link).
    const salesLinks = screen.getAllByRole("link", { name: /Sales history/ });
    expect(salesLinks.some((link) => link.getAttribute("href") === "/pos/sales")).toBe(true);
    const discountLinks = screen.getAllByRole("link", { name: /Discounts/ });
    expect(discountLinks.some((link) => link.getAttribute("href") === "/pos/discounts")).toBe(true);

    // Panels exist as collapsed rows ("Shifts" also appears as a tool link).
    expect(screen.getAllByText("Shifts").length).toBeGreaterThan(0);
    expect(screen.getByText("Process return")).toBeInTheDocument();
  });

  it("lists every POS tool in the directory, filtered by permission", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "All POS tools" })).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Sell at the till/ })[0],
    ).toHaveAttribute("href", "/pos/terminal");
    expect(
      screen.getAllByRole("link", { name: /Credit & collections/ })[0],
    ).toHaveAttribute("href", "/pos/credit");
    expect(
      screen.getAllByRole("link", { name: /Suspicious activity/ })[0],
    ).toHaveAttribute("href", "/pos/fraud");
  });

  it("does not render quick-create forms that moved to dedicated workspaces", () => {
    renderPage();

    expect(screen.queryByText("New customer")).not.toBeInTheDocument();
    expect(screen.queryByText("New supplier")).not.toBeInTheDocument();
    expect(screen.queryByText("Record purchase")).not.toBeInTheDocument();
    expect(screen.queryByText("New transfer")).not.toBeInTheDocument();
  });

  it("expands a panel and collapses again on cancel", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(screen.getByRole("button", { name: /Process return/ }));
    expect(await screen.findByLabelText("Sale")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Sale")).not.toBeInTheDocument();
  });
});
