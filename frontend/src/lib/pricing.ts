/**
 * True when a configured selling price is at or below the purchase (cost)
 * price — a zero/negative-margin price that is still allowed but should be
 * flagged to the user everywhere the price is displayed.
 */
export function atOrBelowCostPrice(
  sellingPrice: number | null | undefined,
  costPrice: number | null | undefined,
): boolean {
  return (
    typeof sellingPrice === "number" && typeof costPrice === "number" && sellingPrice <= costPrice
  );
}

/** Cost price stored on a variant's free-form attributes, if present. */
export function attributeCostPrice(
  attributes: Record<string, unknown> | null | undefined,
): number | null {
  const value = attributes?.cost_price;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Effective cost for a sellable variant: its own attribute cost wins,
 * otherwise the product-level cost price.
 */
const VARIANT_PRICE_ATTRIBUTE_KEYS = [
  "retail_price",
  "selling_price",
  "unit_price",
  "price",
] as const;

/** Resolves a variant's configured selling price from its attributes. */
export function attributeSellingPrice(
  attributes: Record<string, unknown> | null | undefined,
): number | null {
  for (const key of VARIANT_PRICE_ATTRIBUTE_KEYS) {
    const raw = attributes?.[key];
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw;
    }
  }
  return null;
}

/** True when any variant's selling price is at or below its cost. */
export function anyVariantBelowCost(
  variants: Array<{ attributes?: Record<string, unknown> | null }> | null | undefined,
  productCostPrice: number | null | undefined,
): boolean {
  return (variants ?? []).some((variant) =>
    atOrBelowCostPrice(
      attributeSellingPrice(variant.attributes),
      variantCostPrice(variant.attributes, productCostPrice),
    ),
  );
}

export function variantCostPrice(
  attributes: Record<string, unknown> | null | undefined,
  productCostPrice: number | null | undefined,
): number | null {
  return (
    attributeCostPrice(attributes) ??
    (typeof productCostPrice === "number" ? productCostPrice : null)
  );
}
