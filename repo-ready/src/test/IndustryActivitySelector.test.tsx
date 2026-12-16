import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { IndustryActivitySelector } from "../components/IndustryActivitySelector";
import type { IndustryTaxonomy } from "../lib/api/schemas";

type Category = IndustryTaxonomy["categories"][number];

function category(slug: string, parent_slug: string | null, name: string): Category {
  return {
    stable_key: slug,
    slug,
    parent_slug,
    name,
    description: null,
    icon: null,
    suggested_capabilities: [],
    recommended_features: [],
    profile_key: "retail",
    cart_mode: "retail",
    required_onboarding_questions: [],
    configuration_pack_refs: [],
    suggested_catalogue_attributes: [],
    risk_classification: "low",
  };
}

const categories = [
  category("retail-grocery", null, "Retail and grocery"),
  category("retail-supermarkets", "retail-grocery", "Supermarkets"),
  category("retail-mini-markets", "retail-grocery", "Mini-markets"),
  category("restaurants", null, "Restaurants"),
  category("restaurants-cafes", "restaurants", "Cafes"),
];

function SelectorHarness() {
  const [categorySlug, setCategorySlug] = useState("");
  const [activitySlug, setActivitySlug] = useState("");

  return (
    <IndustryActivitySelector
      categories={categories}
      categorySlug={categorySlug}
      activitySlug={activitySlug}
      onCategoryChange={(slug) => {
        setCategorySlug(slug);
        setActivitySlug(categories.some((item) => item.parent_slug === slug) ? "" : slug);
      }}
      onActivityChange={(event) => setActivitySlug(event.target.value)}
    />
  );
}

describe("IndustryActivitySelector", () => {
  it("requires a category first and only offers its subcategories", async () => {
    const user = userEvent.setup();
    render(<SelectorHarness />);

    const categorySelect = screen.getByLabelText("Business category");
    const subcategorySelect = screen.getByLabelText("Business subcategory");
    expect(subcategorySelect).toBeDisabled();

    await user.selectOptions(categorySelect, "retail-grocery");
    expect(subcategorySelect).toBeEnabled();
    expect(screen.getByRole("option", { name: "Supermarkets" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Mini-markets" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Cafes" })).not.toBeInTheDocument();

    await user.selectOptions(subcategorySelect, "retail-supermarkets");
    await user.selectOptions(categorySelect, "restaurants");
    expect(subcategorySelect).toHaveValue("");
    expect(screen.getByRole("option", { name: "Cafes" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Supermarkets" })).not.toBeInTheDocument();
  });
});
