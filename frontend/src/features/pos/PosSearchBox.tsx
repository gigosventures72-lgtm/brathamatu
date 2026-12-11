import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Search, X } from "lucide-react";
import { ProductImage } from "../../components/ProductImage";
import type { PosProduct } from "../../lib/api/pos";
import { atOrBelowCostPrice, variantCostPrice } from "../../lib/pricing";
import { findExactCodeMatch, jumpHighlight, stepHighlight } from "./posKeyboard";

function suggestionPrice(product: PosProduct): { price: number | null; belowCost: boolean } {
  const variant = product.variants.find(
    (item) => item.status === "active" && item.selling_price !== null,
  );
  const price = variant?.selling_price ?? null;
  const cost = variantCostPrice(variant?.attributes, product.cost_price);
  return { price, belowCost: atOrBelowCostPrice(price, cost) };
}

function suggestionMeta(product: PosProduct): string {
  const variant = product.variants.find((item) => item.status === "active");
  const barcode =
    variant?.barcodes.find((code) => code.is_primary)?.barcode ??
    variant?.barcodes[0]?.barcode ??
    product.barcode;
  return [product.sku ?? variant?.sku ?? null, variant?.name ?? null, barcode]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

interface PosSearchBoxProps {
  value: string;
  onValueChange: (value: string) => void;
  results: PosProduct[];
  isFetching: boolean;
  isError: boolean;
  /** Index of the highlighted suggestion (-1 = none). Shared with the grid. */
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  /**
   * Deliberate selection only — Enter on a highlighted row, click on a row, or
   * an exact barcode/SKU match. Highlighting never calls this.
   */
  onSelect: (product: PosProduct, scannedBarcode?: string) => void;
  /**
   * Enter pressed with a query that matched nothing — used to flag scanned
   * barcodes that are not in the catalogue (keyboard-wedge scanners).
   */
  onCodeMiss?: (code: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  listboxId?: string;
}

/**
 * Product search with an ARIA combobox suggestion list. Focus always stays in
 * the input; the highlighted row is exposed via aria-activedescendant, so
 * Arrow Up/Down never move DOM focus and the list never collapses while
 * navigating.
 */
export function PosSearchBox({
  value,
  onValueChange,
  results,
  isFetching,
  isError,
  activeIndex,
  onActiveIndexChange,
  onSelect,
  onCodeMiss,
  inputRef,
  listboxId = "pos-search-listbox",
}: PosSearchBoxProps) {
  const [dismissed, setDismissed] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const open = value.trim() !== "" && !dismissed;

  // A new/changed query always reopens the list; Escape dismissal survives
  // until the query actually changes.
  useEffect(() => {
    setDismissed(false);
  }, [value]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    document
      .getElementById(`${listboxId}-option-${activeIndex}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex, listboxId]);

  function choose(product: PosProduct, scannedBarcode?: string) {
    onSelect(product, scannedBarcode);
    setDismissed(true);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open) {
      // Reopen with ArrowDown when a dismissed query is still present.
      if (
        (event.key === "ArrowDown" || event.key === "ArrowUp") &&
        value.trim() !== "" &&
        results.length > 0
      ) {
        event.preventDefault();
        setDismissed(false);
        onActiveIndexChange(event.key === "ArrowDown" ? 0 : results.length - 1);
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        onActiveIndexChange(stepHighlight(activeIndex, results.length, 1));
        return;
      case "ArrowUp":
        event.preventDefault();
        onActiveIndexChange(stepHighlight(activeIndex, results.length, -1));
        return;
      case "Home":
        event.preventDefault();
        onActiveIndexChange(jumpHighlight(activeIndex, results.length, "first"));
        return;
      case "End":
        event.preventDefault();
        onActiveIndexChange(jumpHighlight(activeIndex, results.length, "last"));
        return;
      case "PageDown":
        event.preventDefault();
        onActiveIndexChange(jumpHighlight(activeIndex, results.length, "pageDown"));
        return;
      case "PageUp":
        event.preventDefault();
        onActiveIndexChange(jumpHighlight(activeIndex, results.length, "pageUp"));
        return;
      case "Escape":
        event.preventDefault();
        setDismissed(true);
        onActiveIndexChange(-1);
        return;
      case "Enter": {
        event.preventDefault();
        // A complete barcode/SKU scan wins over the highlighted row so scanner
        // input resolves the exact variant even while suggestions are shown.
        const exact = findExactCodeMatch(results, value);
        const product =
          exact?.product ??
          (activeIndex >= 0 ? results[activeIndex] : results.length === 1 ? results[0] : null);
        if (product) {
          choose(product, exact?.barcode);
        } else if (results.length > 0) {
          // Unambiguous default is intentionally conservative: highlight the
          // first row instead of adding a product the cashier did not pick.
          onActiveIndexChange(0);
        } else {
          // Nothing matched at all — a scanner gun sends the code then Enter,
          // so surface it as an unknown barcode instead of silence.
          onCodeMiss?.(value.trim());
        }
        return;
      }
      case "Tab":
        // Let focus move on; blur dismisses the list.
        setDismissed(true);
        return;
    }
  }

  return (
    <div className="relative order-3 w-full min-w-0 flex-1 sm:order-none sm:w-auto sm:min-w-52">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label="Search products by name, SKU or barcode"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={
          open && activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined
        }
        aria-keyshortcuts="F1 ArrowDown ArrowUp Enter Escape Home End PageUp PageDown"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          if (value.trim() !== "") setDismissed(false);
        }}
        onBlur={() => setDismissed(true)}
        placeholder="Search products by name, SKU or barcode…"
        className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-9 text-base text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-amber-400 focus:bg-white focus:ring-2 focus:ring-amber-200 sm:h-10 sm:text-sm"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => {
            onValueChange("");
            onActiveIndexChange(-1);
          }}
          className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}

      {open && (
        // On phones/tablets this becomes a full-screen results sheet so every
        // suggestion is readable and tappable; on desktop it stays a dropdown.
        // preventDefault on mouse down keeps focus in the combobox while the
        // cashier clicks a suggestion; keyboard users never leave the input.
        <div
          className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl max-lg:fixed max-lg:inset-0 max-lg:z-50 max-lg:m-0 max-lg:flex max-lg:flex-col max-lg:rounded-none max-lg:border-0 max-lg:shadow-none"
          onMouseDown={(event) => event.preventDefault()}
        >
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:hidden">
            <button
              type="button"
              aria-label="Close search results"
              title="Close search"
              onClick={() => {
                setDismissed(true);
                onActiveIndexChange(-1);
                inputRef?.current?.blur();
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 active:bg-slate-200"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Search results
                {results.length > 0 ? ` · ${results.length} shown` : ""}
              </p>
              <p className="truncate text-sm font-semibold text-slate-800">
                {value.trim() === "" ? "All products" : `“${value.trim()}”`}
              </p>
            </div>
          </div>
          {isFetching && results.length === 0 && (
            <p
              role="status"
              className="px-4 py-3 text-sm text-slate-400 sm:px-3 sm:py-2.5 sm:text-xs"
            >
              Searching…
            </p>
          )}
          {isError && (
            <p role="alert" className="px-4 py-3 text-sm text-red-500 sm:px-3 sm:py-2.5 sm:text-xs">
              Search failed. Check the connection and try again.
            </p>
          )}
          {!isFetching && !isError && results.length === 0 && (
            <p className="px-4 py-3 text-sm text-slate-400 sm:px-3 sm:py-2.5 sm:text-xs">
              No products match “{value.trim()}”.
            </p>
          )}
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label="Product suggestions"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:max-h-96 lg:flex-none lg:pb-1.5"
          >
            {results.map((product, index) => {
              const { price, belowCost } = suggestionPrice(product);
              const meta = suggestionMeta(product);
              const highlighted = index === activeIndex;
              return (
                <li
                  key={product.id}
                  id={`${listboxId}-option-${index}`}
                  role="option"
                  aria-selected={highlighted}
                  aria-label={`${product.name}${price !== null ? `, KES ${price.toLocaleString("en-KE")}` : ", no price"}`}
                  onClick={() => choose(product)}
                  className={`flex cursor-pointer items-center gap-3.5 px-4 py-3.5 transition active:bg-amber-50 sm:gap-3 sm:px-3 sm:py-2.5 ${
                    highlighted ? "bg-amber-100" : "hover:bg-slate-50"
                  }`}
                >
                  <span className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-slate-100 sm:h-12 sm:w-12 sm:rounded-xl">
                    <ProductImage
                      imageUrl={product.image_url}
                      name={product.name}
                      className="h-full w-full object-cover"
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold leading-snug text-slate-800 sm:text-sm">
                        {product.name}
                      </span>
                      {product.tracking_mode === "service" && (
                        <span className="shrink-0 rounded-full bg-sky-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-sky-700">
                          Svc
                        </span>
                      )}
                    </span>
                    {meta !== "" && (
                      <span className="mt-0.5 block truncate text-xs text-slate-400 sm:text-[11px]">
                        {meta}
                      </span>
                    )}
                  </span>
                  <span
                    className={`shrink-0 text-right text-base font-bold leading-tight sm:text-sm ${belowCost ? "text-red-600" : "text-[#43b02a]"}`}
                    title={belowCost ? "Selling price is at or below cost" : undefined}
                  >
                    {price === null ? (
                      <span className="text-xs font-medium text-slate-400">No price</span>
                    ) : (
                      <>
                        <span className="block text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                          KES
                        </span>
                        {price.toLocaleString("en-KE")}
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {results.length > 0 && (
            <p className="hidden border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 lg:block">
              ↑↓ highlight · Enter add · Esc close
            </p>
          )}
        </div>
      )}
    </div>
  );
}
