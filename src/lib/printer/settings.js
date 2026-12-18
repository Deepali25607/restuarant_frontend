// Receipt-printer settings.
//
// Two layers:
//  - Profile settings (paper, format, darkness...) are shared by every till in
//    the organisation and saved on the server. Admins edit them.
//  - Device settings (how this browser prints, which Bluetooth printer is
//    paired, which profile it uses) live in localStorage on this device.
// Keep the profile rules in step with resto-backend/printerProfiles.js.

export const PAPER_SIZES = [
  { value: 58, label: '58 mm (2")' },
  { value: 80, label: '80 mm (3")' },
  { value: 104, label: '104 mm (4")' },
  { value: 'custom', label: 'Custom (40–120 mm)' },
]

export const FORMATS = [
  { value: 'image', label: 'Image', hint: 'Prints the bill as a picture. Works with ₹, Hindi and Bengali. Best for most printers.' },
  { value: 'modern', label: 'Modern', hint: 'Fast text with bold and large totals. Latin letters only; ₹ prints as Rs.' },
  { value: 'old', label: 'Old', hint: 'Plain text, no styling. For old printers that print junk with Modern.' },
]

export const PRINTER_TYPES = [
  { value: 'escpos', label: 'Generic ESC/POS', hint: 'Most Bluetooth receipt printers (Xprinter, Goojprt, Rongta, MTP and similar).' },
  { value: 'escpos-raster', label: 'ESC/POS, image only', hint: 'For printers that print text badly: everything is sent as an image.' },
  { value: 'epson', label: 'Epson TM compatible', hint: 'Genuine Epson TM and clones that follow Epson density commands.' },
]

export const ENCODINGS = [
  { value: 'cp437', label: 'CP437 (USA, default)' },
  { value: 'cp850', label: 'CP850 (Western Europe)' },
  { value: 'cp858', label: 'CP858 (Western Europe + €)' },
  { value: 'cp1252', label: 'Windows-1252' },
  { value: 'cp866', label: 'CP866 (Cyrillic)' },
  { value: 'ascii', label: 'ASCII only' },
]

export const PRINT_METHODS = [
  { value: 'bluetooth', label: 'Bluetooth printer', hint: 'Straight to the printer from Chrome or Edge. No dialog.' },
  { value: 'dialog', label: 'Print dialog', hint: 'The normal print window, with the page sized to the roll.' },
  { value: 'share', label: 'Share to printer app', hint: "iPhone/iPad: send the bill to your printer's own app." },
  { value: 'pdf', label: 'PDF', hint: 'Download the bill as a PDF.' },
]

// Printable width of each roll: 58 mm rolls print 48 mm, 80 mm print 72 mm,
// and a 4" head prints the full 104 mm.
export function printableMm(paperMm) {
  if (paperMm === 58) return 48
  if (paperMm === 80) return 72
  if (paperMm === 104) return 104
  return Math.max(32, paperMm - (paperMm <= 60 ? 10 : 8))
}

export const paperMmOf = (s) => (s.paperWidth === 'custom' ? s.customWidthMm || 80 : s.paperWidth)

// Print-head width in dots at 203 dpi (8 dots per mm), a multiple of 8 so each
// raster row is a whole number of bytes. An image wider than this wraps onto
// the next line and prints as garbage.
export const dotsOf = (s) => Math.floor(printableMm(paperMmOf(s))) * 8

// Font A is 12 dots wide.
export const defaultCharsPerLine = (paperMm) => Math.floor((printableMm(paperMm) * 8) / 12)

export function defaultProfileSettings(paperMm = 80) {
  return {
    printerType: 'escpos',
    paperWidth: paperMm,
    customWidthMm: null,
    format: 'image',
    charsPerLine: defaultCharsPerLine(paperMm),
    encoding: 'cp437',
    darkness: 3,
    feedLines: 3,
    autoCut: paperMm !== 58, // most 58 mm printers have no cutter
  }
}

// ── Device settings (this browser only) ───────────────────────────────────
const DEVICE_KEY = 'ordernow-printer-device'

export const DEFAULT_DEVICE = {
  method: 'dialog', // safest start: works everywhere
  profileId: null, // null = the organisation's default profile
  printer: null, // { id, name, serviceUuid, charUuid } of the paired Bluetooth printer
  rememberPrinter: true,
  autoConnect: true,
}

export function loadDevice() {
  try {
    const raw = JSON.parse(localStorage.getItem(DEVICE_KEY) || 'null')
    return { ...DEFAULT_DEVICE, ...(raw && typeof raw === 'object' ? raw : {}) }
  } catch {
    return { ...DEFAULT_DEVICE }
  }
}

export function saveDevice(device) {
  const toStore = { ...device }
  if (!toStore.rememberPrinter) toStore.printer = null
  try {
    localStorage.setItem(DEVICE_KEY, JSON.stringify(toStore))
  } catch {
    /* private mode: keep it for this session only */
  }
  window.dispatchEvent(new CustomEvent('printer-device-changed', { detail: device }))
}

// The profile this device prints with.
export function activeProfile(profiles, device = loadDevice()) {
  if (!profiles?.length) return { id: null, name: '3" · 80 mm', settings: defaultProfileSettings(80) }
  return profiles.find((p) => p.id === device.profileId) || profiles.find((p) => p.isDefault) || profiles[0]
}

// What this browser can do.
export const capabilities = () => ({
  bluetooth: typeof navigator !== 'undefined' && Boolean(navigator.bluetooth) && window.isSecureContext,
  share:
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    (() => {
      try {
        return navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })
      } catch {
        return false
      }
    })(),
  ios: typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
    (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
})
