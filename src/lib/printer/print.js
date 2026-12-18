// One entry point for every print: picks the device's method (Bluetooth,
// print dialog, share, PDF) and, when printing fails, offers the same receipt
// as a PDF instead.

import * as bt from './bluetooth'
import { buildJob } from './escpos'
import { layout } from './receipt'
import { renderLines, toBitmap, bitmapToCanvas } from './render'
import { dotsOf, paperMmOf, printableMm, loadDevice, saveDevice } from './settings'

export class PrintError extends Error {
  constructor(message, { cause, canPdf = true } = {}) {
    super(message)
    this.cause = cause
    this.canPdf = canPdf
  }
}

// The exact dots the printer would burn, as a canvas. Text formats print in
// the printer's own font, but line breaks and columns are identical.
export function previewCanvas(blocks, settings) {
  const dots = dotsOf(settings)
  const styles = settings.format !== 'old' || settings.printerType === 'escpos-raster'
  const lines = layout(blocks, settings.charsPerLine, {
    rupee: settings.format === 'image' || settings.printerType === 'escpos-raster' ? '₹' : 'Rs.',
    styles,
  })
  const bm = toBitmap(renderLines(lines, { dots, cpl: settings.charsPerLine, styles }), settings.darkness)
  return { canvas: bitmapToCanvas(bm), bitmap: bm, dots, paperMm: paperMmOf(settings), printMm: printableMm(paperMmOf(settings)) }
}

// ── Print dialog ──────────────────────────────────────────────────────────
// The page is exactly the roll width and exactly as tall as the receipt, so
// the driver neither shrinks it nor feeds a blank A4-length tail.
function printDialog(blocks, settings, title) {
  const { canvas, bitmap, paperMm, printMm } = previewCanvas(blocks, settings)
  const heightMm = Math.ceil(bitmap.height / 8) + 6
  const side = ((paperMm - printMm) / 2).toFixed(1)
  const w = window.open('', '_blank', 'width=480,height=720')
  if (!w) throw new PrintError('The print window was blocked. Allow pop-ups for this site, or use the PDF.')
  w.document.write(`<!doctype html><html><head><title>${escapeHtml(title)}</title><style>
    @page { size: ${paperMm}mm ${heightMm}mm; margin: 0 }
    html, body { margin: 0; padding: 0; background: #fff }
    body { width: ${paperMm}mm; padding: 3mm ${side}mm 0; box-sizing: border-box }
    img { display: block; width: ${printMm}mm; height: auto; image-rendering: pixelated }
    @media screen { body { margin: 12px auto; box-shadow: 0 2px 12px rgba(0,0,0,.2) } }
  </style></head><body><img alt="Receipt" src="${canvas.toDataURL('image/png')}"/>
  <script>
    var img = document.images[0];
    function go(){ setTimeout(function(){ window.focus(); window.print(); }, 50) }
    window.onafterprint = function(){ window.close() };
    if (img.complete) go(); else img.onload = go;
  </script></body></html>`)
  w.document.close()
}

// ── Share (iPhone / iPad printer apps) ─────────────────────────────────────
// Rendering and dataURL → Blob are synchronous on purpose: Safari only allows
// share() shortly after the tap, so nothing slow may run before it.
async function share(blocks, settings, title) {
  const { canvas } = previewCanvas(blocks, settings)
  const file = new File([dataUrlToBlob(canvas.toDataURL('image/png'))], `${slug(title)}.png`, { type: 'image/png' })
  if (!navigator.canShare?.({ files: [file] })) {
    throw new PrintError('This browser cannot share files to other apps. Use the PDF instead.')
  }
  try {
    await navigator.share({ files: [file], title })
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled'
    throw new PrintError('Sharing failed.', { cause: e })
  }
}

// ── PDF ──────────────────────────────────────────────────────────────────
export async function downloadPdf(blocks, settings, title = 'Receipt') {
  const { canvas, bitmap, paperMm, printMm } = previewCanvas(blocks, settings)
  const { jsPDF } = await import('jspdf')
  const imgH = bitmap.height / 8
  const doc = new jsPDF({ unit: 'mm', format: [paperMm, Math.max(imgH + 8, 30)], orientation: 'portrait', compress: true })
  doc.addImage(canvas.toDataURL('image/png'), 'PNG', (paperMm - printMm) / 2, 4, printMm, imgH, undefined, 'FAST')
  doc.save(`${slug(title)}.pdf`)
}

// ── Bluetooth ────────────────────────────────────────────────────────────
// Call straight from the click. If no printer is connected and none can be
// reconnected silently, the pairing chooser opens, which only works while the
// click is still "fresh", so that decision is made before any awaiting.
async function bluetooth(blocks, settings, device) {
  const canReconnect = device.printer && device.autoConnect && typeof navigator.bluetooth?.getDevices === 'function'
  let pairing = null
  if (!bt.status().connected && !canReconnect) pairing = bt.connectNew(device.printer)
  try {
    if (pairing) {
      const printer = await pairing
      saveDevice({ ...device, printer })
    } else if (!bt.status().connected) {
      const ok = await bt.reconnect(device.printer)
      if (!ok) throw new PrintError('Could not reach the printer. Turn it on, then press Connect in Printer settings.')
    }
    const job = buildJob(blocks, settings, { dots: dotsOf(settings) })
    await bt.send(job.parts)
    return job
  } catch (e) {
    if (e instanceof PrintError) throw e
    if (e?.name === 'NotFoundError') throw new PrintError('No printer was chosen.', { cause: e })
    throw new PrintError(`Bluetooth printing failed: ${e?.message || e}`, { cause: e })
  }
}

// blocks: from buildBill / buildKot / buildTestLine. profile: { settings }.
// Resolves to { method, job? } or throws PrintError (check .canPdf).
export async function printBlocks(blocks, profile, { title = 'Receipt', method, device = loadDevice() } = {}) {
  const settings = profile.settings
  const how = method || device.method
  if (how === 'bluetooth') return { method: how, job: await bluetooth(blocks, settings, device) }
  if (how === 'share') return { method: how, result: await share(blocks, settings, title) }
  if (how === 'pdf') {
    await downloadPdf(blocks, settings, title)
    return { method: how }
  }
  printDialog(blocks, settings, title)
  return { method: 'dialog' }
}

function dataUrlToBlob(url) {
  const [head, data] = url.split(',')
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new Blob([bytes], { type: head.match(/:(.*?);/)[1] })
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'receipt'
const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
