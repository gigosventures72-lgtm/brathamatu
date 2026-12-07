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
  usePosShifts: () => ({ data: [], isLoading: false }),
  useClosePosShift: () => ({ mutate: vi.fn(), isPending: false }),
  useReconcilePosShift: () => ({ mutate: vi.fn(), isPending: false }),
  usePosShiftReconciliation: () => ({ data: null, isLoading: false }),
  usePosReturns: () => ({ data: [], isLoading: false }),
  useCreatePosReturn: () => ({ mutate: vi.fn(), isPending: false }),
  usePosSales: () => ({ data: [], isLoading: false }),
  usePosDiscountPolicies: () => ({ data: [], isLoading: false }),
  usePosDiscountRequests: () => ({ data: [], isLoading: false, refetch: vi.fn() }),
  useCreatePosDiscountPolicy: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdatePosDiscountPolicy: () => ({ mutate: vi.fn(), isPending: false }),
  useApprovePosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useRejectPosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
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
  it("renders the header and the shift, return and discount panels", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "POS Back Office" })).toBeInTheDocument();
    expect(screen.getByText(/Oversee shifts, process returns/)).toBeInTheDocument();

    // Panels exist as collapsed rows.
    expect(screen.getByText("Shifts")).toBeInTheDocument();
    expect(screen.getByText("Process return")).toBeInTheDocument();
    expect(screen.getByText("Discounts & approvals")).toBeInTheDocument();
  });

  it("no longer lists operational modules that live on the dashboard", () => {
    renderPage();

    expect(screen.queryByText("New customer")).not.toBeInTheDocument();
    expect(screen.queryByText("New supplier")).not.toBeInTheDocument();
    expect(screen.queryByText("Record purchase")).not.toBeInTheDocument();
    expect(screen.queryByText("New transfer")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Customers/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Stock transfers/ })).not.toBeInTheDocument();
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
