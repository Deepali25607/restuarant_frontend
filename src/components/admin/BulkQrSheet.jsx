import { useState } from 'react'
import { QRCodeCanvas } from 'qrcode.react'
import { Printer, X, Palette, Check } from 'lucide-react'
import clsx from 'clsx'
import {
  QR_PRESETS,
  QR_FILLS,
  isHex,
  loadQrStyle,
  saveQrStyle,
  resolveQrColors,
  baseColor,
} from '../../lib/qrStyle'

// Full-screen printable grid of QR codes for every table. Renders inside the
// app (no popup) and relies on the `.print-sheet` CSS rules in index.css to
// hide everything else when the user prints. The colour bar at the top lets
// the restaurant match its theme or pick colours; the choice is remembered
// per restaurant in this browser.
export default function BulkQrSheet({ tables, orgSlug, orgName, themeColor, customerOrigin, onClose, serviceType = 'table' }) {
  const isRoom = serviceType === 'room'
  const noun = isRoom ? 'room' : 'table'
  const Noun = isRoom ? 'Room' : 'Table'
  const [style, setStyleState] = useState(() => loadQrStyle(orgSlug))
  const setStyle = (patch) =>
    setStyleState((s) => {
      const next = { ...s, ...patch }
      saveQrStyle(orgSlug, next)
      return next
    })
  const colors = resolveQrColors(style, themeColor)
  const classic = style.scheme === 'classic'

  const urlFor = (number) =>
    isRoom
      ? `${customerOrigin}/order/${orgSlug}/room/${number}`
      : `${customerOrigin}/order/${orgSlug}/${number}`
  return (
    <div className="print-sheet fixed inset-0 z-[60] overflow-y-auto">
      <div data-print-hide className="sticky top-0 z-10 bg-white border-b border-saffron-200">
        <div className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.3em] text-saffron-700 truncate">
              {orgName || 'Restaurant'}
            </div>
            <div className="font-display text-lg">QR sheet · {tables.length} {tables.length === 1 ? noun : `${noun}s`}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-full bg-curry-gradient text-white px-4 py-2 text-sm font-semibold shadow-warm"
            >
              <Printer className="h-4 w-4" /> Print sheet
            </button>
            <button
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-full border border-saffron-300 text-saffron-700 px-3 py-2 text-sm font-semibold hover:bg-saffron-50"
            >
              <X className="h-4 w-4" /> Close
            </button>
          </div>
        </div>

        <div className="px-4 sm:px-6 pb-3 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-masala-800">
          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="QR colour">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-masala-600">
              <Palette className="h-3.5 w-3.5" /> Colour
            </span>
            <ChoiceChip
              selected={style.scheme === 'theme'}
              onClick={() => setStyle({ scheme: 'theme' })}
              swatch={isHex(themeColor) ? themeColor : '#ea580c'}
              label="Restaurant theme"
            />
            <ChoiceChip selected={classic} onClick={() => setStyle({ scheme: 'classic' })} swatch="#111111" label="Classic" />
            {QR_PRESETS.map((p) => (
              <Swatch key={p.key} color={p.color} label={p.label} selected={style.scheme === p.key} onClick={() => setStyle({ scheme: p.key })} />
            ))}
            <label
              className={clsx(
                'relative inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 cursor-pointer text-xs font-semibold',
                style.scheme === 'custom' ? 'border-masala-900 ring-1 ring-masala-900' : 'border-saffron-200 hover:border-saffron-400',
              )}
              title="Pick any colour"
            >
              <span className="h-4 w-4 rounded-full border border-black/10" style={{ background: style.custom }} />
              Custom
              <input
                type="color"
                value={isHex(style.custom) && style.custom.length === 7 ? style.custom : '#ea580c'}
                onChange={(e) => setStyle({ scheme: 'custom', custom: e.target.value })}
                onClick={() => style.scheme !== 'custom' && setStyle({ scheme: 'custom' })}
                className="absolute inset-0 opacity-0 cursor-pointer"
                aria-label="Custom QR colour"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Background fill">
            <span className="text-xs font-semibold uppercase tracking-wider text-masala-600">Background</span>
            {QR_FILLS.map((f) => {
              const disabled = classic && f.key !== 'white'
              return (
                <ChoiceChip
                  key={f.key}
                  selected={(classic ? 'white' : style.fill) === f.key}
                  disabled={disabled}
                  onClick={() => setStyle({ fill: f.key })}
                  label={f.label}
                  swatch={f.key === 'white' ? '#ffffff' : f.key === 'tint' ? resolveQrColors({ ...style, fill: 'tint' }, themeColor).cardBg : baseColor(style, themeColor)}
                  title={disabled ? 'Classic is always black on white' : undefined}
                />
              )
            })}
          </div>
        </div>
        <p className="px-4 sm:px-6 pb-2 -mt-1 text-[11px] text-masala-500">
          QR colours are darkened automatically where needed so every code stays easy to scan.
        </p>
      </div>

      <div className="px-4 sm:px-8 py-8 max-w-5xl mx-auto">
        <div className="text-center mb-6">
          <h1 className="font-display text-3xl" style={{ color: classic ? undefined : colors.title === '#ffffff' ? colors.qrFg : colors.title }}>
            {orgName || 'Scan to order'}
          </h1>
          <p className="text-sm mt-1 opacity-70">
            Scan the QR at your {noun} to view the menu and place your order.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-6">
          {tables.map((t) => {
            const url = urlFor(t.number)
            return (
              <div
                key={t.number}
                className="qr-card rounded-2xl p-4 flex flex-col items-center text-center break-inside-avoid"
                style={{ pageBreakInside: 'avoid', background: colors.cardBg, border: `1.5px solid ${colors.cardBorder}`, color: colors.text }}
              >
                <div className="text-[10px] uppercase tracking-[0.3em]" style={{ color: colors.muted }}>{Noun}</div>
                <div className="font-display text-4xl leading-none mt-0.5" style={{ color: colors.title }}>{t.number}</div>
                <div className="mt-3 rounded-xl p-2" style={{ background: colors.panelBg }}>
                  <QRCodeCanvas value={url} size={170} level="M" marginSize={2} fgColor={colors.qrFg} bgColor={colors.qrBg} />
                </div>
                <div className="text-[10px] mt-2 break-all font-mono" style={{ color: colors.muted }}>
                  {url}
                </div>
                {!isRoom && (
                  <div className="text-[10px] mt-1" style={{ color: colors.muted }}>
                    Seats: {t.seats}
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {tables.length === 0 && (
          <div className="text-center text-sm opacity-70 py-12">
            No {noun}s to print yet. Add at least one {noun} first.
          </div>
        )}
      </div>
    </div>
  )
}

function ChoiceChip({ selected, onClick, swatch, label, disabled, title }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      title={title}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed',
        selected ? 'border-masala-900 ring-1 ring-masala-900 bg-saffron-50' : 'border-saffron-200 hover:border-saffron-400',
      )}
    >
      {swatch && <span className="h-4 w-4 rounded-full border border-black/15" style={{ background: swatch }} />}
      {label}
    </button>
  )
}

function Swatch({ color, label, selected, onClick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onClick}
      className={clsx(
        'h-7 w-7 rounded-full border-2 flex items-center justify-center transition',
        selected ? 'border-masala-900 scale-110' : 'border-white shadow-[0_0_0_1px_rgba(0,0,0,0.15)] hover:scale-110',
      )}
      style={{ background: color }}
    >
      {selected && <Check className="h-3.5 w-3.5 text-white" />}
    </button>
  )
}
