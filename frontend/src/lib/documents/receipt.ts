import type { PosSale } from "../api/pos";
import type { TenantBranding } from "../api/tenant-settings";
import { formatMoney } from "../formatting";
import { escapeHtml } from "./document";

/**
 * Render the thermal-style POS receipt for a sale. Shares the document
 * conventions: tenant branding up top, tenant footer text, and the
 * mandatory "Powered by BrathaMatu Technologies" credit as the last line.
 */
export function buildReceiptHtml(
  sale: PosSale,
  branding: TenantBranding | null | undefined,
  tenantName: string,
): string {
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

  return `<!doctype html>
      <html><head><meta charset="utf-8"><title>Receipt ${escapeHtml(sale.receipt?.receipt_number ?? sale.receipt_number ?? sale.reference)}</title>
      <style>
        body{font:14px/1.45 Arial,sans-serif;color:#111;max-width:380px;margin:24px auto;padding:0 12px}
        h1,p{text-align:center;margin:0 0 8px}h1{font-size:20px;color:${brandColor}}.muted{color:#555;font-size:12px}
        .logo{display:block;max-width:150px;max-height:72px;object-fit:contain;margin:0 auto 10px}
        .brand-rule{border:0;border-top:2px solid ${brandColor};margin:12px 0}
        table{width:100%;border-collapse:collapse;margin:18px 0}
        th,td{text-align:left;padding:7px 3px;border-bottom:1px solid #ddd;font-size:12px}
        td small{display:block;color:#555} .totals p,.payments p{display:flex;justify-content:space-between;text-align:left;margin:6px 0}
        .grand{font-size:17px;border-top:1px solid #111;padding-top:8px}
        .powered{margin-top:16px;font-size:11px;letter-spacing:.05em;color:${brandColor}}
        button{display:block;margin:20px auto;padding:10px 18px}
        @media print{body{margin:0 auto}button{display:none}}
      </style></head><body>
      ${logo}
      <h1>${escapeHtml(branding?.receipt_title || tenantName || "BrathaMatu POS")}</h1>
      ${branding?.header_text ? `<p>${escapeHtml(branding.header_text)}</p>` : ""}
      <hr class="brand-rule">
      ${branding?.business_address ? `<p class="muted">${escapeHtml(branding.business_address)}</p>` : ""}
      ${branding?.business_phone ? `<p class="muted">${escapeHtml(branding.business_phone)}</p>` : ""}
      ${branding?.business_email ? `<p class="muted">${escapeHtml(branding.business_email)}</p>` : ""}
      <p class="muted">Receipt ${escapeHtml(sale.receipt?.receipt_number ?? sale.receipt_number ?? sale.reference)}</p>
      <p class="muted">${escapeHtml(sale.reference)} · ${escapeHtml(sale.terminal_name ?? "")}</p>
      <p class="muted">${escapeHtml(sale.created_at ? new Date(sale.created_at).toLocaleString("en-KE") : "")}</p>
      <hr><p>${escapeHtml(sale.customer ?? "Walk-in customer")}</p>
      ${orderType ? `<p class="muted">${escapeHtml(orderType)}${tableReference ? ` · ${escapeHtml(tableReference)}` : ""}</p>` : ""}
      ${sale.notes ? `<p class="muted"><strong>Order note:</strong> ${escapeHtml(sale.notes)}</p>` : ""}
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">
        <p><span>Subtotal</span><strong>${money(sale.subtotal, sale.currency)}</strong></p>
        <p><span>Tax</span><strong>${money(sale.tax_amount, sale.currency)}</strong></p>
        <p><span>Discount</span><strong>-${money(sale.discount_amount, sale.currency)}</strong></p>
        <p class="grand"><span>Total</span><strong>${money(sale.total_amount, sale.currency)}</strong></p>
      </div>
      <div class="payments"><h2>Payment</h2>${payments}</div>
      ${sale.cash_change && sale.cash_change > 0 ? `<p><span>Change</span> <strong>${money(sale.cash_change, sale.currency)}</strong></p>` : ""}
      <p class="muted">${escapeHtml(branding?.footer_text || "Thank you for shopping with us.")}</p>
      <p class="powered">Powered by BrathaMatu Technologies</p>
      <button onclick="window.print()">Print receipt</button>
      </body></html>`;
}
