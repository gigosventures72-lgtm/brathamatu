import { describe, expect, it } from "vitest";
import { getCategoryIcon, getPosOrderTypes } from "./categoryPresentation";

describe("POS category presentation", () => {
  it("uses the icon associated with each category name", () => {
    expect(getCategoryIcon("Beef")).not.toBe(getCategoryIcon("Beverages"));
    expect(getCategoryIcon("Chicken Cuts")).toBe(getCategoryIcon("Chicken"));
    expect(getCategoryIcon("Fresh Juice")).toBe(getCategoryIcon("Beverages"));
  });

  it("offers order types for the selected business profile", () => {
    expect(getPosOrderTypes("restaurant")).toEqual([
      "Dine in",
      "Takeaway",
      "Delivery",
      "Pickup",
      "Counter",
    ]);
    expect(getPosOrderTypes("wholesale")).toContain("Sales order");
    expect(getPosOrderTypes(undefined)).toEqual(["In-store", "Pickup", "Delivery"]);
  });
});
