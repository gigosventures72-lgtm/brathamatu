import { jsPDF } from "jspdf";
import type { Product } from "../api/schemas";
import { formatKes } from "../formatting";
import { encodeCode128B } from "./code128";
import type { BarcodeLabelItem } from "./barcodeLabel";

/**
 * Generate a printable PDF of barcode labels using jsPDF.
 * Labels are drawn as vector graphics — product name, variant, scannable
 * Code 128 barcode bars, human-readable code, price and SKU.
 */

const MM_TO_PT = 72 / 25.4;

interface LabelData {
  name: string;
  variant: string | null;
  barcode: string;
  sku: string | null;
  price: number | null;
}

function collectLabelData(items: BarcodeLabelItem[]): LabelData[] {
  const labels: LabelData[] = [];
  for (const item of items) {
    const { product, variantIndex, copies = 1 } = item;
    const variant = product.variants[variantIndex];
    const barcode =
      variant?.barcodes.find((b) => b.is_primary)?.barcode ??
      variant?.barcodes[0]?.barcode ??
      product.barcode ??
      "";
    const data: LabelData = {
      name: product.name,
      variant: variant?.name ?? product.variant_name ?? null,
      barcode,
      sku: variant?.sku ?? product.sku ?? null,
      price: product.selling_price ?? null,
    };
    for (let i = 0; i < copies; i++) labels.push(data);
  }
  return labels;
}

function sanitizePdfText(text: string): string {
  // jsPDF standard fonts use WinAnsi encoding — keep ASCII printable.
  return text.replace(/[^\x20-\x7E]/g, "?");
}

function truncateToWidth(doc: jsPDF, text: string, maxWidth: number, fontSize: number, bold = false): string {
  doc.setFont("helvetica", bold ? "bold" : "normal");
  doc.setFontSize(fontSize);
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let truncated = text;
  while (truncated.length > 1 && doc.getTextWidth(truncated + "…") > maxWidth) {
    truncated = truncated.slice(0, -1);
  }
  return truncated + "…";
}

function drawBarcodeBars(
  doc: jsPDF,
  barcode: string,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const widths = encodeCode128B(barcode);
  if (!widths) return;

  const totalModules = widths.reduce((sum, w) => sum + w, 0);
  const quietModules = 10;
  const moduleWidth = width / (totalModules + quietModules * 2);
  const quietWidth = quietModules * moduleWidth;
  const barX = x + quietWidth;

  doc.setFillColor(0, 0, 0);
  let cx = barX;
  for (let i = 0; i < widths.length; i++) {
    const w = widths[i] * moduleWidth;
    if (i % 2 === 0) {
      // Even indices are bars in Code 128
      doc.rect(cx, y, w, height, "F");
    }
    cx += w;
  }
}

/**
 * Build a PDF Blob containing barcode labels for thermal or office printing.
 * Page width matches the configured paper width (58mm or 80mm); height is A4
 * so it feeds through any printer.
 */
export function buildBarcodeLabelsPdf(
  items: BarcodeLabelItem[],
  options?: { paperWidthMm?: 58 | 80 },
): Blob {
  const paperWidthMm = options?.paperWidthMm ?? 80;
  const pageWidth = paperWidthMm * MM_TO_PT;
  const pageHeight = 297 * MM_TO_PT; // A4 height

  const doc = new jsPDF({
    unit: "pt",
    format: [pageWidth, pageHeight],
    orientation: "portrait",
    compress: true,
  });

  const labels = collectLabelData(items);
  const margin = 6;
  const contentWidth = pageWidth - margin * 2;

  // Label block metrics (in points)
  const labelHeight = 95;
  const labelGap = 6;
  const labelsPerPage = Math.max(1, Math.floor((pageHeight - margin * 2 + labelGap) / (labelHeight + labelGap)));

  let labelIndex = 0;

  while (labelIndex < labels.length) {
    if (labelIndex > 0) doc.addPage();

    const pageLabels = labels.slice(labelIndex, labelIndex + labelsPerPage);

    pageLabels.forEach((label, idx) => {
      // PDF origin is bottom-left; place labels top-down
      const topY = pageHeight - margin - idx * (labelHeight + labelGap);
      const bottomY = topY - labelHeight;

      // Border
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.75);
      doc.rect(margin, bottomY, contentWidth, labelHeight, "S");

      let y = topY - 10;

      // Product name (bold, uppercase, centered, max 2 lines)
      const name = sanitizePdfText(label.name.toUpperCase());
      const nameSize = 9;
      const nameMaxWidth = contentWidth - 12;
      const truncatedName = truncateToWidth(doc, name, nameMaxWidth, nameSize, true);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(nameSize);
      const nameWidth = doc.getTextWidth(truncatedName);
      doc.text(truncatedName, margin + (contentWidth - nameWidth) / 2, y);
      y -= 4;

      // Variant name
      if (label.variant) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(60, 60, 60);
        const variantText = sanitizePdfText(label.variant);
        const variantWidth = doc.getTextWidth(variantText);
        doc.text(variantText, margin + (contentWidth - variantWidth) / 2, y);
        y -= 3;
      }

      // Barcode bars
      const barcodeHeight = 28;
      const barcodeY = y - barcodeHeight;
      if (label.barcode) {
        drawBarcodeBars(doc, label.barcode, margin + 6, barcodeY, contentWidth - 12, barcodeHeight);
      }
      y = barcodeY - 4;

      // Barcode number + price row
      doc.setFont("courier", "bold");
      doc.setFontSize(7);
      doc.setTextColor(0, 0, 0);
      if (label.barcode) {
        const codeText = sanitizePdfText(label.barcode);
        const codeWidth = doc.getTextWidth(codeText);
        doc.text(codeText, margin + (contentWidth - codeWidth) / 2, y);
      }

      if (label.price != null) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        const priceText = formatKes(label.price);
        doc.text(priceText, margin + contentWidth - 4, y, { align: "right" });
      }
      y -= 4;

      // SKU
      if (label.sku) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(80, 80, 80);
        doc.text(`SKU: ${sanitizePdfText(label.sku)}`, margin + 4, y);
      }
    });

    labelIndex += pageLabels.length;
  }

  return doc.output("blob");
}

/** Download the generated PDF with a sensible filename. */
export function downloadBarcodeLabelsPdf(
  items: BarcodeLabelItem[],
  options?: { paperWidthMm?: 58 | 80; filename?: string },
): void {
  const blob = buildBarcodeLabelsPdf(items, { paperWidthMm: options?.paperWidthMm });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = options?.filename ?? "barcode-labels.pdf";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
