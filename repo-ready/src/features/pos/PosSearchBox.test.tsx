import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { PosProduct } from "../../lib/api/pos";
import { PosSearchBox } from "./PosSearchBox";

function makeProduct(id: string, name: string, barcode?: string): PosProduct {
  return {
    id,
    name,
    image_url: null,
    brand: null,
    category: null,
    description: null,
    pos_options: [],
    status: "active",
    sku: null,
    barcode: null,
    base_unit: "piece",
    variants_count: 1,
    variants: [
      {
        id: `${id}-var`,
        name: null,
        sku: `${id}-sku`,
        status: "active",
        base_unit: "piece",
        attributes: {},
        barcodes: barcode ? [{ id: `${id}-bc`, barcode, type: "ean13", is_primary: true }] : [],
        barcode: barcode ?? null,
        selling_price: 100,
        second_price: null,
      },
    ],
  };
}

const PRODUCTS = [
  makeProduct("p1", "Bread 400g", "6000000000001"),
  makeProduct("p2", "Milk 1L"),
  makeProduct("p3", "Sugar 1kg"),
];

function Harness({
  results = PRODUCTS,
  isFetching = false,
  isError = false,
  onSelect = vi.fn(),
}: {
  results?: PosProduct[];
  isFetching?: boolean;
  isError?: boolean;
  onSelect?: (product: PosProduct, barcode?: string) => void;
}) {
  const [value, setValue] = useState("");
  const [activeIndex, setActiveIndex] = useState(-1);
  return (
    <PosSearchBox
      value={value}
      onValueChange={setValue}
      results={results}
      isFetching={isFetching}
      isError={isError}
      activeIndex={activeIndex}
      onActiveIndexChange={setActiveIndex}
      onSelect={onSelect}
    />
  );
}

async function typeQuery(user: ReturnType<typeof userEvent.setup>, text: string) {
  const input = screen.getByRole("combobox");
  await user.click(input);
  await user.type(input, text);
  return input;
}

describe("PosSearchBox", () => {
  it("opens the suggestion list once a query is entered", { timeout: 15000 }, async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await typeQuery(user, "bre");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(3);
  });

  it("keeps the list open and moves the highlight with ArrowDown/ArrowUp", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = await typeQuery(user, "a");

    await user.keyboard("{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-0");
    expect(screen.getByRole("option", { name: /Bread/ })).toHaveAttribute("aria-selected", "true");
    // List stays open and focus stays in the input.
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(input).toHaveFocus();

    await user.keyboard("{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-1");

    await user.keyboard("{ArrowUp}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-0");
    // Boundary policy: ArrowUp on the first row stays put.
    await user.keyboard("{ArrowUp}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-0");
  });

  it("supports Home, End, PageDown and PageUp", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = await typeQuery(user, "a");

    await user.keyboard("{End}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-2");
    await user.keyboard("{Home}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-0");
    await user.keyboard("{PageDown}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-2");
    await user.keyboard("{PageUp}");
    expect(input).toHaveAttribute("aria-activedescendant", "pos-search-listbox-option-0");
  });

  it("adds the highlighted product on Enter", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    await typeQuery(user, "a");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(PRODUCTS[1], undefined);
  });

  it("resolves an exact barcode scan on Enter even without a highlight", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    await typeQuery(user, "6000000000001");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(PRODUCTS[0], "6000000000001");
  });

  it("does not add a product when Enter is pressed with ambiguous results and no highlight", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    await typeQuery(user, "a");
    await user.keyboard("{Enter}");
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("adds the only result on Enter when the match is unambiguous", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness results={[PRODUCTS[0]]} onSelect={onSelect} />);
    await typeQuery(user, "bread");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(PRODUCTS[0], undefined);
  });

  it("closes on Escape, clears the highlight and keeps focus in the search field", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = await typeQuery(user, "a");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-expanded", "false");
  });

  it("reopens when a new query is entered after Escape", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = await typeQuery(user, "a");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.type(input, "b");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("closes when the query is cleared", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = await typeQuery(user, "a");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await user.clear(input);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("selects a product on click", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    await typeQuery(user, "milk");
    await user.click(screen.getByRole("option", { name: /Milk/ }));
    expect(onSelect).toHaveBeenCalledWith(PRODUCTS[1], undefined);
  });

  it("shows a no-results state", async () => {
    const user = userEvent.setup();
    render(<Harness results={[]} />);
    await typeQuery(user, "zzz");
    expect(screen.getByText(/No products match/)).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("shows a loading state while fetching", async () => {
    const user = userEvent.setup();
    render(<Harness results={[]} isFetching />);
    await typeQuery(user, "a");
    expect(screen.getByRole("status")).toHaveTextContent("Searching");
  });

  it("shows an error state", async () => {
    const user = userEvent.setup();
    render(<Harness results={[]} isError />);
    await typeQuery(user, "a");
    expect(screen.getByRole("alert")).toHaveTextContent("Search failed");
  });

  it("closes on blur (clicking outside)", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Harness />
        <button type="button">outside</button>
      </div>,
    );
    await typeQuery(user, "a");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.blur(screen.getByRole("combobox"));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
