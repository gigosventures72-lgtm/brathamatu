import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  PosDiscountDialog,
  type DiscountCartLine,
} from "../features/pos/PosDiscountDialog";

vi.mock("../lib/pos/hooks", () => ({
  usePosDiscountRequests: () => ({ data: [], isLoading: false, refetch: vi.fn() }),
  useCreatePosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useApprovePosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useRejectPosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
  useCancelPosDiscountRequest: () => ({ mutate: vi.fn(), isPending: false }),
}));

const cart: DiscountCartLine[] = [
  {
    variant_id: "variant-1",
    product_name: "Sugar 1kg",
    quantity: 2,
    unit_price: 150,
    options: [],
  },
];

function renderDialog(allowanceExhausted: boolean) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <PosDiscountDialog
        tenantId="tenant-1"
        terminalId="terminal-1"
        cart={cart}
        canApprove={false}
        open={true}
        onOpenChange={vi.fn()}
        applied={null}
        onApply={vi.fn()}
        onRemoveApplied={vi.fn()}
        allowanceExhausted={allowanceExhausted}
      />
    </QueryClientProvider>,
  );
}

describe("PosDiscountDialog discount allowance", () => {
  it("keeps the request action available while the allowance is unused", () => {
    renderDialog(false);

    expect(screen.getByRole("button", { name: "Request discount" })).toBeEnabled();
    expect(
      screen.queryByText(/Only one discounted sale is permitted per cashier shift/),
    ).not.toBeInTheDocument();
  });

  it("shows the limit message and disables new requests when exhausted", () => {
    renderDialog(true);

    expect(
      screen.getByText(/Only one discounted sale is permitted per cashier shift/),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request discount" })).toBeDisabled();
  });
});
