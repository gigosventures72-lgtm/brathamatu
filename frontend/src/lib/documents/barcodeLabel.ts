import type { PosProduct } from "../api/pos";
import { formatMoney } from "../formatting";
import { escapeHtml } from "./document";

/**
 * Render a printable thermal barcode label for a product variant.
 * Designed for 58mm/80mm thermal printers with Code128/EAN-13.
 */
export function buildBarcodeLabelHtml(
  product: PosProduct,
  variantIndex: number,
  options?: { copies?: number; paperWidthMm?: 58 | 80 },
): string {
  const variant = product.variants[variantIndex];
  const paperWidthMm = options?.paperWidthMm ?? 80;
  const bodyWidthPx = Math.round(paperWidthMm * 3.78);
  const primaryBarcode = variant.barcodes.find((b) => b.is_primary)?.barcode ?? variant.barcodes[0]?.barcode ?? "";

  const price = variant.selling_price ?? 0;
  const currency = "KES";

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Label ${escapeHtml(product.name)}</title>
<style>
  body{font:12px Arial,sans-serif;color:#000;max-width:${bodyWidthPx}px;margin:8px auto;padding:4px}
  .label{border:1px solid #000;padding:6px;margin-bottom:4px}
  .name{font-weight:700;font-size:13px;text-align:center;margin:0 0 4px;word-break:break-word}
  .price{font-size:14px;font-weight:800;text-align:center;margin:0 0 4px;color:#111}
  .barcode-box{text-align:center;margin:4px 0}
  .barcode{font-family:monospace;font-size:16px;font-weight:700;letter-spacing:2px}
  .sku{font-size:10px;text-align:center;color:#444;margin:0}
  .brand{font-size:9px;text-align:center;color:#666;margin:0}
  @media print{body{margin:0}}
</style></head><body>
${Array.from({ length: options?.copies ?? 1 })
  .map(
    () => `
  <div class="label">
    <p class="name">${escapeHtml(product.name)}</p>
    ${variant.name ? `<p class="brand">${escapeHtml(variant.name)}</p>` : ""}
    <p class="price">${formatMoney(price, currency)}</p>
    ${primaryBarcode ? `
    <div class="barcode-box">
      <div class="barcode">${escapeHtml(primaryBarcode)}</div>
    </div>
    ` : ""}
    ${variant.sku ? `<p class="sku">SKU: ${escapeHtml(variant.sku)}</p>` : ""}
  </div>
  `,
  )
  .join("")}
</body></html>`;
}
