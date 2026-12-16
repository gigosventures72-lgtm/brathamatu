import type { PosProduct } from "../../lib/api/pos";

/**
 * Central keyboard model for the POS terminal. Everything here is pure so the
 * shortcut map, combobox navigation and barcode resolution can be unit tested
 * without rendering the terminal.
 */

export type PosShortcutAction =
  | "focus-search"
  | "focus-customer"
  | "quantity"
  | "discount"
  | "refresh"
  | "focus-cart"
  | "hold"
  | "checkout"
  | "barcode"
  | "print-receipt"
  | "shortcut-help"
  | "cart-prev"
  | "cart-next"
  | "cart-plus"
  | "cart-minus"
  | "cart-remove"
  | "cart-activate"
  | "cart-exit"
  | "numpad-input"
  | "numpad-done"
  | "numpad-cancel";

export interface PosShortcutContext {
  /** Any modal dialog (Radix or POS) is open — background shortcuts stay off. */
  dialogOpen: boolean;
  /** The on-screen numeric keypad is active. */
  numPadOpen: boolean;
  /** Cart keyboard mode was entered with F6. */
  cartNavActive: boolean;
  cartLength: number;
}

export interface PosShortcutEventLike {
  key: string;
  target: EventTarget | null;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]';
const INTERACTIVE_SELECTOR =
  'button, a, select, [role="button"], [role="option"], [role="link"], summary';

export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(EDITABLE_SELECTOR) !== null
  );
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(INTERACTIVE_SELECTOR) !== null
  );
}

function resolveNumPadKey(key: string): PosShortcutAction | null {
  if (/^[0-9.]$/.test(key)) return "numpad-input";
  if (key === "Backspace") return "numpad-input";
  if (key === "Enter") return "numpad-done";
  if (key === "Escape") return "numpad-cancel";
  return null;
}

/**
 * Maps a keydown to a POS action, or null when the key must be left alone.
 *
 * Policy:
 * - Editable fields always keep their keys (typing is never hijacked).
 * - While the numeric keypad is open, digits/Backspace feed it — except digits
 *   typed into a real input, which keep typing normally.
 * - While any dialog is open, POS shortcuts are suspended; Radix dialogs own
 *   Escape, Tab and focus.
 * - F-key shortcuts work anywhere outside editable fields and dialogs.
 * - Cart keys only apply in cart keyboard mode (F6) with a non-empty cart.
 */
export function resolvePosShortcut(
  event: PosShortcutEventLike,
  context: PosShortcutContext,
): PosShortcutAction | null {
  const editable = isEditableTarget(event.target);

  if (context.numPadOpen) {
    const numpad = resolveNumPadKey(event.key);
    if (!numpad) return null;
    if (editable && numpad === "numpad-input") return null;
    return numpad;
  }

  if (context.dialogOpen || editable) return null;

  switch (event.key) {
    case "F1":
      return "focus-search";
    case "F2":
      return "focus-customer";
    case "F3":
      return "quantity";
    case "F4":
      return "discount";
    case "F5":
      return "refresh";
    case "F6":
      return "focus-cart";
    case "F7":
      return "hold";
    case "F8":
      return "checkout";
    case "F9":
      return "barcode";
    case "F10":
      return "print-receipt";
    case "F12":
      return "shortcut-help";
  }

  if (!context.cartNavActive || context.cartLength === 0) return null;

  switch (event.key) {
    case "ArrowUp":
    case "ArrowLeft":
      return "cart-prev";
    case "ArrowDown":
    case "ArrowRight":
      return "cart-next";
    case "+":
    case "=":
      return "cart-plus";
    case "-":
    case "_":
      return "cart-minus";
    case "Delete":
    case "Backspace":
      return "cart-remove";
    case "Enter":
      // A focused button/link already activates itself on Enter.
      return isInteractiveTarget(event.target) ? null : "cart-activate";
    case "Escape":
      return "cart-exit";
  }

  return null;
}

/** Combobox highlight movement. Boundary policy: stops at the first/last row. */
export function stepHighlight(current: number, length: number, delta: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, current + delta));
}

export function jumpHighlight(
  current: number,
  length: number,
  target: "first" | "last" | "pageUp" | "pageDown",
  pageSize = 8,
): number {
  if (length <= 0) return -1;
  switch (target) {
    case "first":
      return 0;
    case "last":
      return length - 1;
    case "pageUp":
      return Math.max(0, (current < 0 ? length : current) - pageSize);
    case "pageDown":
      return Math.min(length - 1, (current < 0 ? -1 : current) + pageSize);
  }
}

export interface ExactCodeMatch {
  product: PosProduct;
  barcode: string;
}

/**
 * Resolves a scanned/typed code to a product whose variant carries that exact
 * barcode, SKU or legacy product barcode. Returns null for ordinary text so a
 * partial search query is never mistaken for a completed scan.
 */
export function findExactCodeMatch(products: PosProduct[], code: string): ExactCodeMatch | null {
  const normalized = code.trim();
  if (normalized === "") return null;
  for (const product of products) {
    for (const variant of product.variants) {
      if (variant.status !== "active") continue;
      const hit = variant.barcodes.find((entry) => entry.barcode === normalized);
      if (hit) return { product, barcode: hit.barcode };
      if (variant.sku === normalized) return { product, barcode: normalized };
      if (variant.barcode === normalized) return { product, barcode: normalized };
    }
    if (product.sku === normalized || product.barcode === normalized) {
      return { product, barcode: normalized };
    }
  }
  return null;
}

export interface PosShortcutHelpEntry {
  keys: string;
  action: string;
  context: string;
  group: "selling" | "cart" | "payment" | "keypad" | "general";
  permission?: string;
}

/** The shortcuts actually implemented — rendered by the F12 help dialog. */
export const POS_SHORTCUT_HELP: PosShortcutHelpEntry[] = [
  // Selling
  { keys: "F1", action: "Focus product search", context: "Anywhere on the terminal", group: "selling" },
  { keys: "F5", action: "Refresh the product catalogue", context: "Anywhere on the terminal", group: "selling" },
  { keys: "F9", action: "Open barcode scanner entry", context: "Anywhere on the terminal", group: "selling" },
  {
    keys: "Arrow Up / Down",
    action: "Move the highlighted product suggestion",
    context: "Search field",
    group: "selling",
  },
  { keys: "Home / End", action: "Highlight first / last suggestion", context: "Search field", group: "selling" },
  { keys: "Page Up / Page Down", action: "Jump ~8 suggestions", context: "Search field", group: "selling" },
  {
    keys: "Enter",
    action: "Add highlighted product (exact barcode match wins)",
    context: "Search field",
    group: "selling",
  },
  {
    keys: "Escape",
    action: "Close suggestions",
    context: "Search field",
    group: "selling",
  },
  // Cart
  { keys: "F2", action: "Open customer selector", context: "Cart / checkout", group: "cart" },
  { keys: "F6", action: "Enter cart keyboard mode", context: "Cart with items", group: "cart" },
  { keys: "F7", action: "Hold the current sale", context: "Cart with items", group: "cart" },
  {
    keys: "F3",
    action: "Set exact quantity for the active cart line",
    context: "Cart keyboard mode (F6)",
    group: "cart",
  },
  {
    keys: "F4",
    action: "Request or manage a discount",
    context: "Cart with items",
    permission: "pos.sales.create",
    group: "cart",
  },
  { keys: "Arrow keys", action: "Move between cart lines", context: "Cart keyboard mode (F6)", group: "cart" },
  {
    keys: "+ / -",
    action: "Increase / decrease quantity of the active line",
    context: "Cart keyboard mode (F6)",
    group: "cart",
  },
  {
    keys: "Delete",
    action: "Remove the active line (asks for confirmation)",
    context: "Cart keyboard mode (F6)",
    group: "cart",
  },
  {
    keys: "Enter",
    action: "Set exact quantity for the active line",
    context: "Cart keyboard mode (F6)",
    group: "cart",
  },
  {
    keys: "Escape",
    action: "Exit cart mode / return to search",
    context: "Cart keyboard mode (F6)",
    group: "cart",
  },
  // Payment & receipts
  {
    keys: "F8",
    action: "Proceed to payment / complete the sale",
    context: "Cart with items and open shift",
    group: "payment",
  },
  {
    keys: "F10",
    action: "Print or reprint the last receipt",
    context: "After a completed sale",
    group: "payment",
  },
  // Keypad
  {
    keys: "0–9 . Backspace",
    action: "Type into the numeric keypad",
    context: "Quantity / cash keypad open",
    group: "keypad",
  },
  {
    keys: "Enter / Escape",
    action: "Confirm / cancel keypad input",
    context: "Quantity / cash keypad open",
    group: "keypad",
  },
  // General
  { keys: "Tab", action: "Move to the next POS control", context: "Anywhere", group: "general" },
  { keys: "F12", action: "Show this shortcut help", context: "Anywhere on the terminal", group: "general" },
];

export const POS_SHORTCUT_GROUPS: Array<{ id: PosShortcutHelpEntry["group"]; label: string }> = [
  { id: "selling", label: "Selling" },
  { id: "cart", label: "Cart & order" },
  { id: "payment", label: "Payment & receipts" },
  { id: "keypad", label: "On-screen keypad" },
  { id: "general", label: "General" },
];
