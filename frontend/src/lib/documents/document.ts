import type { TenantBranding } from "../api/tenant-settings";
import { formatMoney } from "../formatting";

export interface DocumentLine {
  name: string;
  detail?: string | null;
  quantity: number;
  unit?: string;
  unitPrice?: number | null;
  total: number;
}

export interface DocumentMetaRow {
  label: string;
  value: string;
}

export interface BrandedDocument {
  /** Large kind label, e.g. "TAX INVOICE", "PURCHASE ORDER". */
  kind: string;
  /** Document number, e.g. sale reference or PO reference. */
  reference: string;
  /** Optional secondary title under the kind (e.g. receipt number). */
  subtitle?: string | null;
  date?: string | null;
  /** Party heading, e.g. "Customer", "Supplier", "From branch". */
  partyLabel: string;
  partyName: string;
  /** Extra lines under the party name (phone, address, email…). */
  partyLines?: string[];
  /** Key/value rows under the header (terminal, cashier, status…). */
  metaRows?: DocumentMetaRow[];
  lines: DocumentLine[];
  /** Totals rows; the last `strong` row renders as the grand total. */
  totals: { label: string; value: string; strong?: boolean }[];
  /** Payment breakdown rows rendered under a "Payment" heading. */
  payments?: { label: string; value: string }[];
  notes?: string | null;
  status?: string | null;
  currency: string;
  /** Narrow thermal width (default) vs wider A4-ish layout. */
  wide?: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render a tenant-branded printable document. The tenant's footer text is
 * always followed by the mandatory "Powered by BrathaMatu" credit, which is
 * the literal last element in the document body.
 */
export function buildDocumentHtml(
  doc: BrandedDocument,
  branding: TenantBranding | null | undefined,
  tenantName: string,
): string {
  const brandColor = branding?.primary_color || "#1F2937";
  const width = doc.wide ? "720px" : "380px";
  const logo = branding?.logo_url
    ? `<img class="logo" src="${escapeHtml(branding.logo_url)}" alt="">`
    : "";

  const partyLines = (doc.partyLines ?? [])
    .filter(Boolean)
    .map((line) => `<p class="muted">${escapeHtml(line)}</p>`)
    .join("");

  const metaRows = (doc.metaRows ?? [])
    .filter((row) => row.value)
    .map(
      (row) =>
        `<p class="meta"><span>${escapeHtml(row.label)}</span><span>${escapeHtml(row.value)}</span></p>`,
    )
    .join("");

  const rows = doc.lines
    .map((line) => {
      const qty =
        line.unitPrice != null
          ? `${line.quantity}${line.unit ? ` ${escapeHtml(line.unit)}` : ""} × ${formatMoney(line.unitPrice, doc.currency)}`
          : `${line.quantity}${line.unit ? ` ${escapeHtml(line.unit)}` : ""}`;
      return `<tr>
        <td>${escapeHtml(line.name)}${line.detail ? `<small>${escapeHtml(line.detail)}</small>` : ""}</td>
        <td class="num">${qty}</td>
        <td class="num">${formatMoney(line.total, doc.currency)}</td>
      </tr>`;
    })
    .join("");

  const totals = doc.totals
    .map(
      (row) =>
        `<p class="total${row.strong ? " grand" : ""}"><span>${escapeHtml(row.label)}</span><strong>${escapeHtml(row.value)}</strong></p>`,
    )
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(doc.kind)} ${escapeHtml(doc.reference)}</title>
<style>
  body{font:14px/1.45 Arial,sans-serif;color:#111;max-width:${width};margin:24px auto;padding:0 12px}
  h1,p{text-align:center;margin:0 0 8px}h1{font-size:20px;color:${brandColor}}
  h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:${brandColor};margin:14px 0 4px}
  .muted{color:#555;font-size:12px}.meta{display:flex;justify-content:space-between;font-size:12px;color:#444;margin:3px 0}
  .logo{display:block;max-width:150px;max-height:72px;object-fit:contain;margin:0 auto 10px}
  .brand-rule{border:0;border-top:2px solid ${brandColor};margin:12px 0}
  .party{text-align:left;margin:14px 0 4px}.party strong{display:block;font-size:13px}
  table{width:100%;border-collapse:collapse;margin:14px 0}
  th,td{text-align:left;padding:7px 3px;border-bottom:1px solid #ddd;font-size:12px}
  td.num{text-align:right;white-space:nowrap}td small{display:block;color:#555}
  th.num{text-align:right}
  .total{display:flex;justify-content:space-between;margin:6px 0;font-size:13px}
  .grand{font-size:16px;border-top:1px solid #111;padding-top:8px;font-weight:bold}
  .payments{margin-top:10px}.payments .pay{display:flex;justify-content:space-between;font-size:12px;margin:4px 0}
  .notes{margin-top:14px;padding:10px;border:1px dashed #bbb;font-size:12px;color:#444}
  .status{display:inline-block;border:1px solid #999;border-radius:999px;padding:2px 10px;font-size:11px;text-transform:uppercase;letter-spacing:.06em}
  .powered{margin-top:18px;font-size:11px;letter-spacing:.05em;color:${brandColor}}
  button{display:block;margin:20px auto;padding:10px 18px}
  @media print{body{margin:0 auto}button{display:none}}
</style></head><body>
${logo}
<h1>${escapeHtml(branding?.receipt_title || tenantName || "BrathaMatu")}</h1>
${branding?.header_text ? `<p>${escapeHtml(branding.header_text)}</p>` : ""}
<hr class="brand-rule">
${branding?.business_address ? `<p class="muted">${escapeHtml(branding.business_address)}</p>` : ""}
${branding?.business_phone ? `<p class="muted">${escapeHtml(branding.business_phone)}</p>` : ""}
${branding?.business_email ? `<p class="muted">${escapeHtml(branding.business_email)}</p>` : ""}
<h2>${escapeHtml(doc.kind)}</h2>
<p class="muted">${escapeHtml(doc.reference)}${doc.subtitle ? ` · ${escapeHtml(doc.subtitle)}` : ""}</p>
${doc.date ? `<p class="muted">${escapeHtml(doc.date)}</p>` : ""}
${doc.status ? `<p><span class="status">${escapeHtml(doc.status)}</span></p>` : ""}
${metaRows}
<div class="party"><strong>${escapeHtml(doc.partyLabel)}: ${escapeHtml(doc.partyName)}</strong>${partyLines}</div>
<table><thead><tr><th>Item</th><th class="num">Qty / Price</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table>
<div class="totals">${totals}</div>
${(doc.payments ?? []).length ? `<h2>Payment</h2>${doc.payments!.map((p) => `<p class="pay"><span>${escapeHtml(p.label)}</span><strong>${escapeHtml(p.value)}</strong></p>`).join("")}` : ""}
${doc.notes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(doc.notes)}</div>` : ""}
<p class="muted">${escapeHtml(branding?.footer_text || "Thank you for shopping with us.")}</p>
<p class="powered">Powered by BrathaMatu</p>
<button onclick="window.print()">Print / Save as PDF</button>
</body></html>`;
}

/** Open a print window with the given document HTML and trigger printing. */
export function printDocumentHtml(title: string, html: string): Window | null {
  const printWindow = window.open("", "_blank", "width=820,height=900");
  if (!printWindow) return null;
  printWindow.document.write(
    html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`),
  );
  printWindow.document.close();
  printWindow.opener = null;
  window.setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 250);
  return printWindow;
}
