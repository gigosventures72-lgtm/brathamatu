import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CataloguePage } from "../features/catalogue/CataloguePage";
import { ApiError } from "../lib/api/client";
import { FORM_SUBMISSION_SUCCESS_EVENT } from "../lib/form-events";

const mocks = vi.hoisted(() => ({
  createProduct: vi.fn(),
}));

vi.mock("../lib/auth/hooks", () => ({
  useCurrentUser: () => ({
    data: {
      current_tenant: { id: "tenant-1" },
      permissions: ["catalogue.view", "catalogue.create"],
    },
    isLoading: false,
  }),
  useCatalogueSummary: () => ({ data: undefined }),
  useProducts: () => ({
    data: {
      products: [],
      pagination: { current_page: 1, per_page: 24, total: 0, last_page: 1 },
    },
    isLoading: false,
  }),
  useProductCategories: () => ({ data: [] }),
  useTenantActivities: () => ({ data: [] }),
  useUnitDirectory: () => ({
    data: {
      units: [
        { code: "piece", name: "Piece" },
        { code: "carton", name: "Carton" },
      ],
    },
  }),
  useCreateProduct: () => ({ mutate: mocks.createProduct, isPending: false }),
  useUploadProductImage: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateProductCategory: () => ({ mutate: vi.fn(), isPending: false }),
  useDiscontinueProduct: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateProduct: () => ({ mutate: vi.fn(), isPending: false }),
}));

function renderCatalogue() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <CataloguePage />
    </QueryClientProvider>,
  );
}

async function openProductForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /Add a product/ }));
  await screen.findByRole("dialog");
}

function changeField(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("Catalogue product creation", () => {
  beforeEach(() => {
    mocks.createProduct.mockReset();
  });

  it("clears every product field only after creation succeeds", async () => {
    const user = userEvent.setup();
    mocks.createProduct.mockImplementation((_input, callbacks) => {
      callbacks.onSuccess({ name: "Green Tea" });
    });
    renderCatalogue();
    await openProductForm(user);

    changeField("Product name", "Green Tea");
    changeField("SKU", "TEA-001");
    changeField("Variant name", "500 g");
    changeField("Brand", "Valley");
    changeField("Category", "Tea");
    changeField("Barcode", "123456789");
    expect(screen.getByLabelText("Base unit")).toHaveValue("piece");
    expect(
      screen.getByLabelText("Base unit").querySelector('option[value="carton"]'),
    ).toHaveTextContent("Carton (carton)");
    expect(
      screen.getByLabelText("Packaging unit").querySelector('option[value="carton"]'),
    ).toHaveTextContent("Carton (carton)");
    await user.selectOptions(screen.getByLabelText("Packaging unit"), "carton");
    changeField("Base units per pack", "12");
    changeField("Cost price (KSh)", "150");
    changeField("Selling price (KSh)", "220");
    await user.click(screen.getByRole("button", { name: "Add product" }));

    expect(await screen.findByText("Green Tea added to the catalogue.")).toBeInTheDocument();
    expect(mocks.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        packaging_unit: "carton",
        selling_price: 220,
      }),
      expect.any(Object),
    );
    // The api client dispatches this on successful mutations; the mocked
    // mutation bypasses it, so emit it to close the dialog like production.
    act(() => window.dispatchEvent(new Event(FORM_SUBMISSION_SUCCESS_EVENT)));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await openProductForm(user);
    for (const label of ["Product name", "SKU", "Variant name", "Brand", "Category", "Barcode"]) {
      expect(screen.getByLabelText(label), label).toHaveValue("");
    }
    expect(screen.getByLabelText("Base unit")).toHaveValue("piece");
    expect(screen.getByLabelText("Packaging unit")).toHaveValue("");
    expect((screen.getByLabelText("Base units per pack") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Cost price (KSh)") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Selling price (KSh)") as HTMLInputElement).value).toBe("");
  }, 20_000);

  it("preserves entered values and shows field errors when creation fails", async () => {
    const user = userEvent.setup();
    mocks.createProduct.mockImplementation((_input, callbacks) => {
      callbacks.onError(
        new ApiError(422, "VALIDATION_FAILED", "The submitted data is invalid.", {
          sku: ["This SKU is already in use."],
        }),
      );
    });
    renderCatalogue();
    await openProductForm(user);

    changeField("Product name", "Green Tea");
    changeField("SKU", "TEA-001");
    await user.click(screen.getByRole("button", { name: "Add product" }));

    expect(await screen.findByText("This SKU is already in use.")).toBeInTheDocument();
    expect(screen.getByText("The submitted data is invalid.")).toBeInTheDocument();
    expect(screen.getByLabelText("Product name")).toHaveValue("Green Tea");
    expect(screen.getByLabelText("SKU")).toHaveValue("TEA-001");
  }, 20_000);
});
