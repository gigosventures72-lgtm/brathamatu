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
export function variantCostPrice(
  attributes: Record<string, unknown> | null | undefined,
  productCostPrice: number | null | undefined,
): number | null {
  return (
    attributeCostPrice(attributes) ??
    (typeof productCostPrice === "number" ? productCostPrice : null)
  );
}
