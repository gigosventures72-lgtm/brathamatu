import QRCode from "qrcode";
import type { PosSale } from "../api/pos";
import type { TenantBranding } from "../api/tenant-settings";
import { formatMoney } from "../formatting";
import { escapeHtml } from "./document";

/** Deterministic short hash used as the printed eTIMS signature placeholder. */
function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Render a QR code as an inline SVG so receipts stay self-contained. */
function qrCodeSvg(text: string, pixelSize = 84): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const count = qr.modules.size;
  const cells: string[] = [];
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.modules.get(row, col)) {
        cells.push(`<rect x="${col}" y="${row}" width="1" height="1"/>`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${count} ${count}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${count}" height="${count}" fill="#ffffff"/><g fill="#000000">${cells.join("")}</g></svg>`;
}

/**
 * Render the thermal-style POS receipt for a sale. Shares the document
 * conventions: tenant branding up top, tenant footer text, and the
 * mandatory "Powered by BrathaMatu Technologies" credit as the last line.
 * When the tenant enables KRA eTIMS the receipt gains the tax-invoice
 * header, KRA PIN, VAT labelling and the eTIMS verification block.
 */
export function buildReceiptHtml(
  sale: PosSale,
  branding: TenantBranding | null | undefined,
  tenantName: string,
  options?: { duplicate?: boolean; paperWidthMm?: 58 | 80 },
): string {
  const duplicate = options?.duplicate === true;
  const paperWidthMm = options?.paperWidthMm ?? 80;
  // ~96dpi: 1mm ≈ 3.78px. 58mm rolls need a narrower body than 80mm.
  const bodyWidthPx = Math.round(paperWidthMm * 3.78);
  const brandColor = escapeHtml(branding?.primary_color ?? "#111111");
  const logo = branding?.logo_url
    ? `<img class="logo" src="${escapeHtml(branding.logo_url)}" alt="${escapeHtml(branding.receipt_title ?? "")} logo">`
    : "";
  const money = (amount: number, currency: string) => formatMoney(amount, currency);

  const rows = sale.items
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.product_name)}<small>${escapeHtml(item.sku ?? "")}</small>
          ${(item.options ?? []).map((option) => `<small>${escapeHtml(option.label)}${option.price > 0 ? ` · +${money(option.price, sale.currency)}` : ""}</small>`).join("")}
        </td>
        <td>${item.quantity}</td>
        <td>${money(item.unit_price, sale.currency)}</td>
        <td>${money(item.line_total + item.tax_amount - item.discount_amount, sale.currency)}</td>
      </tr>`,
    )
    .join("");
  const payments = sale.payments
    .map(
      (payment) => `
      <p><span>${escapeHtml(payment.method.toUpperCase())}${payment.collection_type === "credit_collection" ? " · CREDIT COLLECTION" : ""}${payment.reference ? ` · ${escapeHtml(payment.reference)}` : ""}</span>
      <strong>${money(payment.amount, sale.currency)}</strong></p>`,
    )
    .join("");
  const orderType =
    typeof sale.profile_context?.order_type === "string" ? sale.profile_context.order_type : null;
  const tableReference =
    typeof sale.profile_context?.table_reference === "string"
      ? sale.profile_context.table_reference
      : null;

  const etims = branding?.etims;
  const etimsEnabled = etims?.enabled === true && (etims.kra_pin ?? "") !== "";
  const invoiceNumber = sale.receipt?.receipt_number ?? sale.receipt_number ?? sale.reference;

  let etimsBlock = "";
  if (etimsEnabled && etims) {
    const qrPayload = JSON.stringify({
      c: "ETIMS",
      pin: etims.kra_pin,
      inv: invoiceNumber,
      ref: sale.reference,
      dt: sale.created_at,
      amt: sale.total_amount,
      cur: sale.currency,
      ...(etims.branch_id ? { br: etims.branch_id } : {}),
      ...(etims.device_serial ? { dev: etims.device_serial } : {}),
    });
    etimsBlock = `
      <div class="etims">
        <p class="etims-title">KRA eTIMS TAX INVOICE</p>
        <table class="etims-fields">
          <tr><td>CU Invoice No.</td><td>${escapeHtml(invoiceNumber)}</td></tr>
          <tr><td>Internal Data</td><td>${escapeHtml(sale.reference)}</td></tr>
          <tr><td>Signature</td><td>${escapeHtml(`SIG-${shortHash(qrPayload)}`)}</td></tr>
        </table>
        <div class="etims-qr">${qrCodeSvg(qrPayload)}</div>
        <p class="muted etims-note">Verify this tax invoice at KRA eTIMS — scan the QR code.</p>
      </div>`;
  }

  return `<!doctype html>
      <html><head><meta charset="utf-8"><title>${etimsEnabled ? "Tax Invoice" : "Receipt"} ${escapeHtml(invoiceNumber)}</title>
      <style>
        body{font:13px/1.5 Arial,sans-serif;color:#000;max-width:${bodyWidthPx}px;margin:24px auto;padding:0 12px}
        h1{font-size:22px;font-weight:800;color:${brandColor};text-align:center;margin:0 0 6px;text-transform:uppercase;letter-spacing:.03em}
        p{text-align:center;margin:0 0 6px}.muted{color:#333;font-size:11px}
        .logo{display:block;max-width:160px;max-height:80px;object-fit:contain;margin:0 auto 8px}
        .brand-rule{border:0;border-top:3px solid ${brandColor};margin:14px 0}
        table{width:100%;border-collapse:collapse;margin:16px 0}
        th{font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:.05em;text-align:left;padding:8px 4px;border-bottom:2px solid #000;color:#000}
        td{font-weight:500;text-align:left;padding:6px 4px;border-bottom:1px solid #eee;font-size:12px}
        td small{display:block;color:#444;font-size:10px;margin-top:1px}
        .totals p,.payments p{display:flex;justify-content:space-between;text-align:left;margin:4px 0;font-size:12px;font-weight:500}
        .grand{font-size:18px;font-weight:800;border-top:2px solid #000;padding-top:10px;margin-top:10px;color:${brandColor}}
        .etims{margin-top:18px;border-top:2px dashed #666;padding-top:12px;text-align:center}
        .etims-title{font-weight:900;letter-spacing:.1em;font-size:13px;color:#000;text-transform:uppercase}
        .etims-fields{margin:10px 0;font-size:11px}
        .etims-fields td{border:none;padding:3px 8px;text-align:left;font-weight:500}
        .etims-fields td:first-child{color:#444;font-weight:600}
        .etims-qr{display:flex;justify-content:center;margin:10px 0}
        .etims-note{font-size:10px;font-weight:500;color:#333}
        .powered{margin-top:18px;font-size:10px;letter-spacing:.06em;color:${brandColor};font-weight:600;text-transform:uppercase}
        .duplicate-banner{display:inline-block;margin:8px auto 0;padding:4px 16px;border:3px solid #b91c1c;border-radius:8px;color:#b91c1c;font-weight:900;font-size:14px;letter-spacing:.15em;text-transform:uppercase}
        .watermark{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:10}
        .watermark span{transform:rotate(-32deg);font-size:72px;font-weight:900;letter-spacing:.2em;color:rgba(185,28,28,.12);white-space:nowrap;text-transform:uppercase}
        button{display:block;margin:20px auto;padding:10px 18px}
        @media print{
          body{margin:0 auto}
          button{display:none}
          .watermark span{color:rgba(185,28,28,.15)}
          h1,h2,hr,.brand-rule{page-break-after:avoid;break-after:avoid}
          thead{display:table-header-group}
          .totals,.payments,.etims{page-break-inside:avoid;break-inside:avoid}
          p{orphans:3;widows:3}
        }
      </style></head><body>
      ${duplicate ? `<div class="watermark" aria-hidden="true"><span>DUPLICATE COPY</span></div>` : ""}
      ${logo}
      <h1>${escapeHtml(branding?.receipt_title || tenantName || "BrathaMatu POS")}</h1>
      ${duplicate ? `<p><span class="duplicate-banner">DUPLICATE COPY</span></p>` : ""}
      ${etimsEnabled ? `<p class="muted" style="font-weight:700;letter-spacing:.06em">TAX INVOICE</p>` : ""}
      ${branding?.header_text ? `<p>${escapeHtml(branding.header_text)}</p>` : ""}
      <hr class="brand-rule">
      ${branding?.business_address ? `<p class="muted">${escapeHtml(branding.business_address)}</p>` : ""}
      ${branding?.business_phone ? `<p class="muted">${escapeHtml(branding.business_phone)}</p>` : ""}
      ${branding?.business_email ? `<p class="muted">${escapeHtml(branding.business_email)}</p>` : ""}
      ${etimsEnabled ? `<p class="muted">KRA PIN: ${escapeHtml(etims?.kra_pin ?? "")}${etims?.branch_id ? ` · Branch: ${escapeHtml(etims.branch_id)}` : ""}</p>` : ""}
      <p class="muted">${etimsEnabled ? "Invoice" : "Receipt"} ${escapeHtml(invoiceNumber)}</p>
      <p class="muted">${escapeHtml(sale.reference)} · ${escapeHtml(sale.terminal_name ?? "")}</p>
      <p class="muted">${escapeHtml(sale.created_at ? new Date(sale.created_at).toLocaleString("en-KE") : "")}</p>
      <hr><p>${escapeHtml(sale.customer ?? "Walk-in customer")}</p>
      ${orderType ? `<p class="muted">${escapeHtml(orderType)}${tableReference ? ` · ${escapeHtml(tableReference)}` : ""}</p>` : ""}
      ${sale.notes ? `<p class="muted"><strong>Order note:</strong> ${escapeHtml(sale.notes)}</p>` : ""}
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">
        <p><span>Subtotal</span><strong>${money(sale.subtotal, sale.currency)}</strong></p>
        <p><span>${etimsEnabled ? "VAT / Tax" : "Tax"}</span><strong>${money(sale.tax_amount, sale.currency)}</strong></p>
        <p><span>Discount</span><strong>-${money(sale.discount_amount, sale.currency)}</strong></p>
        ${(sale.loyalty_discount_amount ?? 0) > 0 ? `<p><span>Points discount</span><strong>-${money(sale.loyalty_discount_amount ?? 0, sale.currency)}</strong></p>` : ""}
        <p class="grand"><span>Total</span><strong>${money(sale.total_amount, sale.currency)}</strong></p>
      </div>
      ${(sale.loyalty_points_earned ?? 0) > 0 || (sale.loyalty_points_redeemed ?? 0) > 0 ? `<p class="muted">Loyalty: +${sale.loyalty_points_earned ?? 0} pts earned${(sale.loyalty_points_redeemed ?? 0) > 0 ? ` · ${sale.loyalty_points_redeemed} pts redeemed` : ""}</p>` : ""}
      <div class="payments"><h2>Payment</h2>${payments}</div>
      ${sale.cash_change && sale.cash_change > 0 ? `<p><span>Change</span> <strong>${money(sale.cash_change, sale.currency)}</strong></p>` : ""}
      ${etimsBlock}
      <p class="muted">${escapeHtml(branding?.footer_text || "Thank you for shopping with us.")}</p>
      <p class="powered">Powered by BrathaMatu Technologies</p>
      <button onclick="window.print()">Print receipt</button>
      </body></html>`;
}
