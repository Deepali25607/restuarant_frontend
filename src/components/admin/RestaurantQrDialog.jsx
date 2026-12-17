import { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { QRCodeCanvas } from 'qrcode.react'
import { X, Download, QrCode, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { usePlatformStore } from '../../store/usePlatformStore'

// Super-admin only: a shareable QR for a restaurant's customer link, so the
// platform team can hand it to the restaurant owner. Two downloads:
//   - Poster: restaurant name, QR, link and platform branding, print-ready.
//   - QR only: the bare high-resolution code, for owners who lay out their own.
// The QR is drawn at full export resolution off-screen; the dialog shows a
// scaled preview of the same canvas so what you see is what you download.
// We deliberately don't embed the restaurant logo: it is often on another
// origin, which would taint the canvas and break the download.

const QR_PX = 1024
const POSTER_W = 1240
const POSTER_H = 1754 // A-series ratio (≈ A5/A4 portrait) for easy printing

const fileSafe = (s) => String(s || 'restaurant').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

function triggerDownload(canvas, filename) {
  const a = document.createElement('a')
  a.download = filename
  a.href = canvas.toDataURL('image/png')
  document.body.appendChild(a)
  a.click()
  a.remove()
}

// Draws `text` centred at y, shrinking the font until it fits maxWidth, and
// wrapping onto at most `maxLines` lines. Returns the y below the last line.
function drawFitted(ctx, text, { y, maxWidth, size, minSize, weight = '', family, color, maxLines = 2, lineGap = 1.15 }) {
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  let s = size
  let lines = [text]
  for (; s >= minSize; s -= 2) {
    ctx.font = `${weight} ${s}px ${family}`.trim()
    lines = wrap(ctx, text, maxWidth)
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) break
  }
  lines = lines.slice(0, maxLines)
  lines.forEach((l, i) => ctx.fillText(l, POSTER_W / 2, y + i * s * lineGap))
  return y + lines.length * s * lineGap
}

function wrap(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (const w of words) {
    const next = line ? `${line} ${w}` : w
    if (ctx.measureText(next).width <= maxWidth || !line) line = next
    else {
      lines.push(line)
      line = w
    }
  }
  if (line) lines.push(line)
  return lines
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

async function buildPoster({ qrCanvas, org, url, platformName, tagline }) {
  // Make sure web fonts are ready, or the first export falls back to serif.
  try {
    await document.fonts?.ready
  } catch {
    /* fonts API unavailable; system fonts are fine */
  }
  const accent = /^#[0-9a-f]{6}$/i.test(org.themeColor || '') ? org.themeColor : '#ea580c'
  const display = '"Playfair Display", Georgia, serif'
  const sans = '"Plus Jakarta Sans", "Segoe UI", Arial, sans-serif'

  const c = document.createElement('canvas')
  c.width = POSTER_W
  c.height = POSTER_H
  const ctx = c.getContext('2d')

  ctx.fillStyle = '#fff8ee'
  ctx.fillRect(0, 0, POSTER_W, POSTER_H)
  ctx.fillStyle = accent
  ctx.fillRect(0, 0, POSTER_W, 28)

  let y = 120
  ctx.font = `700 30px ${sans}`
  ctx.fillStyle = accent
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  ctx.fillText('SCAN TO ORDER', POSTER_W / 2, y)
  y += 70

  y = drawFitted(ctx, org.name, { y, maxWidth: POSTER_W - 160, size: 96, minSize: 48, family: display, color: '#2a1810' })
  const locality = [org.city, org.state].filter(Boolean).join(', ')
  if (locality) {
    y += 14
    ctx.font = `500 32px ${sans}`
    ctx.fillStyle = '#7c5a48'
    ctx.fillText(locality, POSTER_W / 2, y)
    y += 40
  }

  // QR card
  const qrSize = 820
  const pad = 40
  const cardX = (POSTER_W - qrSize - pad * 2) / 2
  const cardY = Math.max(y + 60, 470)
  ctx.save()
  ctx.shadowColor = 'rgba(154, 52, 18, 0.18)'
  ctx.shadowBlur = 40
  ctx.shadowOffsetY = 12
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, cardX, cardY, qrSize + pad * 2, qrSize + pad * 2, 48)
  ctx.fill()
  ctx.restore()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(qrCanvas, cardX + pad, cardY + pad, qrSize, qrSize)

  y = cardY + qrSize + pad * 2 + 60
  ctx.font = `500 34px ${sans}`
  ctx.fillStyle = '#2a1810'
  ctx.fillText('Point your phone camera at the code', POSTER_W / 2, y)
  y += 64
  drawFitted(ctx, url, { y, maxWidth: POSTER_W - 160, size: 28, minSize: 18, weight: '600', family: 'Consolas, "Courier New", monospace', color: accent, maxLines: 1 })

  ctx.fillStyle = '#f3e3cf'
  ctx.fillRect(120, POSTER_H - 150, POSTER_W - 240, 2)
  ctx.font = `600 30px ${display}`
  ctx.fillStyle = '#2a1810'
  ctx.fillText(platformName, POSTER_W / 2, POSTER_H - 115)
  if (tagline) {
    ctx.font = `600 20px ${sans}`
    ctx.fillStyle = '#9a7a66'
    ctx.fillText(tagline.toUpperCase(), POSTER_W / 2, POSTER_H - 72)
  }
  return c
}

export default function RestaurantQrDialog({ org, url, onClose }) {
  const qrRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const platform = usePlatformStore((s) => s.platform)
  const platformName = platform?.name || 'OrderNow'
  const tagline = platform?.tagline || 'Powered by Nexussoftlab'
  const base = `${fileSafe(org.slug || org.name)}-qr`

  const qrCanvas = () => qrRef.current?.querySelector('canvas')

  const downloadPoster = async () => {
    const qr = qrCanvas()
    if (!qr) return
    setBusy(true)
    try {
      const poster = await buildPoster({ qrCanvas: qr, org, url, platformName, tagline })
      triggerDownload(poster, `${base}-poster.png`)
      toast.success('QR poster downloaded')
    } catch {
      toast.error('Could not create the poster')
    } finally {
      setBusy(false)
    }
  }

  const downloadQrOnly = () => {
    const qr = qrCanvas()
    if (!qr) return
    triggerDownload(qr, `${base}.png`)
    toast.success('QR code downloaded')
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-masala-900/50 backdrop-blur-sm flex items-end md:items-center justify-center p-4"
    >
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label={`QR code for ${org.name}`}
        className="card p-6 w-full max-w-md max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.3em] text-saffron-600">
              <QrCode className="inline h-3 w-3 mr-1" /> Restaurant QR
            </div>
            <h2 className="font-display text-2xl leading-tight truncate" style={{ color: 'var(--text)' }}>
              {org.name}
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Share with the restaurant owner. Diners who scan it land on this restaurant&apos;s menu.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-saffron-100 dark:hover:bg-masala-700"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Full-resolution canvas, shown scaled down. theme-fixed keeps it
            light in dark mode so the preview matches the download. */}
        <div
          ref={qrRef}
          className="theme-fixed mt-5 mx-auto p-4 rounded-3xl bg-white border-2 border-dashed border-saffron-300 w-fit"
        >
          <QRCodeCanvas
            value={url}
            size={QR_PX}
            level="Q"
            marginSize={2}
            fgColor="#2a1810"
            bgColor="#ffffff"
            style={{ width: 220, height: 220, display: 'block' }}
          />
        </div>
        <div className="text-center mt-3 text-xs font-mono break-all" style={{ color: 'var(--text-muted)' }}>
          {url}
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-2 sm:justify-end">
          <button onClick={downloadQrOnly} className="btn-ghost justify-center">
            <Download className="h-4 w-4" /> QR only
          </button>
          <button onClick={downloadPoster} disabled={busy} className="btn-primary justify-center">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download poster
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
