import type { ChangeEvent } from "react";
import { Select } from "./ui";
import type { IndustryTaxonomy } from "../lib/api/schemas";

type IndustryCategory = IndustryTaxonomy["categories"][number];

export function IndustryActivitySelector({
  categories,
  categorySlug,
  activitySlug,
  categoryError,
  activityError,
  disabled,
  onCategoryChange,
  onActivityChange,
}: {
  categories: IndustryCategory[];
  categorySlug: string;
  activitySlug: string;
  categoryError?: string;
  activityError?: string;
  disabled?: boolean;
  onCategoryChange: (slug: string) => void;
  onActivityChange: (event: ChangeEvent<HTMLSelectElement>) => void;
}) {
  const topLevelCategories = categories.filter((category) => category.parent_slug === null);
  const subcategories = categories.filter((category) => category.parent_slug === categorySlug);
  const hasSelectedCategory = topLevelCategories.some((category) => category.slug === categorySlug);
  const subcategoryHint = !hasSelectedCategory
    ? "Choose a business category first to see its available subcategories."
    : subcategories.length > 0
      ? "Choose the subcategory that best describes your business."
      : "This category has no subcategories and will be used as the primary activity.";

  return (
    <>
      <Select
        label="Business category"
        name="business_category"
        value={categorySlug}
        error={categoryError}
        disabled={disabled}
        onChange={(event) => onCategoryChange(event.target.value)}
      >
        <option value="">Choose a business category</option>
        {topLevelCategories.map((category) => (
          <option key={category.slug} value={category.slug}>
            {category.name}
          </option>
        ))}
      </Select>
      <Select
        label="Business subcategory"
        name="primary_activity_slug"
        value={activitySlug}
        error={activityError}
        hint={subcategoryHint}
        disabled={disabled || !hasSelectedCategory || subcategories.length === 0}
        onChange={onActivityChange}
      >
        <option value="">
          {!hasSelectedCategory
            ? "Select a business category first"
            : subcategories.length > 0
              ? "Choose a subcategory"
              : "No subcategories available"}
        </option>
        {subcategories.map((category) => (
          <option key={category.slug} value={category.slug}>
            {category.name}
          </option>
        ))}
      </Select>
    </>
  );
}
