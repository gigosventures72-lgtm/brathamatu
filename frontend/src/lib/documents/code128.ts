/**
 * Code 128-B barcode encoding — shared by the SVG label renderer and the
 * PDF label generator. Pure TypeScript, no dependencies.
 */

// Code 128 symbol patterns: each entry encodes 6 elements (bar/space widths)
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

/**
 * Encode ASCII text as Code 128-B module widths (alternating bar/space,
 * starting with a bar). Returns null when the text contains characters
 * outside printable ASCII (32-126).
 */
export function encodeCode128B(text: string): number[] | null {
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

/** Total module count for a Code 128-B symbol (for sizing calculations). */
export function code128ModuleCount(text: string): number | null {
  const widths = encodeCode128B(text);
  return widths ? widths.reduce((sum, w) => sum + w, 0) : null;
}
