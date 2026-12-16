export type PosItemKind = "service" | "measured" | "counted";

const MEASURED_UNIT_PATTERN =
  /^(kg|g|mg|mcg|t|tonne?|lb|lbs|oz|l|lt|ltr|litre|liter|litres|liters|ml|cl|cc|dl)$/i;

const FRACTIONAL_MEASURED_UNITS = new Set([
  "kg",
  "t",
  "tonne",
  "ton",
  "lb",
  "lbs",
  "l",
  "lt",
  "ltr",
  "litre",
  "liter",
  "litres",
  "liters",
]);

export function isMeasuredUnit(unit: string | null | undefined): boolean {
  return typeof unit === "string" && MEASURED_UNIT_PATTERN.test(unit.trim());
}

export function isServiceItem(
  trackingMode: string | null | undefined,
  _unit?: string | null,
): boolean {
  return trackingMode === "service";
}

export function classifyPosItem(
  trackingMode: string | null | undefined,
  unit: string | null | undefined,
): PosItemKind {
  if (isServiceItem(trackingMode)) return "service";
  if (isMeasuredUnit(unit)) return "measured";
  return "counted";
}

export function kindAllowsDecimal(kind: PosItemKind): boolean {
  return kind === "measured";
}

export function quantityStep(kind: PosItemKind, unit?: string | null): number {
  if (kind !== "measured") return 1;
  return typeof unit === "string" && FRACTIONAL_MEASURED_UNITS.has(unit.trim().toLowerCase())
    ? 0.5
    : 1;
}

function measuredPicks(unit: string): number[] {
  const normalized = unit.trim().toLowerCase();
  if (["g", "mg", "mcg"].includes(normalized)) return [100, 250, 500, 1000];
  if (["ml", "cl", "cc", "dl"].includes(normalized)) return [250, 500, 1000];
  if (["oz"].includes(normalized)) return [4, 8, 16];
  if (["lb", "lbs"].includes(normalized)) return [1, 2, 3, 5];
  return [0.5, 1, 1.5, 2];
}

export function quantityQuickPicks(kind: PosItemKind, unit?: string | null): number[] {
  if (kind === "measured" && typeof unit === "string" && unit.trim() !== "") {
    return measuredPicks(unit);
  }
  if (kind === "service") return [1, 2, 3];
  return [1, 2, 3, 5, 10];
}

export function formatQuantityPick(value: number): string {
  return String(Number(value.toFixed(3)));
}

export interface CartInsightLine {
  item_kind?: PosItemKind;
  unit?: string | null;
}

export function resolveLineKind(line: CartInsightLine): PosItemKind {
  return line.item_kind ?? classifyPosItem(null, line.unit);
}

export function cartItemInsights(lines: CartInsightLine[]): string[] {
  if (lines.length === 0) return [];
  const kinds = lines.map(resolveLineKind);
  const services = kinds.filter((kind) => kind === "service").length;
  const measured = kinds.filter((kind) => kind === "measured").length;
  const insights: string[] = [];
  if (services === lines.length) {
    insights.push("All items are services — no stock will be deducted.");
  } else if (services > 0) {
    insights.push("Mixed sale: products reduce stock; services do not.");
  }
  if (measured > 0) {
    insights.push("Weighed or measured items — confirm quantities before tendering.");
  }
  return insights;
}

const DELIVERY_SUGGESTED_ROOTS = new Set([
  "wholesale-distribution",
  "hardware-construction",
  "furniture-home-goods",
  "manufacturing-assembly",
  "transport-logistics",
  "agriculture-agrovet",
]);

export function orderTypeSuggestion(input: {
  categorySlug?: string | null;
  categoryParentSlug?: string | null;
  currentOrderType?: string | null;
  options: string[];
}): string | null {
  if (!input.options.includes("Delivery")) return null;
  if (input.currentOrderType === "Delivery") return null;
  const root = input.categoryParentSlug ?? input.categorySlug ?? "";
  return DELIVERY_SUGGESTED_ROOTS.has(root) ? "Delivery" : null;
}
