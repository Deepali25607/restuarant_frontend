// Draws laid-out receipt lines onto a canvas the exact width of the print head,
// then turns it into a 1-bit bitmap. The Image format sends that bitmap to the
// printer, and the preview, print dialog, PDF and share all show the same one,
// so the paper matches the screen.

const FONT = "'DejaVu Sans Mono', 'Cascadia Mono', Consolas, 'Courier New', monospace"

// Font A on a thermal printer is 12 x 24 dots with about 30 dots per line, so a
// character cell is 1 wide by 2 tall and a line is 2.5 widths.
const CELL_H = 2
// Characters that each fill exactly one grid cell (Latin, Greek, Cyrillic,
// symbols such as ₹ and box rules).
const SAFE = '\\u0020-\\u058f\\u2000-\\u2bff'
// A run of joined-script text, including the spaces between its words.
const COMPLEX_RUN = new RegExp(`([^${SAFE}]+(?: +[^${SAFE}]+)*)`)
const COMPLEX_RUN_TEST = new RegExp(`[^${SAFE}]`)
const LINE_H = 2.5

let fontScale = null
// Font size whose monospace advance is exactly 1 px.
function advanceScale(ctx) {
  if (fontScale) return fontScale
  ctx.font = `100px ${FONT}`
  fontScale = 100 / (ctx.measureText('M'.repeat(10)).width / 10)
  return fontScale
}

// lines: from layout(). opts: { dots, cpl, darkness, styles }
export function renderLines(lines, { dots, cpl, styles = true }) {
  const cw = dots / cpl
  const pad = Math.round(cw) // a little air above and below
  const imgBox = (l) => {
    const w = Math.floor(dots * l.widthRatio)
    return { w, h: Math.round((w * l.image.naturalHeight) / l.image.naturalWidth) + Math.round(cw) }
  }
  const heights = lines.map((l) => (l.image ? imgBox(l).h : cw * LINE_H * (l.size || 1)))
  const height = Math.ceil(pad * 2 + heights.reduce((a, b) => a + b, 0))
  const canvas = document.createElement('canvas')
  canvas.width = dots
  canvas.height = Math.max(1, height)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  ctx.textBaseline = 'middle'
  const k = advanceScale(ctx)
  let y = pad
  lines.forEach((l, i) => {
    const size = l.size || 1
    const h = heights[i]
    if (l.image) {
      const { w } = imgBox(l)
      try {
        ctx.drawImage(l.image, Math.round((dots - w) / 2), y + Math.round(cw / 2), w, h - Math.round(cw))
      } catch {
        /* image unusable: leave the space blank */
      }
    } else if (l.text.trim()) {
      const px = cw * k * size
      // Thermal dots are tiny: regular weight looks faint, so text is drawn
      // semi-bold and bold lines heavier.
      ctx.font = `${styles && l.bold ? 800 : 600} ${px}px ${FONT}`
      // Anti-aliased edges turn white when the image goes black-and-white, so
      // thin strokes (l, i, 1) break up on paper. An outline the same colour
      // thickens every stroke enough to survive.
      ctx.strokeStyle = '#000'
      ctx.lineJoin = 'round'
      ctx.lineWidth = Math.max(0.6, cw * (styles && l.bold ? 0.09 : 0.06) * size)
      const cy = y + (cw * CELL_H * size) / 2 + (h - cw * CELL_H * size) / 2
      // Latin-type text goes one character per grid cell, slightly smaller
      // and centred, so no glyph spills past the paper edge and columns line
      // up exactly. Runs of joined scripts (Hindi, Bengali...) are drawn whole
      // from their first cell, because split letters would not join; they are
      // squeezed only if they would overrun the cells after them.
      const cell = cw * size
      const weight = styles && l.bold ? 800 : 600
      const chars = [...l.text]
      let j = 0
      for (const seg of l.text.split(COMPLEX_RUN)) {
        if (!seg) continue
        const n = [...seg].length
        if (COMPLEX_RUN_TEST.test(seg)) {
          ctx.font = `${weight} ${px}px ${FONT}`
          let room = n
          while (j + room < chars.length && chars[j + room] === ' ') room++
          const x = cell * j
          const max = Math.min(dots - x, cell * room)
          const w = ctx.measureText(seg).width
          ctx.save()
          ctx.translate(x, 0)
          if (w > max) ctx.scale(max / w, 1)
          ctx.fillText(seg, 0, cy)
          ctx.strokeText(seg, 0, cy)
          ctx.restore()
        } else {
          ctx.font = `${weight} ${px * 0.9}px ${FONT}`
          ctx.textAlign = 'center'
          ;[...seg].forEach((ch, k) => {
            if (ch === ' ') return
            const x = cell * (j + k) + cell / 2
            ctx.fillText(ch, x, cy)
            ctx.strokeText(ch, x, cy)
          })
          ctx.textAlign = 'left'
        }
        j += n
      }
    }
    y += h
  })
  return canvas
}

// Darkness 1–5 → luminance threshold: higher prints more dots black.
const THRESHOLDS = [110, 145, 175, 200, 225]

// 1-bit bitmap, rows packed MSB first, 1 = black. Trailing white rows trimmed.
export function toBitmap(canvas, darkness = 3) {
  const { width, height } = canvas
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
  const t = THRESHOLDS[Math.min(5, Math.max(1, darkness)) - 1]
  const bytesPerRow = width / 8
  const bits = new Uint8Array(bytesPerRow * height)
  let lastInk = 0
  for (let y = 0; y < height; y++) {
    let rowInk = false
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      if (lum < t && data[i + 3] > 0) {
        bits[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7)
        rowInk = true
      }
    }
    if (rowInk) lastInk = y
  }
  const rows = Math.min(height, lastInk + 8)
  return { width, height: rows, bytesPerRow, bits: bits.subarray(0, bytesPerRow * rows) }
}

// Back to a canvas, for the preview and for dialog/PDF/share output, so they
// show exactly the dots the printer would burn.
export function bitmapToCanvas(bm) {
  const canvas = document.createElement('canvas')
  canvas.width = bm.width
  canvas.height = Math.max(1, bm.height)
  const ctx = canvas.getContext('2d')
  const img = ctx.createImageData(bm.width, canvas.height)
  for (let y = 0; y < bm.height; y++) {
    for (let x = 0; x < bm.width; x++) {
      const on = bm.bits[y * bm.bytesPerRow + (x >> 3)] & (0x80 >> (x & 7))
      const i = (y * bm.width + x) * 4
      const v = on ? 0 : 255
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}
