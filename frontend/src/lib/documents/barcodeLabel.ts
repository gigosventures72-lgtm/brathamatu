import type { Product } from "../api/schemas";
import { formatKes } from "../formatting";
import { escapeHtml } from "./document";
import { barcodeToSvg } from "./code128";

/**
 * Printable thermal barcode labels (HTML/print-window version).
 * Barcodes are rendered as real Code 128-B symbols so they scan with any
 * USB/Bluetooth/laser scanner. For PDF output see barcodeLabelsPdf.ts.
 */

export interface BarcodeLabelItem {
  product: Product;
  variantIndex: number;
  copies?: number;
}

function variantPrice(product: Product, _variantIndex: number): number | null {
  // Product-level selling price is authoritative; variants share it unless
  // a POS option overrides per-activity pricing.
  return product.selling_price ?? null;
}

function variantBarcode(product: Product, variantIndex: number): string {
  const variant = product.variants[variantIndex];
  const barcode =
    variant?.barcodes.find((b) => b.is_primary)?.barcode ??
    variant?.barcodes[0]?.barcode ??
    product.barcode ??
    "";
  return barcode;
}

/** Build one printable label's inner HTML for a product variant. */
function labelInnerHtml(product: Product, variantIndex: number): string {
  const variant = product.variants[variantIndex];
  const barcode = variantBarcode(product, variantIndex);
  const svg = barcode ? barcodeToSvg(barcode, 220, 40) : null;
  const price = variantPrice(product, variantIndex);
  const variantName = variant?.name ?? product.variant_name ?? null;

  return `
    <div class="label-inner">
      <p class="label-name">${escapeHtml(product.name)}</p>
      ${variantName ? `<p class="label-variant">${escapeHtml(variantName)}</p>` : ""}
      ${svg ? `<div class="label-barcode">${svg}</div>` : ""}
      <div class="label-meta">
        ${barcode ? `<span class="label-code">${escapeHtml(barcode)}</span>` : '<span class="label-code">No barcode</span>'}
        ${price != null ? `<span class="label-price">${escapeHtml(formatKes(price))}</span>` : ""}
      </div>
      ${variant?.sku || product.sku ? `<p class="label-sku">SKU: ${escapeHtml(variant?.sku ?? product.sku ?? "")}</p>` : ""}
    </div>`;
}

/**
 * Build a complete printable HTML document containing one or more barcode
 * labels. Designed for 58mm/80mm thermal rolls — labels stack vertically.
 */
export function buildBarcodeLabelsSheetHtml(
  items: BarcodeLabelItem[],
  options?: { paperWidthMm?: 58 | 80 },
): string {
  const paperWidthMm = options?.paperWidthMm ?? 80;
  const bodyWidthPx = Math.round(paperWidthMm * 3.78);

  const labels = items
    .flatMap((item) =>
      Array.from({ length: item.copies ?? 1 }, () => labelInnerHtml(item.product, item.variantIndex)),
    )
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Barcode Labels</title>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: Arial, Helvetica, sans-serif;
    color: #000;
    max-width: ${bodyWidthPx}px;
    margin: 0 auto;
    padding: 6px 4px;
    background: #fff;
  }
  .label {
    border: 1px solid #000;
    padding: 6px 8px;
    margin: 0 0 6px 0;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  .label-inner { text-align: center; }
  .label-name {
    font-size: 13px;
    font-weight: 700;
    margin: 0 0 2px 0;
    text-transform: uppercase;
    letter-spacing: 0.2px;
    word-break: break-word;
    line-height: 1.25;
  }
  .label-variant {
    font-size: 10px;
    color: #333;
    margin: 0 0 4px 0;
    font-weight: 600;
  }
  .label-barcode {
    margin: 4px auto;
    line-height: 0;
  }
  .label-barcode svg { max-width: 100%; height: auto; }
  .label-meta {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-top: 3px;
  }
  .label-code {
    font-family: "Courier New", monospace;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 1px;
  }
  .label-price {
    font-size: 14px;
    font-weight: 800;
  }
  .label-sku {
    font-size: 9px;
    color: #444;
    margin: 2px 0 0 0;
  }
  @media print {
    body { margin: 0; padding: 2mm; }
    .label { border-width: 0.5pt; }
  }
</style></head><body>
${labels}
</body></html>`;
}
