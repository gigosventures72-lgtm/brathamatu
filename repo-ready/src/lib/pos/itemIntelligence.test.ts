import { describe, expect, it } from "vitest";
import {
  cartItemInsights,
  classifyPosItem,
  kindAllowsDecimal,
  orderTypeSuggestion,
  quantityQuickPicks,
  quantityStep,
  resolveLineKind,
} from "./itemIntelligence";

describe("classifyPosItem", () => {
  it("classifies services regardless of unit", () => {
    expect(classifyPosItem("service", "session")).toBe("service");
    expect(classifyPosItem("service", "kg")).toBe("service");
  });

  it("classifies measured units", () => {
    for (const unit of ["kg", "g", "lb", "l", "litre", "ml", "oz"]) {
      expect(classifyPosItem("quantity", unit)).toBe("measured");
    }
  });

  it("classifies everything else as counted", () => {
    expect(classifyPosItem("quantity", "pcs")).toBe("counted");
    expect(classifyPosItem("quantity", "pack")).toBe("counted");
    expect(classifyPosItem(null, null)).toBe("counted");
  });
});

describe("quantity controls", () => {
  it("allows decimals only for measured items", () => {
    expect(kindAllowsDecimal("measured")).toBe(true);
    expect(kindAllowsDecimal("counted")).toBe(false);
    expect(kindAllowsDecimal("service")).toBe(false);
  });

  it("steps measured kg items by 0.5 and counted items by 1", () => {
    expect(quantityStep("measured", "kg")).toBe(0.5);
    expect(quantityStep("measured", "g")).toBe(1);
    expect(quantityStep("counted", "pcs")).toBe(1);
    expect(quantityStep("service", "session")).toBe(1);
  });

  it("returns unit-aware quick picks", () => {
    expect(quantityQuickPicks("measured", "kg")).toEqual([0.5, 1, 1.5, 2]);
    expect(quantityQuickPicks("measured", "g")).toEqual([100, 250, 500, 1000]);
    expect(quantityQuickPicks("counted", "pcs")).toEqual([1, 2, 3, 5, 10]);
    expect(quantityQuickPicks("service", "session")).toEqual([1, 2, 3]);
  });
});

describe("cartItemInsights", () => {
  it("returns nothing for an empty cart", () => {
    expect(cartItemInsights([])).toEqual([]);
  });

  it("notes service-only carts", () => {
    expect(cartItemInsights([{ item_kind: "service" }, { item_kind: "service" }])).toEqual([
      "All items are services — no stock will be deducted.",
    ]);
  });

  it("notes mixed carts and measured items", () => {
    const insights = cartItemInsights([
      { item_kind: "service" },
      { item_kind: "measured", unit: "kg" },
    ]);
    expect(insights).toContain("Mixed sale: products reduce stock; services do not.");
    expect(insights).toContain("Weighed or measured items — confirm quantities before tendering.");
  });

  it("falls back to unit classification for persisted lines", () => {
    expect(resolveLineKind({ unit: "kg" })).toBe("measured");
    expect(resolveLineKind({ unit: "pack" })).toBe("counted");
  });
});

describe("orderTypeSuggestion", () => {
  const base = {
    categorySlug: "butcheries-and-fishmongers",
    categoryParentSlug: "retail-grocery",
    options: ["In-store", "Pickup", "Delivery"],
  };

  it("suggests delivery for bulky categories", () => {
    expect(
      orderTypeSuggestion({
        ...base,
        categorySlug: "building-materials",
        categoryParentSlug: "hardware-construction",
        currentOrderType: "Pickup",
      }),
    ).toBe("Delivery");
  });

  it("does not suggest when delivery is current, unavailable, or category is light", () => {
    expect(orderTypeSuggestion({ ...base, currentOrderType: "Delivery" })).toBeNull();
    expect(orderTypeSuggestion({ ...base, options: ["In-store", "Pickup"] })).toBeNull();
    expect(orderTypeSuggestion({ ...base, currentOrderType: "Pickup" })).toBeNull();
  });
});
