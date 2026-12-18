// ESC/POS byte builder for receipt printers.
//
// The output is a list of parts: { bytes, pauseMs }. The transport sends them
// in order and waits `pauseMs` after each, which gives slow printers time to
// burn an image band before the next one arrives (see docs/PRINTING.md).

import { layout } from './receipt'
import { renderLines, toBitmap } from './render'

const ESC = 0x1b
const GS = 0x1d
const LF = 0x0a

// Upper halves (0x80–0xFF) of the supported code pages.
const BOX = '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀'
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' + BOX + 'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ '
const CP850 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ '
const CP858 = CP850.slice(0, 0x55) + '€' + CP850.slice(0x56)
const CP866 =
  'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмноп' + BOX + 'рстуфхцчшщъыьэюяЁёЄєЇїЎў°∙·√№¤■ '
const CP1252 =
  '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ' +
  Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xa0 + i)).join('')

export const CODEPAGES = {
  cp437: { table: CP437, escT: 0 },
  cp850: { table: CP850, escT: 2 },
  cp858: { table: CP858, escT: 19 },
  cp1252: { table: CP1252, escT: 16 },
  cp866: { table: CP866, escT: 17 },
  ascii: { table: '', escT: 0 },
}

const maps = {}
function charMap(enc) {
  if (!maps[enc]) {
    const m = new Map()
    ;[...(CODEPAGES[enc]?.table || '')].forEach((ch, i) => m.set(ch, 0x80 + i))
    maps[enc] = m
  }
  return maps[enc]
}

// Typographic characters no code page has: swap for plain ones first.
const PLAIN = { '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '*', '·': '.', '×': 'x', '₹': 'Rs.', ' ': ' ' }

// Encodes text for the code page. Returns { bytes, lossy } where lossy means
// some characters could not be printed and became "?".
export function encodeText(str, enc = 'cp437') {
  const m = charMap(enc)
  const out = []
  let lossy = false
  for (const ch of String(str)) {
    const code = ch.codePointAt(0)
    if (code < 0x80) {
      out.push(code)
      continue
    }
    if (m.has(ch)) {
      out.push(m.get(ch))
      continue
    }
    const plain = PLAIN[ch]
    if (plain && [...plain].every((c) => c.codePointAt(0) < 0x80 || m.has(c))) {
      for (const c of plain) out.push(c.codePointAt(0) < 0x80 ? c.codePointAt(0) : m.get(c))
      continue
    }
    // é → e when the code page lacks it.
    const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '')
    if (base && base !== ch && [...base].every((c) => c.codePointAt(0) < 0x80)) {
      for (const c of base) out.push(c.codePointAt(0))
      continue
    }
    out.push(0x3f)
    lossy = true
  }
  return { bytes: out, lossy }
}

// True when every character of the receipt can be printed as text.
export function canPrintAsText(lines, enc) {
  return lines.every((l) => !l.image && !encodeText(l.text, enc).lossy)
}

// Darkness 1–5 as printer commands.
function darknessCommand(printerType, darkness) {
  const d = Math.min(5, Math.max(1, darkness || 3))
  if (printerType === 'epson') {
    // GS ( K pL pH fn=49 m: print density, m = -3..+4 as a signed byte.
    const m = [253, 255, 0, 2, 4][d - 1]
    return [GS, 0x28, 0x4b, 0x02, 0x00, 0x31, m]
  }
  // ESC 7 n1 n2 n3: heating dots, heating time, interval. The setting cheap
  // Bluetooth printers use; longer heat = darker. Epson ignores it.
  const heat = [60, 80, 100, 130, 160][d - 1]
  return [ESC, 0x37, 7, heat, 2]
}

// Raster image as GS v 0 commands, cut into bands. One huge GS v 0 overflows
// the small buffer of cheap printers and they print nothing, or garbage.
function rasterParts(bm) {
  const parts = []
  const rowsPerBand = Math.max(8, Math.min(255, Math.floor(1536 / bm.bytesPerRow)))
  for (let y = 0; y < bm.height; y += rowsPerBand) {
    const rows = Math.min(rowsPerBand, bm.height - y)
    const head = [GS, 0x76, 0x30, 0x00, bm.bytesPerRow & 0xff, bm.bytesPerRow >> 8, rows & 0xff, rows >> 8]
    const body = bm.bits.subarray(y * bm.bytesPerRow, (y + rows) * bm.bytesPerRow)
    const bytes = new Uint8Array(head.length + body.length)
    bytes.set(head, 0)
    bytes.set(body, head.length)
    // ~2 ms per dot row lets a 50–80 mm/s head keep up.
    parts.push({ bytes, pauseMs: rows * 2 })
  }
  return parts
}

// blocks: from buildBill/buildKot/buildTestLine. settings: profile settings.
// Returns { parts, lines, bitmap?, usedFormat }.
export function buildJob(blocks, settings, { dots }) {
  const enc = settings.encoding || 'cp437'
  let format = settings.printerType === 'escpos-raster' ? 'image' : settings.format
  const styles = format !== 'old'
  const textLines = layout(blocks, settings.charsPerLine, { rupee: format === 'image' ? '₹' : 'Rs.', styles })
  // Hindi, Bengali or other text the code page can't hold prints as "?" in
  // text mode, and printer fonts can't draw pictures (the pay QR), so such a
  // receipt goes out as an image instead.
  if (format !== 'image' && !canPrintAsText(textLines, enc)) format = 'image'

  const start = [ESC, 0x40, ESC, 0x32, ...darknessCommand(settings.printerType, settings.darkness)]
  const parts = [{ bytes: Uint8Array.from(start), pauseMs: 30 }]
  let bitmap = null
  let lines = textLines

  if (format === 'image') {
    lines = layout(blocks, settings.charsPerLine, { rupee: '₹', styles: true })
    bitmap = toBitmap(renderLines(lines, { dots, cpl: settings.charsPerLine }), settings.darkness)
    parts.push(...rasterParts(bitmap))
  } else {
    const cp = CODEPAGES[enc] || CODEPAGES.cp437
    const out = [ESC, 0x74, cp.escT]
    for (const l of lines) {
      if (styles) {
        // ESC ! n: bit 3 bold, bit 4 double height, bit 5 double width.
        const mode = (l.bold ? 0x08 : 0) | (l.size === 2 ? 0x30 : 0)
        out.push(ESC, 0x21, mode)
      }
      out.push(...encodeText(l.text.replace(/\s+$/, ''), enc).bytes, LF)
    }
    if (styles) out.push(ESC, 0x21, 0x00)
    parts.push({ bytes: Uint8Array.from(out), pauseMs: lines.length * 8 })
  }

  const tail = []
  const feed = Math.max(0, Math.min(10, settings.feedLines ?? 3))
  if (feed) tail.push(ESC, 0x64, feed)
  // GS V 66 n: feed to the cutter and cut. Printers without a cutter ignore it.
  if (settings.autoCut) tail.push(GS, 0x56, 0x42, 0x00)
  if (tail.length) parts.push({ bytes: Uint8Array.from(tail), pauseMs: 300 })
  return { parts, lines, bitmap, usedFormat: format }
}
