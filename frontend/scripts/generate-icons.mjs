// Generates BrathaMatu PNG icons + favicon.ico matching the BrandMark motif:
// night-green field with three signal bars. Run: node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')

const NIGHT = [15, 31, 26]      // #0f1f1a
const SIGNAL = [79, 209, 154]   // #4fd19a

const SS = 4 // supersample factor

function blend(dst, src, a) {
  dst[0] = Math.round(src[0] * a + dst[0] * (1 - a))
  dst[1] = Math.round(src[1] * a + dst[1] * (1 - a))
  dst[2] = Math.round(src[2] * a + dst[2] * (1 - a))
  dst[3] = 255
}

// Draw into an SS-scaled buffer, then box-downsample to size.
function render(size, { rounded = false } = {}) {
  const S = size * SS
  const buf = new Uint8Array(S * S * 4)

  const radius = rounded ? S * 0.22 : 0
  // Bar geometry in normalized coords (matching BrandMark proportions)
  const bars = [
    { y: 0.27, h: 0.09, w: 0.56, x: 0.22, color: SIGNAL, alpha: 1 },
    { y: 0.45, h: 0.09, w: 0.56, x: 0.22, color: SIGNAL, alpha: 0.7 },
    { y: 0.63, h: 0.09, w: 0.31, x: 0.22, color: SIGNAL, alpha: 0.45 },
  ]

  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4
      let inside = true
      if (radius > 0) {
        const cx = Math.min(Math.max(x + 0.5, radius), S - radius)
        const cy = Math.min(Math.max(y + 0.5, radius), S - radius)
        const dx = x + 0.5 - cx
        const dy = y + 0.5 - cy
        inside = dx * dx + dy * dy <= radius * radius
      }
      if (!inside) continue
      blend(buf.subarray(i, i + 4), NIGHT, 1)

      const nx = x / S
      const ny = y / S
      for (const b of bars) {
        if (nx >= b.x && nx < b.x + b.w && ny >= b.y && ny < b.y + b.h) {
          blend(buf.subarray(i, i + 4), b.color, b.alpha)
        }
      }
    }
  }

  // Downsample
  const out = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, bl = 0, a = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const si = (((y * SS + sy) * S + (x * SS + sx)) * 4)
          r += buf[si]; g += buf[si + 1]; bl += buf[si + 2]; a += buf[si + 3]
        }
      }
      const n = SS * SS
      const di = (y * size + x) * 4
      out[di] = Math.round(r / n)
      out[di + 1] = Math.round(g / n)
      out[di + 2] = Math.round(bl / n)
      out[di + 3] = Math.round(a / n)
    }
  }
  return out
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6 // 8-bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0 // filter: none
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1)
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const sizes = [16, 32, 48, 180, 192, 512]
const pngs = {}
for (const s of sizes) {
  pngs[s] = png(s, render(s))
  if (s >= 180) writeFileSync(join(root, `icons/icon-${s}.png`), pngs[s])
}
// apple-touch-icon at 180
writeFileSync(join(root, 'icons/icon-180.png'), pngs[180])

// favicon.ico: ICO container with PNG-compressed images (16, 32, 48)
const icoSizes = [16, 32, 48]
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(icoSizes.length, 4)
let offset = 6 + 16 * icoSizes.length
const entries = []
const bodies = []
for (const s of icoSizes) {
  const e = Buffer.alloc(16)
  e[0] = s === 256 ? 0 : s; e[1] = s === 256 ? 0 : s
  e[2] = 0; e[3] = 0
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6)
  e.writeUInt32LE(pngs[s].length, 8)
  e.writeUInt32LE(offset, 12)
  entries.push(e)
  bodies.push(pngs[s])
  offset += pngs[s].length
}
writeFileSync(join(root, 'favicon.ico'), Buffer.concat([header, ...entries, ...bodies]))

console.log('icons written:', [...sizes.filter(s => s >= 180).map(s => `icons/icon-${s}.png`), 'favicon.ico', 'favicon.svg'].join(', '))
