// Formatting + export (CSV / Excel / PDF) for the tabular reports returned by
// GET /admin/reports/run/:key. A report is { title, columns, rows, totals,
// summary, period, note }; see resto-backend/reports.js for the shape.
//
// The PDF and Excel libraries are imported lazily, so they only download when
// someone actually exports.

const NUMERIC = new Set(['int', 'money', 'percent', 'rating'])
export const isNumericType = (type) => NUMERIC.has(type)

const dtfCache = new Map()
function dtf(key, opts) {
  if (!dtfCache.has(key)) dtfCache.set(key, new Intl.DateTimeFormat('en-IN', opts))
  return dtfCache.get(key)
}
const dayFmt = () => dtf('day', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })
const dateTimeFmt = (tz) =>
  dtf(`dt:${tz}`, { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export function formatDay(key) {
  if (!key) return ''
  const d = new Date(`${key}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? String(key) : dayFmt().format(d)
}

function fmtNumber(n, maxFrac = 0) {
  return Number(n).toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : Math.min(2, maxFrac),
    maximumFractionDigits: maxFrac,
  })
}

// Display string for one cell. `ctx` = { sym, tz }.
export function formatValue(value, type, ctx = {}) {
  if (value === null || value === undefined || value === '') return ''
  const sym = ctx.sym ?? '₹'
  switch (type) {
    case 'money': {
      const n = Number(value)
      return `${n < 0 ? '-' : ''}${sym}${fmtNumber(Math.abs(n), 2)}`
    }
    case 'int':
      return fmtNumber(Number(value), 0)
    case 'percent':
      return `${fmtNumber(Number(value), 1)}%`
    case 'rating':
      return `${Number(value).toFixed(1)} / 5`
    case 'date':
      return formatDay(value)
    case 'datetime': {
      const d = new Date(value)
      return Number.isNaN(d.getTime()) ? String(value) : dateTimeFmt(ctx.tz || 'Asia/Kolkata').format(d)
    }
    default:
      return String(value)
  }
}

export function periodLabel(period) {
  if (!period) return 'As of today'
  return period.from === period.to ? formatDay(period.from) : `${formatDay(period.from)} – ${formatDay(period.to)}`
}

const fileSafe = (s) =>
  String(s || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)

export function fileBaseName(report, org) {
  const p = report.period ? (report.period.from === report.period.to ? report.period.from : `${report.period.from}_to_${report.period.to}`) : report.generatedAt?.slice(0, 10)
  return [fileSafe(org?.name), fileSafe(report.title), p].filter(Boolean).join('_')
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const totalsLabel = (report) => report.totalsLabel || 'Total'

// Rows as they should appear in a file: body rows, then the totals row.
function exportRows(report) {
  const rows = report.rows.map((r) => ({ cells: r, kind: r._kind || null }))
  if (report.totals) {
    const first = report.columns[0]?.key
    rows.push({ cells: { [first]: totalsLabel(report), ...report.totals }, kind: 'grand' })
  }
  return rows
}

// ── CSV ──────────────────────────────────────────────────────────────
// Numbers stay plain numbers so spreadsheets can sum them; text that starts
// with a formula character is prefixed so it can't run as a formula.
function csvCell(value, type, ctx) {
  if (value === null || value === undefined) return ''
  let s
  if (isNumericType(type) && typeof value === 'number') s = String(value)
  else s = formatValue(value, type, ctx)
  if (!isNumericType(type) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function exportCsv(report, org) {
  const ctx = { sym: org?.currencySymbol, tz: org?.timezone }
  const lines = [report.columns.map((c) => csvCell(c.label, 'text', ctx)).join(',')]
  for (const { cells } of exportRows(report)) {
    lines.push(report.columns.map((c) => csvCell(cells[c.key], c.type, ctx)).join(','))
  }
  // BOM so Excel opens UTF-8 (₹, Hindi names) correctly.
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${fileBaseName(report, org)}.csv`)
}

// ── Excel (.xlsx) ────────────────────────────────────────────────────
// A minimal, real Office Open XML workbook: typed numbers and dates, bold
// header and totals, frozen header row, sensible column widths.
const xmlEsc = (s) =>
  String(s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const colName = (i) => {
  let s = ''
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

// Excel serial date for a wall-clock time in `tz`.
function excelSerial(value, type, tz) {
  if (type === 'date') {
    const t = Date.parse(`${value}T00:00:00Z`)
    return Number.isNaN(t) ? null : t / 86400000 + 25569
  }
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return null
  const p = {}
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d))
    p[x.type] = x.value
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) / 86400000 + 25569
}

// Style indexes into cellXfs below; +1 = the bold variant.
const XF = { text: 0, header: 1, title: 2, meta: 3, money: 4, int: 6, percent: 8, date: 10, datetime: 12, rating: 14, textBold: 16, section: 17 }

function stylesXml(sym) {
  // Quotes are part of the Excel format code, so the whole code is escaped
  // for the XML attribute (not just the symbol).
  const money = xmlEsc(`"${sym}"#,##0.00;-"${sym}"#,##0.00`)
  const xf = (numFmt, font, fill = 0, align = '') =>
    `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="0"${numFmt ? ' applyNumberFormat="1"' : ''}${font ? ' applyFont="1"' : ''}${fill ? ' applyFill="1"' : ''}${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="5"><numFmt numFmtId="164" formatCode="${money}"/><numFmt numFmtId="165" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="166" formatCode="dd mmm yyyy"/><numFmt numFmtId="167" formatCode="dd mmm yyyy hh:mm"/><numFmt numFmtId="168" formatCode="0.0"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFEDD5"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF7ED"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="18">${[
    xf(0, 0, 0, 'vertical="top" wrapText="0"'), // 0 text
    xf(0, 1, 2), // 1 header
    xf(0, 2), // 2 title
    xf(0, 3), // 3 meta
    xf(164, 0), xf(164, 1, 3), // 4,5 money
    xf(3, 0), xf(3, 1, 3), // 6,7 int
    xf(165, 0), xf(165, 1, 3), // 8,9 percent
    xf(166, 0), xf(166, 1, 3), // 10,11 date
    xf(167, 0), xf(167, 1, 3), // 12,13 datetime
    xf(168, 0), xf(168, 1, 3), // 14,15 rating
    xf(0, 1, 3), // 16 bold text (totals)
    xf(0, 1), // 17 section heading
  ].join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
}

function sheetXml(report, org) {
  const tz = org?.timezone || 'Asia/Kolkata'
  const cols = report.columns
  const rowsXml = []
  const widths = cols.map((c) => Math.max(8, c.label.length + 2))
  let r = 0
  const cell = (ci, value, type, bold, kind) => {
    const ref = `${colName(ci)}${r}`
    if (value === null || value === undefined || value === '') return ''
    if (kind === 'heading') return `<c r="${ref}" s="${XF.section}" t="inlineStr"><is><t>${xmlEsc(value)}</t></is></c>`
    const b = bold ? 1 : 0
    if (isNumericType(type) && typeof value === 'number' && Number.isFinite(value)) {
      // Excel always shows 2 decimals for money (the screen hides ".00") and
      // bold totals are wider, so leave generous room to avoid "#####".
      widths[ci] = Math.max(widths[ci], formatValue(value, type, { sym: org?.currencySymbol }).length + (type === 'money' ? 6 : 3))
      return `<c r="${ref}" s="${XF[type] + b}"><v>${value}</v></c>`
    }
    if (type === 'date' || type === 'datetime') {
      const serial = excelSerial(value, type, tz)
      if (serial != null) {
        widths[ci] = Math.max(widths[ci], type === 'date' ? 13 : 19)
        return `<c r="${ref}" s="${XF[type] + b}"><v>${serial}</v></c>`
      }
    }
    const s = String(value)
    widths[ci] = Math.min(60, Math.max(widths[ci], s.length + 2))
    return `<c r="${ref}" s="${bold ? XF.textBold : XF.text}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(s)}</t></is></c>`
  }
  const line = (cellsXml) => rowsXml.push(`<row r="${r}">${cellsXml}</row>`)
  const text = (ci, s, style) => `<c r="${colName(ci)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(s)}</t></is></c>`

  r = 1
  line(text(0, report.title, XF.title))
  r = 2
  line(text(0, [org?.name, org?.address, org?.gstNumber ? `GSTIN ${org.gstNumber}` : ''].filter(Boolean).join(' · '), XF.meta))
  r = 3
  line(text(0, `Period: ${periodLabel(report.period)} · Generated ${formatValue(report.generatedAt, 'datetime', { tz })}`, XF.meta))
  const headerRow = 5
  r = headerRow
  line(cols.map((c, i) => text(i, c.label, XF.header)).join(''))
  for (const { cells, kind } of exportRows(report)) {
    r += 1
    const bold = kind === 'subtotal' || kind === 'total' || kind === 'grand'
    line(cols.map((c, i) => cell(i, cells[c.key], c.type, bold, kind === 'heading' && i === 0 ? 'heading' : null)).join(''))
  }
  if (report.note) {
    r += 2
    line(text(0, report.note, XF.meta))
  }
  const colsXml = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="A${headerRow + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${colsXml}</cols>
<sheetData>${rowsXml.join('')}</sheetData>
</worksheet>`
}

export async function exportXlsx(report, org) {
  const { zipSync, strToU8 } = await import('fflate')
  const sheetName = xmlEsc(report.title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31))
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': stylesXml(org?.currencySymbol || '₹'),
    'xl/worksheets/sheet1.xml': sheetXml(report, org),
  }
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
  download(
    new Blob([zipped], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${fileBaseName(report, org)}.xlsx`,
  )
}

// ── PDF ──────────────────────────────────────────────────────────────
// jsPDF's built-in Helvetica only covers Windows-1252, so the rupee sign is
// written "Rs." and other characters outside that set are dropped.
const WIN1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ'
const pdfSafe = (s) =>
  String(s)
    .replace(/[−]/g, '-')
    .replace(/[★]/g, '*')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\u0000-ÿ]/gu, (ch) => (WIN1252_EXTRA.includes(ch) ? ch : ''))
    .replace(/\s{2,}/g, ' ')
    .trim()

export async function exportPdf(report, org) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const cols = report.columns
  const landscape = cols.length > 6
  const doc = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const sym = org?.currencySymbol === '₹' || !org?.currencySymbol ? 'Rs.' : pdfSafe(org.currencySymbol) || ''
  const ctx = { sym, tz: org?.timezone }
  const M = 36

  let y = M + 4
  doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor(42, 24, 16)
  doc.text(pdfSafe(org?.name || ''), M, y)
  y += 14
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(107, 114, 128)
  const meta = [org?.address, org?.gstNumber ? `GSTIN ${org.gstNumber}` : ''].filter(Boolean).map(pdfSafe).join('  |  ')
  if (meta) {
    doc.text(doc.splitTextToSize(meta, W - M * 2), M, y)
    y += 12
  }
  y += 8
  doc.setFont('helvetica', 'bold').setFontSize(12.5).setTextColor(234, 88, 12)
  doc.text(pdfSafe(report.title), M, y)
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(107, 114, 128)
  doc.text(pdfSafe(`Period: ${periodLabel(report.period)}`), W - M, y, { align: 'right' })
  y += 14
  if (report.summary?.length) {
    const line = report.summary.map((s) => `${s.label}: ${formatValue(s.value, s.type, ctx)}`).map(pdfSafe).join('     ')
    doc.setTextColor(42, 24, 16)
    doc.text(doc.splitTextToSize(line, W - M * 2), M, y)
    y += 12
  }

  const body = []
  const kinds = []
  for (const { cells, kind } of exportRows(report)) {
    body.push(cols.map((c) => pdfSafe(formatValue(cells[c.key], c.type, ctx))))
    kinds.push(kind)
  }
  const columnStyles = Object.fromEntries(cols.map((c, i) => [i, isNumericType(c.type) ? { halign: 'right' } : {}]))
  autoTable(doc, {
    startY: y + 4,
    margin: { left: M, right: M, bottom: 40 },
    head: [cols.map((c) => pdfSafe(c.label))],
    body,
    columnStyles,
    styles: { font: 'helvetica', fontSize: cols.length > 9 ? 7 : 8, cellPadding: 4, textColor: [42, 24, 16], lineColor: [243, 227, 207], lineWidth: 0.4, overflow: 'linebreak' },
    headStyles: { fillColor: [234, 88, 12], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [255, 250, 243] },
    didParseCell: (data) => {
      if (data.section === 'head') {
        if (isNumericType(cols[data.column.index]?.type)) data.cell.styles.halign = 'right'
        return
      }
      if (data.section !== 'body') return
      const kind = kinds[data.row.index]
      if (kind === 'heading') {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = [255, 237, 213]
      } else if (kind === 'subtotal') {
        data.cell.styles.fontStyle = 'bold'
      } else if (kind === 'total' || kind === 'grand') {
        data.cell.styles.fontStyle = 'bold'
        data.cell.styles.fillColor = [255, 237, 213]
      } else if (kind === 'memo') {
        data.cell.styles.fontStyle = 'italic'
        data.cell.styles.textColor = [107, 114, 128]
      }
    },
  })

  let endY = doc.lastAutoTable?.finalY ?? y
  if (report.note) {
    doc.setFont('helvetica', 'italic').setFontSize(8).setTextColor(107, 114, 128)
    const lines = doc.splitTextToSize(pdfSafe(report.note), W - M * 2)
    if (endY + 16 + lines.length * 10 > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage()
      endY = M
    }
    doc.text(lines, M, endY + 16)
  }

  const pages = doc.getNumberOfPages()
  const H = doc.internal.pageSize.getHeight()
  const stamp = pdfSafe(`Generated ${formatValue(report.generatedAt, 'datetime', ctx)}  |  OrderNow`)
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(156, 163, 175)
    doc.text(stamp, M, H - 20)
    doc.text(`Page ${i} of ${pages}`, W - M, H - 20, { align: 'right' })
  }
  doc.save(`${fileBaseName(report, org)}.pdf`)
}
