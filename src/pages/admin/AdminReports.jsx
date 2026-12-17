import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  BarChart3,
  Receipt,
  ChefHat,
  Package,
  Wallet,
  TrendingUp,
  Clock,
  Users,
  Star,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ArrowUp,
  ArrowDown,
  FileText,
  FileSpreadsheet,
  FileDown,
  Search,
  Loader2,
  AlertTriangle,
  Info,
  CalendarRange,
} from 'lucide-react'
import clsx from 'clsx'
import { toast } from 'sonner'
import { fetchReportCatalog, runReport } from '../../lib/api'
import { formatValue, isNumericType, periodLabel, exportCsv, exportXlsx, exportPdf } from '../../lib/reportExport'

// Reports, organised like accounting software: pick a module, pick one of its
// reports, then filter and export the table (CSV / Excel / PDF). The list of
// modules and reports, and every filter's options, come from the backend
// catalogue, so a staff member only sees reports their permissions allow.

const ICONS = { receipt: Receipt, chef: ChefHat, package: Package, wallet: Wallet, trending: TrendingUp, clock: Clock, users: Users, star: Star }
const PAGE_SIZE = 50

// ── Date presets (computed from the restaurant's "today") ─────────────
const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}
const ymd = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'month', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'quarter', label: 'This quarter' },
  { key: 'fy', label: 'This financial year' },
  { key: 'custom', label: 'Custom dates' },
]
function presetRange(key, today) {
  const [y, m] = today.split('-').map(Number)
  switch (key) {
    case 'today':
      return { from: today, to: today }
    case 'yesterday':
      return { from: addDays(today, -1), to: addDays(today, -1) }
    case '7d':
      return { from: addDays(today, -6), to: today }
    case '30d':
      return { from: addDays(today, -29), to: today }
    case 'lastMonth':
      return { from: ymd(y, m - 2, 1), to: ymd(y, m - 1, 0) }
    case 'quarter':
      return { from: ymd(y, Math.floor((m - 1) / 3) * 3, 1), to: today }
    case 'fy': // Indian financial year: 1 April – 31 March
      return { from: ymd(m >= 4 ? y : y - 1, 3, 1), to: today }
    default:
      return { from: ymd(y, m - 1, 1), to: today }
  }
}

const BADGE_TONES = {
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300',
  warn: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  bad: 'bg-chilli-100 text-chilli-800 dark:bg-chilli-900/40 dark:text-chilli-200',
  info: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
  muted: 'bg-masala-100 text-masala-700 dark:bg-masala-800 dark:text-saffron-100',
}
const badgeTone = (v) => {
  const s = String(v).toLowerCase()
  if (/^(paid|served|in stock|available|veg|settled)$/.test(s)) return 'good'
  if (/verify/.test(s)) return 'info'
  if (/^(out of stock|hidden|non-veg)$/.test(s)) return 'bad'
  if (/unpaid|pending|low|pay later|received|queued|preparing|cooking|ready/.test(s)) return 'warn'
  return 'muted'
}

const inputCls =
  'rounded-xl border border-saffron-200 dark:border-masala-700 bg-white dark:bg-masala-800 px-3 py-2 text-sm text-masala-800 dark:text-cream focus:outline-none focus:ring-2 focus:ring-saffron-300 dark:focus:ring-masala-600'

// ── Page ──────────────────────────────────────────────────────────────
export default function AdminReports() {
  const [catalog, setCatalog] = useState(null)
  const [error, setError] = useState('')
  const [search, setSearch] = useSearchParams()

  useEffect(() => {
    let alive = true
    fetchReportCatalog()
      .then((c) => alive && setCatalog(c))
      .catch((e) => alive && setError(e?.response?.data?.message || e.message))
    return () => {
      alive = false
    }
  }, [])

  const modules = useMemo(() => catalog?.modules || [], [catalog])
  const moduleKey = modules.some((m) => m.key === search.get('module')) ? search.get('module') : modules[0]?.key
  const module = modules.find((m) => m.key === moduleKey)
  const report = module?.reports.find((r) => r.key === search.get('report')) || null

  const go = (next) => {
    const p = new URLSearchParams()
    if (next.module) p.set('module', next.module)
    if (next.report) p.set('report', next.report)
    setSearch(p, { replace: !next.report && !search.get('report') })
  }

  if (error) {
    return (
      <div className="card p-8 text-center">
        <AlertTriangle className="h-6 w-6 mx-auto text-chilli-500" />
        <p className="mt-2 text-sm" style={{ color: 'var(--text)' }}>{error}</p>
      </div>
    )
  }
  if (!catalog) {
    return (
      <div className="flex items-center gap-2 text-sm py-16 justify-center" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="h-4 w-4 animate-spin" /> Loading reports…
      </div>
    )
  }
  if (!modules.length) {
    return <div className="card p-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No reports are available for your account.</div>
  }

  if (report) {
    return (
      <ReportView
        key={report.key}
        report={report}
        module={module}
        org={catalog.org}
        onBack={() => go({ module: module.key })}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <span className="eyebrow">
          <BarChart3 className="h-3.5 w-3.5" /> Reports
        </span>
        <h1 className="section-heading mt-1">Reports</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
          Choose a module to see its reports. Each report has filters and CSV / Excel / PDF export.
        </p>
      </div>

      <div>
        <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-muted)' }}>
          Module
        </div>
        <ModulePicker modules={modules} value={moduleKey} onChange={(k) => go({ module: k })} />
      </div>

      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {module.reports.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => go({ module: module.key, report: r.key })}
            className="card p-5 text-left flex items-center gap-4 group transition hover:-translate-y-0.5 hover:shadow-plate focus:outline-none focus-visible:ring-2 focus-visible:ring-saffron-400"
          >
            <div className="flex-1 min-w-0">
              <div className="font-display text-lg" style={{ color: 'var(--text)' }}>
                {r.title}
              </div>
              <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
                {r.description}
              </p>
            </div>
            <ChevronRight className="h-5 w-5 shrink-0 text-saffron-500 transition group-hover:translate-x-0.5" />
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Module dropdown ───────────────────────────────────────────────────
function ModulePicker({ modules, value, onChange }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const wrap = useRef(null)
  const current = modules.find((m) => m.key === value) || modules[0]
  const Icon = ICONS[current.icon] || BarChart3

  useEffect(() => {
    if (!open) return
    const close = (e) => wrap.current && !wrap.current.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const openList = () => {
    setActive(Math.max(0, modules.findIndex((m) => m.key === value)))
    setOpen(true)
  }
  const pick = (k) => {
    onChange(k)
    setOpen(false)
  }
  const onKey = (e) => {
    if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      openList()
      return
    }
    if (!open) return
    if (e.key === 'Escape') setOpen(false)
    else if (e.key === 'ArrowDown') setActive((i) => (i + 1) % modules.length)
    else if (e.key === 'ArrowUp') setActive((i) => (i - 1 + modules.length) % modules.length)
    else if (e.key === 'Enter' || e.key === ' ') pick(modules[active].key)
    else return
    e.preventDefault()
  }

  return (
    <div ref={wrap} className="relative w-full sm:w-80">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        className={clsx(
          'w-full flex items-center gap-3 rounded-2xl border px-4 py-3 text-left transition',
          'bg-white dark:bg-masala-800',
          open ? 'border-saffron-400 ring-2 ring-saffron-200 dark:ring-masala-600' : 'border-saffron-200 dark:border-masala-700',
        )}
      >
        <Icon className="h-5 w-5 text-saffron-600 shrink-0" />
        <span className="flex-1 font-semibold" style={{ color: 'var(--text)' }}>
          {current.label}
        </span>
        <CountPill n={current.reports.length} />
        <ChevronDown className={clsx('h-4 w-4 transition', open && 'rotate-180')} style={{ color: 'var(--text-muted)' }} />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="Report modules"
          className="absolute z-30 mt-2 w-full rounded-2xl border border-saffron-100 dark:border-masala-700 bg-white dark:bg-masala-800 shadow-warm py-1.5 overflow-hidden"
        >
          {modules.map((m, i) => {
            const MIcon = ICONS[m.icon] || BarChart3
            const selected = m.key === value
            return (
              <li
                key={m.key}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(m.key)}
                className={clsx(
                  'flex items-center gap-3 px-4 py-2.5 cursor-pointer text-sm',
                  selected ? 'text-saffron-700 dark:text-saffron-300 font-semibold' : '',
                  i === active ? 'bg-saffron-50 dark:bg-masala-700' : '',
                )}
                style={selected ? undefined : { color: 'var(--text)' }}
              >
                <MIcon className={clsx('h-4 w-4 shrink-0', selected ? 'text-saffron-600' : 'opacity-60')} />
                <span className="flex-1">{m.label}</span>
                <CountPill n={m.reports.length} />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const CountPill = ({ n }) => (
  <span className="min-w-6 text-center rounded-full bg-masala-100 dark:bg-masala-700 px-2 py-0.5 text-xs font-semibold text-masala-700 dark:text-saffron-100">
    {n}
  </span>
)

// ── One report: filters, table, export ────────────────────────────────
function initialFilters(report, today) {
  const f = { preset: 'month', ...presetRange('month', today) }
  for (const def of report.filters) {
    if (def.type === 'select') f[def.key] = def.default || ''
    if (def.type === 'search') f[def.key] = ''
  }
  return f
}

function ReportView({ report, module, org, onBack }) {
  const [filters, setFilters] = useState(() => initialFilters(report, org.today))
  const [searchText, setSearchText] = useState('')
  const [result, setResult] = useState(null) // { params, data }
  const [error, setError] = useState(null) // { params, message }
  const [sort, setSort] = useState(null) // { key, dir }
  const [page, setPage] = useState(0)
  const [exporting, setExporting] = useState('')
  const hasRange = report.filters.some((f) => f.type === 'range')
  const searchDef = report.filters.find((f) => f.type === 'search')

  // Debounce typing into the search box.
  useEffect(() => {
    if (!searchDef) return
    const t = setTimeout(() => setFilters((f) => (f[searchDef.key] === searchText ? f : { ...f, [searchDef.key]: searchText })), 300)
    return () => clearTimeout(t)
  }, [searchText, searchDef])

  const params = useMemo(() => {
    const p = {}
    if (hasRange) {
      p.from = filters.from
      p.to = filters.to
    }
    for (const def of report.filters) if (def.type !== 'range' && filters[def.key]) p[def.key] = filters[def.key]
    return p
  }, [filters, report, hasRange])
  const missing = report.filters.find((f) => f.required && f.type === 'select' && !params[f.key])
  const paramsKey = JSON.stringify(params)

  useEffect(() => {
    if (missing) return
    let alive = true
    runReport(report.key, JSON.parse(paramsKey))
      .then((data) => {
        if (!alive) return
        setResult({ params: paramsKey, data })
        setSort(null)
        setPage(0)
      })
      .catch((e) => alive && setError({ params: paramsKey, message: e?.response?.data?.message || e.message }))
    return () => {
      alive = false
    }
  }, [report.key, paramsKey, missing])

  const data = result?.data
  const loading = !missing && result?.params !== paramsKey && error?.params !== paramsKey
  const failed = error?.params === paramsKey && result?.params !== paramsKey ? error.message : ''
  const fmtCtx = { sym: org.currencySymbol, tz: org.timezone }

  const rows = useMemo(() => {
    if (!data) return []
    if (!sort || data.sortable === false) return data.rows
    const colType = data.columns.find((c) => c.key === sort.key)?.type
    const val = (r) => r[sort.key]
    return [...data.rows].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (x == null || x === '') return 1
      if (y == null || y === '') return -1
      const cmp = isNumericType(colType) ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })
      return sort.dir === 'asc' ? cmp : -cmp
    })
  }, [data, sort])
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const visible = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const set = (patch) => setFilters((f) => ({ ...f, ...patch }))
  const onPreset = (key) => (key === 'custom' ? set({ preset: 'custom' }) : set({ preset: key, ...presetRange(key, org.today) }))
  const onDate = (which, v) => {
    if (!v) return
    const next = { ...filters, preset: 'custom', [which]: v }
    if (next.from > next.to) next[which === 'from' ? 'to' : 'from'] = v
    setFilters(next)
  }

  const doExport = async (kind) => {
    if (!data || exporting) return
    const out = { ...data, rows } // export in the order on screen
    setExporting(kind)
    try {
      if (kind === 'csv') exportCsv(out, org)
      else if (kind === 'xlsx') await exportXlsx(out, org)
      else await exportPdf(out, org)
    } catch (e) {
      toast.error(`Export failed: ${e.message}`)
    } finally {
      setExporting('')
    }
  }

  const ModIcon = ICONS[module.icon] || BarChart3
  const canExport = !!data && !missing && !loading && data.rows.length > 0

  return (
    <div className="space-y-5">
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 text-sm font-semibold text-saffron-700 dark:text-saffron-300 hover:underline"
        >
          <ChevronLeft className="h-4 w-4" />
          <ModIcon className="h-4 w-4" /> {module.label} reports
        </button>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="section-heading">{data?.title || report.title}</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
              {report.description}
            </p>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Export">
            <ExportButton icon={FileText} label="CSV" busy={exporting === 'csv'} disabled={!canExport} onClick={() => doExport('csv')} />
            <ExportButton icon={FileSpreadsheet} label="Excel" busy={exporting === 'xlsx'} disabled={!canExport} onClick={() => doExport('xlsx')} />
            <ExportButton icon={FileDown} label="PDF" busy={exporting === 'pdf'} disabled={!canExport} onClick={() => doExport('pdf')} />
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 flex flex-wrap items-end gap-3">
        {hasRange && (
          <>
            <Labeled label="Period">
              <div className="flex items-center gap-2">
                <CalendarRange className="h-4 w-4 text-saffron-600 hidden sm:block" />
                <select value={filters.preset} onChange={(e) => onPreset(e.target.value)} className={inputCls}>
                  {PRESETS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </Labeled>
            <Labeled label="From">
              <input type="date" value={filters.from} max={org.today} onChange={(e) => onDate('from', e.target.value)} className={inputCls} />
            </Labeled>
            <Labeled label="To">
              <input type="date" value={filters.to} max={org.today} onChange={(e) => onDate('to', e.target.value)} className={inputCls} />
            </Labeled>
          </>
        )}
        {report.filters
          .filter((f) => f.type === 'select')
          .map((f) => (
            <Labeled key={f.key} label={f.label}>
              <select
                value={filters[f.key] || ''}
                onChange={(e) => set({ [f.key]: e.target.value })}
                className={clsx(inputCls, f.key === 'customer' && 'min-w-56')}
              >
                {!f.required || !f.default ? <option value="">{f.required ? f.placeholder || `Choose ${f.label.toLowerCase()}` : `All`}</option> : null}
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Labeled>
          ))}
        {searchDef && (
          <Labeled label="Search" className="flex-1 min-w-48">
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={searchDef.label}
                className={clsx(inputCls, 'w-full pl-9')}
              />
            </div>
          </Labeled>
        )}
        {loading && <Loader2 className="h-4 w-4 animate-spin mb-3 text-saffron-600" aria-label="Loading" />}
      </div>

      {missing ? (
        <div className="card p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {missing.options.length ? `${missing.placeholder || `Choose ${missing.label.toLowerCase()}`} to see this report.` : `No ${missing.label.toLowerCase()} records yet.`}
        </div>
      ) : failed ? (
        <div className="card p-8 text-center">
          <AlertTriangle className="h-6 w-6 mx-auto text-chilli-500" />
          <p className="mt-2 text-sm" style={{ color: 'var(--text)' }}>{failed}</p>
        </div>
      ) : !data ? (
        <div className="card p-16 flex justify-center">
          <Loader2 className="h-5 w-5 animate-spin text-saffron-600" />
        </div>
      ) : (
        <div className={clsx('space-y-4 transition-opacity', loading && 'opacity-60')}>
          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="chip">
              <CalendarRange className="h-3.5 w-3.5" /> {periodLabel(data.period)}
            </span>
            {data.summary.map((s) => (
              <span key={s.label} className="chip">
                {s.label}: <strong style={{ color: 'var(--text)' }}>{formatValue(s.value, s.type, fmtCtx) || '—'}</strong>
              </span>
            ))}
          </div>

          <ReportTable data={data} rows={visible} sort={sort} setSort={setSort} fmtCtx={fmtCtx} showTotals={page === pages - 1} />

          {pages > 1 && (
            <div className="flex items-center justify-between text-sm" style={{ color: 'var(--text-muted)' }}>
              <span>
                Rows {page * PAGE_SIZE + 1}–{Math.min(rows.length, (page + 1) * PAGE_SIZE)} of {rows.length}
              </span>
              <div className="flex gap-1">
                <button type="button" className="btn-ghost !px-3 !py-1.5" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 py-1.5">
                  {page + 1} / {pages}
                </span>
                <button type="button" className="btn-ghost !px-3 !py-1.5" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {data.truncated && (
            <p className="text-xs flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              Showing the first {data.rows.length.toLocaleString()} rows. Narrow the dates or filters to see the rest.
            </p>
          )}
          {data.note && (
            <p className="text-xs flex items-start gap-1.5" style={{ color: 'var(--text-muted)' }}>
              <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {data.note}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function Labeled({ label, children, className }) {
  return (
    <label className={clsx('flex flex-col gap-1', className)}>
      <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
        {label}
      </span>
      {children}
    </label>
  )
}

function ExportButton({ icon: Icon, label, busy, disabled, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="inline-flex items-center gap-1.5 rounded-full border border-saffron-200 dark:border-masala-700 bg-white dark:bg-masala-800 px-4 py-2 text-sm font-semibold text-masala-800 dark:text-cream transition hover:border-saffron-400 hover:shadow-warm disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-none"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4 text-saffron-600" />}
      {label}
    </button>
  )
}

function ReportTable({ data, rows, sort, setSort, fmtCtx, showTotals }) {
  const cols = data.columns
  const sortable = data.sortable !== false
  if (!data.rows.length) {
    return (
      <div className="card p-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
        Nothing to show for these filters.
      </div>
    )
  }
  const toggle = (key) =>
    setSort((s) => (s?.key !== key ? { key, dir: isNumericType(cols.find((c) => c.key === key)?.type) ? 'desc' : 'asc' } : s.dir === 'desc' ? { key, dir: 'asc' } : s.dir === 'asc' && isNumericType(cols.find((c) => c.key === key)?.type) ? null : { key, dir: 'desc' }))
  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-saffron-100 dark:border-masala-700 bg-saffron-50/70 dark:bg-masala-800/60">
              {cols.map((c) => {
                const num = isNumericType(c.type)
                const active = sort?.key === c.key
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={clsx('px-3 py-2.5 font-semibold text-xs uppercase tracking-wider whitespace-nowrap', num ? 'text-right' : 'text-left')}
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {sortable ? (
                      <button type="button" onClick={() => toggle(c.key)} className={clsx('inline-flex items-center gap-1 hover:text-saffron-700 dark:hover:text-saffron-300', num && 'flex-row-reverse')}>
                        {c.label}
                        {active ? sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" /> : <span className="w-3" />}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={i}
                className={clsx(
                  'border-b border-saffron-100/70 dark:border-masala-700/60 last:border-0',
                  r._kind === 'heading' && 'bg-saffron-50/60 dark:bg-masala-800/50',
                  (r._kind === 'subtotal' || r._kind === 'total') && 'font-semibold',
                  r._kind === 'total' && 'bg-saffron-50 dark:bg-masala-800/70',
                  r._kind === 'memo' && 'italic',
                )}
                style={{ color: r._kind === 'memo' ? 'var(--text-muted)' : 'var(--text)' }}
              >
                {cols.map((c, ci) => (
                  <Cell key={c.key} col={c} value={r[c.key]} fmtCtx={fmtCtx} kind={r._kind} heading={r._kind === 'heading' && ci === 0} />
                ))}
              </tr>
            ))}
          </tbody>
          {showTotals && data.totals && (
            <tfoot>
              <tr className="border-t-2 border-saffron-200 dark:border-masala-600 bg-saffron-50/70 dark:bg-masala-800/60 font-semibold" style={{ color: 'var(--text)' }}>
                {cols.map((c, ci) => (
                  <td key={c.key} className={clsx('px-3 py-2.5 whitespace-nowrap', isNumericType(c.type) ? 'text-right tabular-nums' : 'text-left')}>
                    {ci === 0 ? data.totalsLabel || 'Total' : formatValue(data.totals[c.key], c.type, fmtCtx)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  )
}

function Cell({ col, value, fmtCtx, heading, kind }) {
  const num = isNumericType(col.type)
  const text = formatValue(value, col.type, fmtCtx)
  if (heading) {
    return (
      <td className="px-3 pt-4 pb-1.5 text-xs font-bold uppercase tracking-wider text-saffron-700 dark:text-saffron-300" colSpan={1}>
        {text}
      </td>
    )
  }
  return (
    <td
      className={clsx(
        'px-3 py-2.5 align-top',
        num ? 'text-right tabular-nums whitespace-nowrap' : 'text-left',
        (col.type === 'datetime' || col.type === 'date') && 'whitespace-nowrap',
        num && typeof value === 'number' && value < 0 && 'text-chilli-600 dark:text-chilli-300',
      )}
    >
      {text === '' ? (
        // Statement rows (headings, balances, memos) leave unused cells blank.
        kind ? null : <span className="opacity-40">—</span>
      ) : col.type === 'badge' ? (
        <span className={clsx('inline-flex rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap', BADGE_TONES[badgeTone(value)])}>{text}</span>
      ) : col.type === 'rating' ? (
        <span className="inline-flex items-center gap-1">
          {Number(value).toFixed(1)} <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
        </span>
      ) : (
        <span className={clsx(col.key === 'comments' || col.key === 'particulars' || col.key === 'note' ? 'block min-w-48 max-w-md' : '')}>{text}</span>
      )}
    </td>
  )
}

