import type { IndustryTaxonomy } from "../api/schemas";

export interface CheckoutOptionGuide {
  category: string;
  suggestions: string[];
}

const guides: Record<string, CheckoutOptionGuide> = {
  "retail-grocery": {
    category: "Grocery and retail",
    suggestions: ["Pack size or quantity", "Weight-based amount", "Bagging or gift wrap"],
  },
  "fashion-apparel": {
    category: "Fashion and apparel",
    suggestions: ["Size and colour variants", "Alteration service", "Gift wrapping"],
  },
  "electronics-appliances": {
    category: "Electronics and appliances",
    suggestions: ["Warranty plan", "Installation service", "Compatible accessories"],
  },
  "hardware-construction": {
    category: "Hardware and construction",
    suggestions: ["Cut-to-length service", "Delivery", "Installation or assembly"],
  },
  "automotive-spares": {
    category: "Automotive and spare parts",
    suggestions: ["Vehicle fitment", "Installation service", "Warranty coverage"],
  },
  "pharmacy-health-retail": {
    category: "Pharmacy and health retail",
    suggestions: ["Pack size", "Delivery", "Prescription or eligibility check workflow"],
  },
  "restaurants-food-service": {
    category: "Restaurants and food service",
    suggestions: [
      "Portion size",
      "Protein or side choice",
      "Sauces and toppings",
      "Preparation notes",
    ],
  },
  "hotels-hospitality": {
    category: "Hotels and hospitality",
    suggestions: ["Room or guest selection", "Meal plan", "Room charge or delivery"],
  },
  "food-production-bakery": {
    category: "Food production and bakery",
    suggestions: ["Pack size", "Custom decoration or preparation", "Delivery"],
  },
  "beauty-salon-spa": {
    category: "Beauty and personal care",
    suggestions: ["Service duration", "Assigned staff member", "Add-on treatment"],
  },
  "professional-personal-services": {
    category: "Professional services",
    suggestions: ["Service tier or duration", "Assigned provider", "Expedited service"],
  },
  "laundry-cleaning": {
    category: "Laundry and cleaning",
    suggestions: ["Per-item or weight-based service", "Express service", "Pickup or delivery"],
  },
  "wholesale-distribution": {
    category: "Wholesale and distribution",
    suggestions: ["Case or pack quantity", "Customer price tier", "Delivery service"],
  },
  "manufacturing-assembly": {
    category: "Manufacturing and fabrication",
    suggestions: ["Material or specification", "Customization", "Assembly or delivery"],
  },
  "agriculture-agrovet": {
    category: "Agriculture and agribusiness",
    suggestions: ["Pack size or measured quantity", "Delivery", "Product-specific service"],
  },
  "furniture-home-goods": {
    category: "Furniture and home goods",
    suggestions: ["Material or colour", "Assembly service", "Delivery or warranty"],
  },
  "fuel-energy-retail": {
    category: "Fuel and energy",
    suggestions: ["Measured volume", "Pump or cylinder selection", "Delivery"],
  },
  "education-institutional": {
    category: "Education and institutional",
    suggestions: ["Grade or size", "Uniform or stationery bundle", "Personalization"],
  },
  "entertainment-events": {
    category: "Entertainment and events",
    suggestions: ["Ticket or session type", "Seat or attendee selection", "Concessions"],
  },
  "rental-hire": {
    category: "Rental and hire",
    suggestions: ["Rental duration", "Equipment accessories", "Delivery or setup"],
  },
  "transport-logistics": {
    category: "Transport and logistics",
    suggestions: ["Service speed", "Package size or weight", "Route or delivery option"],
  },
  "books-stationery-office": {
    category: "Books and stationery",
    suggestions: ["Edition or format", "Pack quantity", "Binding or printing service"],
  },
  "gifts-specialist-retail": {
    category: "Gifts and specialist retail",
    suggestions: ["Gift wrapping", "Custom message", "Arrangement or bundle"],
  },
  "mixed-hybrid": {
    category: "Mixed and hybrid businesses",
    suggestions: ["Service tier", "Size or quantity", "Delivery or setup"],
  },
  "property-facilities": {
    category: "Property and facilities",
    suggestions: ["Visit or service type", "Materials or labour", "Urgent service"],
  },
};

export function getCheckoutOptionGuide(
  category:
    Pick<IndustryTaxonomy["categories"][number], "slug" | "parent_slug" | "name"> | undefined,
): CheckoutOptionGuide {
  if (!category) {
    return {
      category: "This business",
      suggestions: ["Size or quantity", "Service level", "Delivery or setup"],
    };
  }

  const rootSlug = category.parent_slug ?? category.slug;
  return (
    guides[rootSlug] ?? {
      category: category.name,
      suggestions: ["Size or quantity", "Service level", "Delivery or setup"],
    }
  );
}
