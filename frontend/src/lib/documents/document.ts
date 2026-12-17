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
  /** Optional dated ledger (e.g. customer statement) rendered instead of the item table. */
  ledger?: {
    headers: [string, string, string, string, string];
    rows: {
      date: string;
      description: string;
      debit: string;
      credit: string;
      balance: string;
    }[];
  };
  /** Totals rows; the last `strong` row renders as the grand total. */
  totals: { label: string; value: string; strong?: boolean }[];
  /** Payment breakdown rows rendered under a "Payment" heading. */
  payments?: { label: string; value: string }[];
  notes?: string | null;
  status?: string | null;
  currency: string;
  /** Narrow thermal width (default) vs wider A4-ish layout. */
  wide?: boolean;
  /** Render a "DUPLICATE COPY" watermark — set for reprints of completed documents. */
  duplicate?: boolean;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Render a tenant-branded printable document. The tenant's footer text is
 * always followed by the mandatory "Powered by BrathaMatu Technologies" credit, which is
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

  const ledgerRows = (doc.ledger?.rows ?? [])
    .map(
      (row) => `<tr>
        <td>${escapeHtml(row.date)}</td>
        <td>${escapeHtml(row.description)}</td>
        <td class="num">${escapeHtml(row.debit)}</td>
        <td class="num">${escapeHtml(row.credit)}</td>
        <td class="num"><strong>${escapeHtml(row.balance)}</strong></td>
      </tr>`,
    )
    .join("");
  const table = doc.ledger
    ? `<table><thead><tr><th>${escapeHtml(doc.ledger.headers[0])}</th><th>${escapeHtml(doc.ledger.headers[1])}</th><th class="num">${escapeHtml(doc.ledger.headers[2])}</th><th class="num">${escapeHtml(doc.ledger.headers[3])}</th><th class="num">${escapeHtml(doc.ledger.headers[4])}</th></tr></thead><tbody>${ledgerRows}</tbody></table>`
    : `<table><thead><tr><th>Item</th><th class="num">Qty / Price</th><th class="num">Total</th></tr></thead><tbody>${rows}</tbody></table>`;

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
  .duplicate-banner{display:inline-block;margin:6px auto 0;padding:3px 14px;border:2px solid #b91c1c;border-radius:6px;color:#b91c1c;font-weight:700;font-size:13px;letter-spacing:.12em}
  .watermark{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:10}
  .watermark span{transform:rotate(-32deg);font-size:64px;font-weight:800;letter-spacing:.18em;color:rgba(185,28,28,.10);white-space:nowrap;text-transform:uppercase}
  button{display:block;margin:20px auto;padding:10px 18px}
  @media print{body{margin:0 auto}button{display:none}.watermark span{color:rgba(185,28,28,.14)}}
</style></head><body>
${doc.duplicate ? `<div class="watermark" aria-hidden="true"><span>DUPLICATE COPY</span></div>` : ""}
${logo}
<h1>${escapeHtml(branding?.receipt_title || tenantName || "BrathaMatu")}</h1>
${doc.duplicate ? `<p><span class="duplicate-banner">DUPLICATE COPY</span></p>` : ""}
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
${table}
<div class="totals">${totals}</div>
${(doc.payments ?? []).length ? `<h2>Payment</h2>${doc.payments!.map((p) => `<p class="pay"><span>${escapeHtml(p.label)}</span><strong>${escapeHtml(p.value)}</strong></p>`).join("")}` : ""}
${doc.notes ? `<div class="notes"><strong>Notes:</strong> ${escapeHtml(doc.notes)}</div>` : ""}
<p class="muted">${escapeHtml(branding?.footer_text || "Thank you for shopping with us.")}</p>
<p class="powered">Powered by BrathaMatu Technologies</p>
<button onclick="window.print()">Print / Save as PDF</button>
</body></html>`;
}

/**
 * Base print rules injected into EVERY print/preview window so web printing
 * is consistent and professional:
 * - interactive chrome (buttons, the preview action bar) never reaches paper
 * - brand colours, borders and backgrounds print exactly as designed instead
 *   of being stripped by the browser's default print optimisation
 * - the page lays out as the document alone — nothing else can leak in
 */
const PRINT_BASE_CSS = `<style>@media print{
button,#bm-view-bar,.bm-no-print{display:none!important}
html{ -webkit-print-color-adjust:exact; print-color-adjust:exact }
body{margin:0 auto;-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,h3,hr,.brand-rule,.party{page-break-after:avoid;break-after:avoid}
table{page-break-inside:auto}
thead{display:table-header-group}
tfoot{display:table-footer-group}
tr,td,th,.total,.payments,.etims,.notes,.totals{page-break-inside:avoid;break-inside:avoid}
p{orphans:3;widows:3}
}</style>`;

/**
 * Injected into every print popup: print-safe base styles plus an
 * auto-close handler — once the print dialog finishes, whether the user
 * printed or cancelled, the window closes itself so no orphan document
 * window is left behind on the till and nothing reprints until the next
 * explicit request.
 */
const PRINT_AUTO_CLOSE_SCRIPT = `<script>(function(){var done=false;function close(){if(done)return;done=true;setTimeout(function(){try{window.close()}catch(e){}},100)}window.addEventListener("afterprint",close);var mq=window.matchMedia("print");if(mq.addEventListener){mq.addEventListener("change",function(e){if(!e.matches)close()})}})();</script>`;

/**
 * Injected into print/preview windows: once the document has fully loaded
 * (images included), measure the rendered height and pin the printed page to
 * exactly that size. Roll-fed printer drivers otherwise treat the page as the
 * full roll length and keep feeding blank paper long after the receipt ends.
 * `__BM_PAGE_W__` is replaced with the paper width in mm (0 disables sizing).
 */
const PRINT_FIT_SCRIPT = `<script>(function(){
var fitted=false;
function fit(){
  if(fitted)return;fitted=true;
  try{
    var w=__BM_PAGE_W__;
    var h=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0);
    if(w>0&&h>0){
      var st=document.createElement("style");
      st.textContent="@page{size:"+w+"mm "+Math.ceil(h*25.4/96)+"mm;margin:0}";
      document.head.appendChild(st);
    }
  }catch(e){}
}
var done=false;
function ready(){
  if(done)return;done=true;
  fit();
  if(window.__bmAutoPrint){window.__bmAutoPrint=false;window.print();}
}
if(document.readyState==="complete"){ready();}else{
  window.addEventListener("load",ready);
  setTimeout(ready,4000);
}
})();</script>`;

function withPrintAutoClose(html: string, options?: { paperWidthMm?: number; autoPrint?: boolean }): string {
  let out = html;
  if (/<head[^>]*>/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, `<head$1>${PRINT_BASE_CSS}`);
  } else {
    out = `${PRINT_BASE_CSS}${out}`;
  }
  const widthMm = options?.paperWidthMm && options.paperWidthMm > 0 ? options.paperWidthMm : 0;
  const fitScript = PRINT_FIT_SCRIPT.replace("__BM_PAGE_W__", String(widthMm));
  const autoPrintFlag = options?.autoPrint ? "window.__bmAutoPrint=true;" : "";
  const tail = `${autoPrintFlag}${fitScript}${PRINT_AUTO_CLOSE_SCRIPT}`;
  return /<\/body>/i.test(out)
    ? out.replace(/<\/body>/i, `${tail}</body>`)
    : `${out}${tail}`;
}

/** Open a print window with the given document HTML and trigger printing. */
export function printDocumentHtml(
  title: string,
  html: string,
  options?: { paperWidthMm?: number },
): Window | null {
  const printWindow = window.open("", "_blank", "width=820,height=900");
  if (!printWindow) return null;
  printWindow.document.write(
    withPrintAutoClose(html, { ...options, autoPrint: true }).replace(
      /<title>[^<]*<\/title>/,
      `<title>${escapeHtml(title)}</title>`,
    ),
  );
  printWindow.document.close();
  printWindow.opener = null;
  window.setTimeout(() => printWindow.focus(), 250);
  return printWindow;
}

/**
 * Open a document in a new window for viewing BEFORE printing. Unlike
 * {@link printDocumentHtml} this never triggers the print dialog itself —
 * an on-page action bar (Print / Download / Close) is injected so the user
 * can review the document, then print, save, or dismiss it. The bar is
 * hidden by `@media print` and the window still auto-closes after printing.
 */
export function viewDocumentHtml(
  title: string,
  html: string,
  options?: { paperWidthMm?: number },
): Window | null {
  const viewWindow = window.open("", "_blank", "width=860,height=960");
  if (!viewWindow) return null;
  const safeHtml = JSON.stringify(html).replace(/</g, "\\u003c");
  const bar = `<div id="bm-view-bar" style="position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;gap:8px;justify-content:center;align-items:center;padding:10px 12px;background:#111827;color:#fff;font:13px Arial,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.25)">
<button onclick="window.print()" style="padding:8px 18px;border:0;border-radius:6px;background:#2563eb;color:#fff;font-weight:700;cursor:pointer">Print</button>
<button onclick="var a=document.createElement('a');a.href=URL.createObjectURL(new Blob([__bmDocHtml],{type:'text/html'}));a.download=${JSON.stringify(title)}+'.html';a.click()" style="padding:8px 18px;border:0;border-radius:6px;background:#374151;color:#fff;font-weight:600;cursor:pointer">Download</button>
<button onclick="window.close()" style="padding:8px 18px;border:0;border-radius:6px;background:#6b7280;color:#fff;font-weight:600;cursor:pointer">Close</button>
</div>
<style>@media print{#bm-view-bar{display:none!important}body{padding-top:0!important}}</style>
<script>var __bmDocHtml=${safeHtml};document.body.style.paddingTop='52px'</script>`;
  const injected = /<\/body>/i.test(html)
    ? html.replace(/<\/body>/i, `${bar}</body>`)
    : `${html}${bar}`;
  viewWindow.document.write(
    withPrintAutoClose(injected, options).replace(
      /<title>[^<]*<\/title>/,
      `<title>${escapeHtml(title)}</title>`,
    ),
  );
  viewWindow.document.close();
  viewWindow.opener = null;
  viewWindow.focus();
  return viewWindow;
}

/** Build a filesystem-safe download name from a document's kind and reference. */
export function documentFileName(doc: Pick<BrandedDocument, "kind" | "reference">): string {
  const slug = `${doc.kind} ${doc.reference}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "document"}.html`;
}

/** Download the rendered document HTML as a file. */
export function downloadDocumentHtml(fileName: string, html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export type DocumentShareResult = "shared" | "copied" | "downloaded" | "failed";

/**
 * Share a generated document. Prefers the native share sheet with the HTML
 * file attached, falls back to sharing text, then copying details to the
 * clipboard, and finally triggers a download.
 */
export async function shareDocumentHtml(
  title: string,
  html: string,
  text: string,
  fileName: string,
): Promise<DocumentShareResult> {
  const file = new File([html], fileName, { type: "text/html;charset=utf-8" });
  try {
    if (typeof navigator !== "undefined" && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return "shared";
    }
    if (typeof navigator !== "undefined" && navigator.share) {
      await navigator.share({ title, text });
      return "shared";
    }
  } catch {
    return "failed";
  }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    downloadDocumentHtml(fileName, html);
    return "downloaded";
  }
}
