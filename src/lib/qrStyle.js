// Colour styling for printed table / room QR codes.
//
// A style is { scheme, custom, fill }:
//   scheme: 'theme' (restaurant theme colour) | 'classic' (black & white) |
//           a preset key | 'custom'
//   custom: hex colour used when scheme === 'custom'
//   fill:   'white' | 'tint' (light wash of the colour) | 'solid' (card filled
//           with the colour, code on a light panel)
//
// Phone cameras need dark modules on a light background with strong contrast.
// resolveQrColors() always darkens the module colour until it reaches a safe
// contrast against whatever sits behind it, so no choice yields an unscannable
// code. Inverted (light-on-dark) codes are never produced, since many
// scanners can't read them.

export const QR_PRESETS = [
  { key: 'saffron', label: 'Saffron', color: '#ea580c' },
  { key: 'forest', label: 'Forest', color: '#15803d' },
  { key: 'royal', label: 'Royal blue', color: '#1d4ed8' },
  { key: 'maroon', label: 'Maroon', color: '#9f1239' },
  { key: 'plum', label: 'Plum', color: '#7e22ce' },
  { key: 'teal', label: 'Teal', color: '#0f766e' },
]

export const QR_FILLS = [
  { key: 'white', label: 'White' },
  { key: 'tint', label: 'Light tint' },
  { key: 'solid', label: 'Solid colour' },
]

export const DEFAULT_QR_STYLE = { scheme: 'theme', custom: '#ea580c', fill: 'tint' }

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i
export const isHex = (s) => HEX.test(String(s || '').trim())

function toRgb(hex) {
  let h = String(hex).trim().replace('#', '')
  if (h.length === 3) h = h.split('').map((c) => c + c).join('')
  const n = parseInt(h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
// Mix `hex` towards `other` by t (0 = hex, 1 = other).
export function mix(hex, other, t) {
  const a = toRgb(hex)
  const b = toRgb(other)
  return toHex(a.map((v, i) => v + (b[i] - v) * t))
}
function luminance(hex) {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (l1 + 0.05) / (l2 + 0.05)
}
// Darken `hex` (towards near-black) until it reaches `ratio` against `bg`.
function darkEnough(hex, bg, ratio) {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(hex, '#111111', t)
    if (contrast(c, bg) >= ratio) return c
  }
  return '#000000'
}

// QR modules need a stricter ratio than text to scan reliably from a printed
// card in dim restaurant light.
const QR_MIN_CONTRAST = 7

export function baseColor(style, themeColor) {
  if (style.scheme === 'classic') return '#111111'
  if (style.scheme === 'custom') return isHex(style.custom) ? style.custom : DEFAULT_QR_STYLE.custom
  if (style.scheme === 'theme') return isHex(themeColor) ? themeColor : '#ea580c'
  return QR_PRESETS.find((p) => p.key === style.scheme)?.color || '#ea580c'
}

// Every colour a printed card needs.
export function resolveQrColors(style, themeColor) {
  const base = baseColor(style, themeColor)
  const classic = style.scheme === 'classic'
  const fill = classic && style.fill === 'tint' ? 'white' : style.fill
  if (fill === 'solid' && !classic) {
    const onBase = contrast('#ffffff', base) >= 3 ? '#ffffff' : '#1b1109'
    const panel = mix(base, '#ffffff', 0.94)
    return {
      base,
      cardBg: base,
      cardBorder: mix(base, '#000000', 0.15),
      title: onBase,
      text: onBase,
      muted: onBase === '#ffffff' ? 'rgba(255,255,255,0.82)' : 'rgba(27,17,9,0.7)',
      panelBg: panel,
      qrBg: panel,
      qrFg: darkEnough(base, panel, QR_MIN_CONTRAST),
    }
  }
  const bg = fill === 'tint' ? mix(base, '#ffffff', 0.88) : '#ffffff'
  const accent = classic ? '#111111' : darkEnough(base, bg, 4.5)
  return {
    base,
    cardBg: bg,
    cardBorder: classic ? 'rgba(0,0,0,0.2)' : mix(base, '#ffffff', 0.55),
    title: accent,
    text: '#1b1109',
    muted: 'rgba(27,17,9,0.65)',
    panelBg: bg,
    qrBg: bg,
    qrFg: classic ? '#000000' : darkEnough(base, bg, QR_MIN_CONTRAST),
  }
}

const storageKey = (orgKey) => `ordernow.qrStyle.${orgKey || 'default'}`
export function loadQrStyle(orgKey) {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey(orgKey)) || 'null')
    if (v && typeof v === 'object') {
      return {
        scheme: typeof v.scheme === 'string' ? v.scheme : DEFAULT_QR_STYLE.scheme,
        custom: isHex(v.custom) ? v.custom : DEFAULT_QR_STYLE.custom,
        fill: QR_FILLS.some((f) => f.key === v.fill) ? v.fill : DEFAULT_QR_STYLE.fill,
      }
    }
  } catch {
    /* storage unavailable or corrupt: fall back to defaults */
  }
  return { ...DEFAULT_QR_STYLE }
}
export function saveQrStyle(orgKey, style) {
  try {
    localStorage.setItem(storageKey(orgKey), JSON.stringify(style))
  } catch {
    /* private mode etc.: the choice just won't be remembered */
  }
}
