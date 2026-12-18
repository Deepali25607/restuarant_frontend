// Receipt layout.
//
// A receipt is first described as blocks (header, item, total...), then laid
// out onto a fixed grid of `charsPerLine` columns. Every output (Bluetooth
// text, Bluetooth image, print dialog, PDF, share and the on-screen preview)
// draws the same grid, so what the preview shows is what the paper gets.
//
// Layout rules (see docs/PRINTING.md):
//  1. Header, centred: restaurant name (bold, double size), address, phone, GSTIN.
//  2. "=" rule, then bill details: bill number + date, where (table, room,
//     takeaway), customer phone.
//  3. "-" rule, then items: name on the left, line amount on the right. Long
//     names wrap inside the name column; the amount stays on the first line.
//     Under each item: "  2 x 160", then any cooking note as "  * note".
//  4. "-" rule, then totals right-aligned: subtotal, discount, tax, tip.
//  5. "=" rule, TOTAL in bold double size, "=" rule.
//  6. Payment: method, cash received and change.
//  7. Footer, centred: thank-you line and "Powered by OrderNow".
//  Money is whole rupees with the ₹ sign (Image) or "Rs." (text formats,
//  because no printer code page has ₹). Words are never split unless a single
//  word is wider than the line. Double-size text uses two columns per letter.

import { orderNo } from '../location'

const RUPEE = '₹'

// ── Building blocks ─────────────────────────────────────────────────────────
const text = (t, o = {}) => ({ type: 'text', text: String(t ?? ''), align: o.align || 'left', bold: !!o.bold, size: o.size || 1 })
const pair = (left, right, o = {}) => ({ type: 'pair', left: String(left), right: String(right), bold: !!o.bold, size: o.size || 1 })
const rule = (char = '-') => ({ type: 'rule', char })
const blank = () => ({ type: 'text', text: '', align: 'left', bold: false, size: 1 })

const money = (n) => `${RUPEE}${Math.round(Number(n) || 0).toLocaleString('en-IN')}`

const METHOD_LABEL = { counter: 'Cash', qr: 'QR / UPI', upi: 'UPI', card: 'Card', razorpay: 'Online', '': '' }

function whereLabel(order) {
  if (order.serviceType === 'takeaway') return 'Takeaway'
  if (order.serviceType === 'room') return `Room ${order.tableNo}`
  return `Table ${order.tableNo}`
}

const orderNumber = (order) => orderNo(order)

// org: { name, address, city, state, pincode, contactPhone, gstNumber, taxLabel }
// order: API order. extra: { tip, cash: { received, change } }
export function buildBill(order, org = {}, extra = {}) {
  const tip = extra.tip ?? order.amounts?.tip ?? 0
  const a = order.amounts || {}
  const addr = [org.address, [org.city, org.state].filter(Boolean).join(', '), org.pincode].filter(Boolean)
  const blocks = [
    text(org.name || 'Receipt', { align: 'center', bold: true, size: 2 }),
    ...addr.map((l) => text(l, { align: 'center' })),
    org.contactPhone ? text(`Ph: ${org.contactPhone}`, { align: 'center' }) : null,
    org.gstNumber ? text(`GSTIN: ${org.gstNumber}`, { align: 'center' }) : null,
    rule('='),
    pair(`Bill #${orderNumber(order)}`, fmtDate(order.paidAt || order.payment?.paidAt || order.createdAt)),
    pair(whereLabel(order), fmtTime(order.payment?.paidAt || order.createdAt)),
    order.contact?.phone ? text(`Customer: ${order.contact.phone}`) : null,
    rule('-'),
  ]
  for (const it of order.items || []) {
    blocks.push({ type: 'item', name: it.name, amount: money(it.qty * it.price), detail: `${it.qty} x ${money(it.price)}`, note: it.instructions || '' })
  }
  blocks.push(rule('-'))
  blocks.push(pair('Subtotal', money(a.subtotal)))
  if (a.discount) blocks.push(pair('Discount', `-${money(a.discount)}`))
  // A bill the cashier made GST-free shows no tax line at all.
  if (!a.taxWaived) blocks.push(pair(org.taxLabel || 'GST', money(a.tax)))
  if (tip) blocks.push(pair('Tip', money(tip)))
  const total = extra.total ?? (a.total ?? 0) + (extra.tip && !a.tip ? extra.tip : 0)
  blocks.push(rule('='))
  blocks.push(pair('TOTAL', money(total), { bold: true, size: 2 }))
  blocks.push(rule('='))
  const paid = order.payment?.status === 'paid'
  if (paid && METHOD_LABEL[order.payment?.method]) blocks.push(pair('Paid by', METHOD_LABEL[order.payment.method]))
  const received = extra.cash?.received ?? (paid ? order.payment?.amountPaid : undefined)
  if (received != null) {
    blocks.push(pair('Cash received', money(received)))
    const change = extra.cash?.change ?? order.payment?.change ?? 0
    if (change > 0) blocks.push(pair('Change', money(change), { bold: true }))
  }
  if (!paid && received == null) {
    blocks.push(text('Payment pending', { align: 'center', bold: true }))
    // The restaurant's UPI QR, preloaded by the caller (an <img> that has loaded).
    if (extra.payQr) {
      blocks.push(blank())
      blocks.push(text(`SCAN TO PAY ${money(total)}`, { align: 'center', bold: true }))
      blocks.push({ type: 'image', img: extra.payQr, widthRatio: 0.6 })
      blocks.push(text('UPI · show the cashier once paid', { align: 'center' }))
    }
  }
  blocks.push(blank())
  blocks.push(text('Thank you! Visit again.', { align: 'center' }))
  blocks.push(text('Powered by OrderNow', { align: 'center' }))
  return blocks.filter(Boolean)
}

// Kitchen ticket: no prices, big quantities.
export function buildKot(order) {
  const blocks = [
    text('KITCHEN ORDER', { align: 'center', bold: true, size: 2 }),
    rule('='),
    pair(`#${orderNumber(order)}`, fmtTime(order.createdAt), { bold: true }),
    text(whereLabel(order), { bold: true, size: 2 }),
    rule('-'),
  ]
  for (const it of order.items || []) {
    blocks.push(text(`${it.qty} x ${it.name}`, { bold: true, size: 2 }))
    if (it.instructions) blocks.push(text(`  * ${it.instructions}`))
  }
  blocks.push(rule('-'))
  blocks.push(text(`${(order.items || []).reduce((n, it) => n + it.qty, 0)} item(s)`, { align: 'center' }))
  return blocks
}

// A short test print.
export function buildTestLine(profileName, settings) {
  return [
    text('Printer test', { align: 'center', bold: true, size: 2 }),
    text(`${profileName || 'Profile'} · ${settings.format} · ${settings.charsPerLine} chars`, { align: 'center' }),
    rule('-'),
    text('1234567890'.repeat(Math.ceil(settings.charsPerLine / 10)).slice(0, settings.charsPerLine)),
    text(`If this line fits on one row, characters per line is right. ${money(123)}`),
    rule('-'),
  ]
}

export const SAMPLE_ORDER = {
  id: 'sample-1042',
  orderNumber: 1042,
  serviceType: 'table',
  tableNo: 7,
  createdAt: new Date().toISOString(),
  items: [
    { name: 'Paneer Butter Masala', qty: 1, price: 280 },
    { name: 'Garlic Naan', qty: 4, price: 60 },
    { name: 'Hyderabadi Chicken Dum Biryani (Family Pack)', qty: 1, price: 520, instructions: 'Less spicy' },
    { name: 'Masala Chaas', qty: 2, price: 70 },
  ],
  amounts: { subtotal: 1180, tax: 59, discount: 0, tip: 0, total: 1239 },
  payment: { status: 'paid', method: 'counter', amountPaid: 1300, change: 61, paidAt: new Date().toISOString() },
  contact: { phone: '98765 43210' },
}

function fmtDate(iso) {
  const d = iso ? new Date(iso) : new Date()
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
function fmtTime(iso) {
  const d = iso ? new Date(iso) : new Date()
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
}

// ── Layout onto the character grid ─────────────────────────────────────────
// Returns lines: { text, bold, size } where `text` is exactly the characters
// to print. A size-2 line holds charsPerLine/2 characters.

// Word wrap: never split a word unless it alone is wider than the line.
export function wrap(str, width) {
  const out = []
  for (const para of String(str).split('\n')) {
    let line = ''
    for (let word of para.split(/\s+/).filter(Boolean)) {
      while ([...word].length > width) {
        if (line) {
          out.push(line)
          line = ''
        }
        out.push([...word].slice(0, width).join(''))
        word = [...word].slice(width).join('')
      }
      if (!line) line = word
      else if ([...line].length + 1 + [...word].length <= width) line += ' ' + word
      else {
        out.push(line)
        line = word
      }
    }
    out.push(line)
  }
  return out
}

const len = (s) => [...s].length
const padEnd = (s, n) => s + ' '.repeat(Math.max(0, n - len(s)))
const padStart = (s, n) => ' '.repeat(Math.max(0, n - len(s))) + s
const center = (s, n) => {
  const gap = Math.max(0, n - len(s))
  return ' '.repeat(Math.floor(gap / 2)) + s
}

export function layout(blocks, cpl, { rupee = RUPEE, styles = true } = {}) {
  const lines = []
  const cur = (s) => (rupee === RUPEE ? s : s.split(RUPEE).join(rupee))
  for (const b of blocks) {
    const size = styles ? b.size || 1 : 1
    const bold = styles ? !!b.bold : false
    const width = Math.max(4, Math.floor(cpl / size))
    if (b.type === 'rule') {
      lines.push({ text: b.char.repeat(cpl), bold: false, size: 1 })
    } else if (b.type === 'text') {
      for (const l of wrap(cur(b.text), width)) {
        const t = b.align === 'center' ? center(l, width) : b.align === 'right' ? padStart(l, width) : l
        lines.push({ text: t, bold, size })
      }
    } else if (b.type === 'pair') {
      const left = cur(b.left)
      const right = cur(b.right)
      if (len(left) + 1 + len(right) <= width) {
        lines.push({ text: padEnd(left, width - len(right)) + right, bold, size })
      } else {
        for (const l of wrap(left, width)) lines.push({ text: l, bold, size })
        lines.push({ text: padStart(right, width), bold, size })
      }
    } else if (b.type === 'image') {
      lines.push({ image: b.img, widthRatio: b.widthRatio || 0.6, text: '', bold: false, size: 1 })
    } else if (b.type === 'item') {
      const amount = cur(b.amount)
      const nameW = Math.max(6, cpl - len(amount) - 1)
      const names = wrap(b.name, nameW)
      names.forEach((n, i) => {
        lines.push({ text: i === 0 ? padEnd(n, cpl - len(amount)) + amount : n, bold: false, size: 1 })
      })
      lines.push({ text: '  ' + cur(b.detail), bold: false, size: 1 })
      if (b.note) for (const l of wrap(`* ${b.note}`, cpl - 2)) lines.push({ text: '  ' + l, bold: false, size: 1 })
    }
  }
  return lines
}

// Loads an image (e.g. the payment QR) so it can go on a receipt. Resolves to
// null if it can't be loaded.
export function loadPrintImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null)
    const img = new Image()
    img.crossOrigin = 'anonymous' // otherwise the canvas is "tainted" and can't be read
    img.onload = () => resolve(img.naturalWidth ? img : null)
    img.onerror = () => resolve(null)
    img.src = url
  })
}
