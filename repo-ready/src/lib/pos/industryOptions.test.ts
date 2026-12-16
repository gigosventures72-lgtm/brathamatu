import { describe, expect, it } from "vitest";
import { getCheckoutOptionGuide } from "./industryOptions";

const rootSlugs = [
  "retail-grocery",
  "fashion-apparel",
  "electronics-appliances",
  "hardware-construction",
  "automotive-spares",
  "pharmacy-health-retail",
  "restaurants-food-service",
  "hotels-hospitality",
  "food-production-bakery",
  "beauty-salon-spa",
  "professional-personal-services",
  "laundry-cleaning",
  "wholesale-distribution",
  "manufacturing-assembly",
  "agriculture-agrovet",
  "furniture-home-goods",
  "fuel-energy-retail",
  "education-institutional",
  "entertainment-events",
  "rental-hire",
  "transport-logistics",
  "books-stationery-office",
  "gifts-specialist-retail",
  "mixed-hybrid",
  "property-facilities",
];

describe("industry checkout option guides", () => {
  it.each(rootSlugs)("provides guidance for %s", (slug) => {
    const guide = getCheckoutOptionGuide({ slug, parent_slug: null, name: slug });

    expect(guide.suggestions.length).toBeGreaterThan(0);
    expect(guide.category).not.toBe("This business");
  });

  it("inherits a parent category guide for subcategories", () => {
    const guide = getCheckoutOptionGuide({
      slug: "restaurants-food-service-full-service-restaurants",
      parent_slug: "restaurants-food-service",
      name: "Full-service restaurants",
    });

    expect(guide.category).toBe("Restaurants and food service");
    expect(guide.suggestions).toContain("Sauces and toppings");
  });
});
