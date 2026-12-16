import { describe, expect, it } from "vitest";
import type { PosProduct } from "../../lib/api/pos";
import {
  findExactCodeMatch,
  jumpHighlight,
  POS_SHORTCUT_HELP,
  resolvePosShortcut,
  stepHighlight,
  type PosShortcutContext,
} from "./posKeyboard";

function ctx(overrides: Partial<PosShortcutContext> = {}): PosShortcutContext {
  return {
    dialogOpen: false,
    numPadOpen: false,
    cartNavActive: false,
    cartLength: 0,
    ...overrides,
  };
}

function keyEvent(key: string, target: EventTarget | null = null) {
  return { key, target };
}

function inputElement(): HTMLInputElement {
  const input = document.createElement("input");
  document.body.appendChild(input);
  return input;
}

function buttonElement(): HTMLButtonElement {
  const button = document.createElement("button");
  document.body.appendChild(button);
  return button;
}

describe("resolvePosShortcut — global F-keys", () => {
  it("maps F1–F12 actions", () => {
    const expected: Record<string, string> = {
      F1: "focus-search",
      F2: "focus-customer",
      F3: "quantity",
      F4: "discount",
      F5: "refresh",
      F6: "focus-cart",
      F7: "hold",
      F8: "checkout",
      F9: "barcode",
      F10: "print-receipt",
      F12: "shortcut-help",
    };
    for (const [key, action] of Object.entries(expected)) {
      expect(resolvePosShortcut(keyEvent(key), ctx())).toBe(action);
    }
  });

  it("returns null for unmapped keys", () => {
    expect(resolvePosShortcut(keyEvent("a"), ctx())).toBeNull();
    expect(resolvePosShortcut(keyEvent("F11"), ctx())).toBeNull();
    expect(resolvePosShortcut(keyEvent("Enter"), ctx())).toBeNull();
  });
});

describe("resolvePosShortcut — editable targets", () => {
  it("never fires shortcuts while typing in an input", () => {
    const input = inputElement();
    for (const key of ["F1", "F4", "F8", "F12", "+", "-", "Delete"]) {
      expect(
        resolvePosShortcut(keyEvent(key, input), ctx({ cartNavActive: true, cartLength: 2 })),
      ).toBeNull();
    }
    input.remove();
  });

  it("never fires shortcuts inside a textarea or select", () => {
    const textarea = document.createElement("textarea");
    const select = document.createElement("select");
    document.body.append(textarea, select);
    expect(resolvePosShortcut(keyEvent("F8", textarea), ctx())).toBeNull();
    expect(resolvePosShortcut(keyEvent("F1", select), ctx())).toBeNull();
    textarea.remove();
    select.remove();
  });

  it("still fires shortcuts from non-editable targets like buttons and body", () => {
    const button = buttonElement();
    expect(resolvePosShortcut(keyEvent("F1", button), ctx())).toBe("focus-search");
    expect(resolvePosShortcut(keyEvent("F8", document.body), ctx())).toBe("checkout");
    button.remove();
  });
});

describe("resolvePosShortcut — dialogs", () => {
  it("suspends all POS shortcuts while a dialog is open", () => {
    const closed = ctx({ dialogOpen: true });
    for (const key of ["F1", "F2", "F4", "F6", "F8", "F12"]) {
      expect(resolvePosShortcut(keyEvent(key), closed)).toBeNull();
    }
  });
});

describe("resolvePosShortcut — numeric keypad", () => {
  const numpad = ctx({ numPadOpen: true });

  it("routes digits, decimal point and Backspace to the keypad", () => {
    expect(resolvePosShortcut(keyEvent("5"), numpad)).toBe("numpad-input");
    expect(resolvePosShortcut(keyEvent("."), numpad)).toBe("numpad-input");
    expect(resolvePosShortcut(keyEvent("Backspace"), numpad)).toBe("numpad-input");
  });

  it("routes Enter to done and Escape to cancel", () => {
    expect(resolvePosShortcut(keyEvent("Enter"), numpad)).toBe("numpad-done");
    expect(resolvePosShortcut(keyEvent("Escape"), numpad)).toBe("numpad-cancel");
  });

  it("lets real inputs keep typed digits while the keypad is open", () => {
    const input = inputElement();
    expect(resolvePosShortcut(keyEvent("5", input), numpad)).toBeNull();
    // …but Escape still cancels the keypad.
    expect(resolvePosShortcut(keyEvent("Escape", input), numpad)).toBe("numpad-cancel");
    input.remove();
  });
});

describe("resolvePosShortcut — cart keyboard mode", () => {
  const cart = ctx({ cartNavActive: true, cartLength: 3 });

  it("maps arrow keys, +/-, Delete and Enter", () => {
    expect(resolvePosShortcut(keyEvent("ArrowDown"), cart)).toBe("cart-next");
    expect(resolvePosShortcut(keyEvent("ArrowUp"), cart)).toBe("cart-prev");
    expect(resolvePosShortcut(keyEvent("+"), cart)).toBe("cart-plus");
    expect(resolvePosShortcut(keyEvent("-"), cart)).toBe("cart-minus");
    expect(resolvePosShortcut(keyEvent("Delete"), cart)).toBe("cart-remove");
    expect(resolvePosShortcut(keyEvent("Escape"), cart)).toBe("cart-exit");
  });

  it("activates the cart line on Enter only when no interactive element is focused", () => {
    expect(resolvePosShortcut(keyEvent("Enter", document.body), cart)).toBe("cart-activate");
    const button = buttonElement();
    expect(resolvePosShortcut(keyEvent("Enter", button), cart)).toBeNull();
    button.remove();
  });

  it("ignores cart keys when cart mode is off or the cart is empty", () => {
    expect(resolvePosShortcut(keyEvent("ArrowDown"), ctx({ cartLength: 3 }))).toBeNull();
    expect(
      resolvePosShortcut(keyEvent("Delete"), ctx({ cartNavActive: true, cartLength: 0 })),
    ).toBeNull();
  });
});

describe("highlight helpers", () => {
  it("steps with boundary stops", () => {
    expect(stepHighlight(-1, 5, 1)).toBe(0);
    expect(stepHighlight(-1, 5, -1)).toBe(4);
    expect(stepHighlight(0, 5, -1)).toBe(0);
    expect(stepHighlight(4, 5, 1)).toBe(4);
    expect(stepHighlight(2, 5, 1)).toBe(3);
    expect(stepHighlight(2, 0, 1)).toBe(-1);
  });

  it("jumps to first/last and pages by a fixed stride", () => {
    expect(jumpHighlight(2, 10, "first")).toBe(0);
    expect(jumpHighlight(2, 10, "last")).toBe(9);
    expect(jumpHighlight(4, 10, "pageDown")).toBe(9);
    expect(jumpHighlight(9, 10, "pageDown")).toBe(9);
    expect(jumpHighlight(4, 10, "pageUp")).toBe(0);
    expect(jumpHighlight(-1, 10, "pageDown")).toBe(7);
  });
});

function makeProduct(overrides: Partial<PosProduct> = {}): PosProduct {
  return {
    id: "prod-1",
    name: "Bread 400g",
    image_url: null,
    brand: null,
    category: null,
    description: null,
    pos_options: [],
    status: "active",
    sku: "BRE-400",
    barcode: null,
    base_unit: "piece",
    variants_count: 1,
    variants: [
      {
        id: "var-1",
        name: null,
        sku: "BRE-400",
        status: "active",
        base_unit: "piece",
        attributes: {},
        barcodes: [{ id: "bc-1", barcode: "6001234000017", type: "ean13", is_primary: true }],
        barcode: "6001234000017",
        selling_price: 70,
        second_price: null,
      },
    ],
    ...overrides,
  };
}

describe("findExactCodeMatch", () => {
  const products = [makeProduct()];

  it("matches a variant barcode exactly", () => {
    const match = findExactCodeMatch(products, "6001234000017");
    expect(match?.product.id).toBe("prod-1");
    expect(match?.barcode).toBe("6001234000017");
  });

  it("matches product and variant SKUs", () => {
    expect(findExactCodeMatch(products, "BRE-400")?.product.id).toBe("prod-1");
  });

  it("does not match partial text or unknown codes", () => {
    expect(findExactCodeMatch(products, "bread")).toBeNull();
    expect(findExactCodeMatch(products, "6001234")).toBeNull();
    expect(findExactCodeMatch(products, "  ")).toBeNull();
    expect(findExactCodeMatch([], "6001234000017")).toBeNull();
  });

  it("ignores inactive variants", () => {
    const inactive = makeProduct({
      variants: [
        {
          ...makeProduct().variants[0],
          status: "discontinued",
        },
      ],
    });
    expect(findExactCodeMatch([inactive], "6001234000017")).toBeNull();
  });
});

describe("POS_SHORTCUT_HELP", () => {
  it("only documents implemented shortcuts with non-empty fields", () => {
    expect(POS_SHORTCUT_HELP.length).toBeGreaterThan(10);
    for (const entry of POS_SHORTCUT_HELP) {
      expect(entry.keys.trim()).not.toBe("");
      expect(entry.action.trim()).not.toBe("");
      expect(entry.context.trim()).not.toBe("");
    }
  });
});
