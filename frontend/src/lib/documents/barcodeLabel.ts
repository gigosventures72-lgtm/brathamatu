import type { Product } from "../api/schemas";
import { formatKes } from "../formatting";
import { escapeHtml } from "./document";

/**
 * Printable thermal barcode labels.
 *
 * Barcodes are rendered as real Code 128-B symbols (SVG bars) so they scan
 * with any USB/Bluetooth/laser scanner — not just the human-readable number.
 */

// Code 128-B symbol patterns: each entry encodes 6 elements (bar/space widths)
// using the standard table (values 0-106 plus stop 106).
const CODE128_PATTERNS: string[] = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
];

const CODE128_VALUES: Record<string, number> = {};
for (let i = 0; i < CODE128_PATTERNS.length; i++) {
  CODE128_VALUES[CODE128_PATTERNS[i]] = i;
}

/**
 * Encode ASCII text as Code 128-B module widths (1 = bar, alternating).
 * Returns null when the text contains characters outside printable ASCII.
 */
function encodeCode128B(text: string): number[] | null {
  const codes: number[] = [104]; // Start B
  let checksum = 104;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) return null;
    const value = code - 32;
    codes.push(value);
    checksum += value * (i + 1);
  }
  codes.push(checksum % 103); // Checksum
  codes.push(106); // Stop

  const widths: number[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    for (let i = 0; i < pattern.length; i++) {
      widths.push(parseInt(pattern[i], 10));
    }
  }
  return widths;
}

/** Render a Code 128-B barcode as an inline SVG string (with quiet zones). */
export function barcodeToSvg(text: string, width = 220, height = 44): string | null {
  const widths = encodeCode128B(text);
  if (!widths) return null;

  const totalModules = widths.reduce((sum, w) => sum + w, 0);
  // Code 128 requires a quiet zone of at least 10 modules on each side.
  const moduleWidth = width / (totalModules + 20);
  const quietZone = 10 * moduleWidth;
  const barHeight = height;

  let x = quietZone;
  let rects = "";
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i] * moduleWidth;
    if (i % 2 === 0) {
      // Bar (even index = bar in Code 128)
      rects += `<rect x="${x.toFixed(2)}" y="0" width="${Math.max(w, 0.4).toFixed(2)}" height="${barHeight}" fill="#000"/>`;
    }
    x += w;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${rects}</svg>`;
}

export interface BarcodeLabelItem {
  product: Product;
  variantIndex: number;
  copies?: number;
}

function variantPrice(product: Product, variantIndex: number): number | null {
  const variant = product.variants[variantIndex];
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
