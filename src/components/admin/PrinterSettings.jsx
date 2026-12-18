import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { toast } from 'sonner'
import {
  Printer,
  Bluetooth,
  BluetoothOff,
  FileDown,
  Share2,
  Monitor,
  Plus,
  Trash2,
  Star,
  Save,
  Loader2,
  RotateCcw,
  Search,
  Eye,
  Lock,
} from 'lucide-react'
import { useAuthStore } from '../../store/useAuthStore'
import { createPrinterProfile, updatePrinterProfile, deletePrinterProfile } from '../../lib/api'
import {
  PAPER_SIZES,
  FORMATS,
  PRINTER_TYPES,
  ENCODINGS,
  PRINT_METHODS,
  DEFAULT_DEVICE,
  defaultProfileSettings,
  defaultCharsPerLine,
  paperMmOf,
  printableMm,
  dotsOf,
  saveDevice,
  activeProfile,
  capabilities,
} from '../../lib/printer/settings'
import { buildBill, buildKot, buildTestLine, SAMPLE_ORDER } from '../../lib/printer/receipt'
import { previewCanvas, printBlocks, downloadPdf } from '../../lib/printer/print'
import * as bt from '../../lib/printer/bluetooth'
import { usePrinterProfiles, usePrinterDevice, refreshPrinterProfiles, setPrinterProfilesCache } from '../../lib/printer/usePrinter'

const METHOD_ICON = { bluetooth: Bluetooth, dialog: Monitor, share: Share2, pdf: FileDown }

export default function PrinterSettings() {
  const user = useAuthStore((s) => s.user)
  const canEdit = user?.role === 'admin' || user?.role === 'super_admin'
  const profiles = usePrinterProfiles()
  const device = usePrinterDevice()
  const caps = useMemo(() => capabilities(), [])
  const [btStatus, setBtStatus] = useState(bt.status)
  useEffect(() => bt.onStatus(setBtStatus), [])

  // Which profile the editor shows; starts on the one this device uses.
  const [editingId, setEditingId] = useState(null)
  const current = profiles?.find((p) => p.id === editingId) || activeProfile(profiles, device)
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  // Load the profile into the form when another profile is picked or it is
  // saved (adjusting state during render, React's pattern for derived state).
  const formKey = current?.id ? `${current.id}@${current.updatedAt}` : null
  const [loadedKey, setLoadedKey] = useState(null)
  if (formKey && formKey !== loadedKey) {
    setLoadedKey(formKey)
    setForm({ name: current.name, ...current.settings })
    setErrors({})
  }

  const setDevice = (patch) => saveDevice({ ...device, ...patch })

  if (!profiles || !form) {
    return <div className="card p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading printer settings…</div>
  }

  const settings = toSettings(form)
  const dirty = JSON.stringify({ name: current.name, ...current.settings }) !== JSON.stringify(form)
  const set = (patch) => {
    setForm((f) => {
      const next = { ...f, ...patch }
      // A new paper width brings its own line length.
      const before = f.paperWidth === 'custom' ? f.customWidthMm : f.paperWidth
      const after = next.paperWidth === 'custom' ? next.customWidthMm : next.paperWidth
      if (!('charsPerLine' in patch) && after && before !== after && after >= 40 && after <= 120) {
        next.charsPerLine = defaultCharsPerLine(Number(after))
      }
      return next
    })
    setErrors((e) => {
      const n = { ...e }
      Object.keys(patch).forEach((k) => delete n[k])
      return n
    })
  }

  const save = async () => {
    const errs = validate(form)
    setErrors(errs)
    if (Object.keys(errs).length) return toast.error('Please fix the highlighted fields')
    setSaving(true)
    try {
      const { name, ...rest } = form
      const updated = await updatePrinterProfile(current.id, { name, settings: rest })
      setPrinterProfilesCache(profiles.map((p) => (p.id === updated.id ? updated : p)))
      toast.success('Printer profile saved for every till')
    } catch (e) {
      const d = e?.response?.data
      if (d?.field) setErrors({ [d.field]: d.message })
      toast.error(d?.message || e.message)
    } finally {
      setSaving(false)
    }
  }

  const addProfile = async () => {
    try {
      const created = await createPrinterProfile({ name: `New profile ${profiles.length + 1}`, settings: defaultProfileSettings(80) })
      setPrinterProfilesCache([...profiles, created])
      setEditingId(created.id)
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message)
    }
  }
  const removeProfile = async () => {
    if (!confirm(`Delete the profile "${current.name}" for every till?`)) return
    try {
      await deletePrinterProfile(current.id)
      setEditingId(null)
      await refreshPrinterProfiles()
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message)
    }
  }
  const makeDefault = async () => {
    try {
      await updatePrinterProfile(current.id, { isDefault: true })
      await refreshPrinterProfiles()
      toast.success(`"${current.name}" is now the default`)
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message)
    }
  }

  const resetDefaults = () => {
    if (canEdit) set({ ...defaultProfileSettings(paperMmOf(form) === 58 || paperMmOf(form) === 104 ? paperMmOf(form) : 80) })
    saveDevice({ ...DEFAULT_DEVICE, profileId: device.profileId })
    toast.info(canEdit ? 'Defaults restored. Save to apply them to every till.' : 'This device is back to its default settings.')
  }

  // Test prints use the settings on screen, saved or not.
  const testPrint = (blocks, title, override = {}) => {
    const profile = { settings: { ...settings, ...override } }
    return printBlocks(blocks, profile, { title, device }).then(
      () => toast.success('Sent to the printer'),
      (e) =>
        toast.error(e?.message || 'Printing failed', {
          duration: 12000,
          action: e?.canPdf === false ? undefined : { label: 'Download PDF', onClick: () => downloadPdf(blocks, profile.settings, title) },
        }),
    )
  }

  const org = user?.organization || {}

  return (
    <div className="space-y-5">
      <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
        How bills and kitchen tickets print. Profiles are shared by every till in the restaurant; the print method and
        Bluetooth printer are set on each device.
      </p>

      {/* ── This device ───────────────────────────────────── */}
      <Section icon={Monitor} title="This device">
        <div className="grid sm:grid-cols-2 gap-2.5" role="radiogroup" aria-label="Print method">
          {PRINT_METHODS.map((m) => {
            const Icon = METHOD_ICON[m.value]
            const unavailable =
              (m.value === 'bluetooth' && !caps.bluetooth && 'Needs Chrome or Edge on a computer or Android, over https.') ||
              (m.value === 'share' && !caps.share && 'Not available in this browser. Works on iPhone and iPad.')
            return (
              <button
                key={m.value}
                type="button"
                role="radio"
                aria-checked={device.method === m.value}
                disabled={Boolean(unavailable)}
                onClick={() => setDevice({ method: m.value })}
                className={clsx(
                  'text-left rounded-2xl border p-3 transition disabled:opacity-50',
                  device.method === m.value
                    ? 'border-saffron-500 bg-saffron-50 dark:bg-masala-700/60 ring-2 ring-saffron-300/60'
                    : 'border-saffron-200 dark:border-masala-600 hover:bg-saffron-50/60 dark:hover:bg-masala-700/40',
                )}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Icon className="h-4 w-4 text-saffron-600" /> {m.label}
                </div>
                <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>{unavailable || m.hint}</div>
              </button>
            )
          })}
        </div>

        <div className="mt-4 grid sm:grid-cols-2 gap-4">
          <Field label="Profile on this device" htmlFor="pr-active">
            <select
              id="pr-active"
              value={activeProfile(profiles, device).id || ''}
              onChange={(e) => {
                setDevice({ profileId: e.target.value })
                setEditingId(e.target.value)
              }}
              className={inputCls()}
              style={inputStyle}
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.isDefault ? ' (default)' : ''}</option>
              ))}
            </select>
          </Field>
        </div>

        {/* Bluetooth printer */}
        <div className="mt-4 rounded-2xl border border-saffron-200 dark:border-masala-600 p-3">
          <div className="flex flex-wrap items-center gap-3">
            {btStatus.connected ? <Bluetooth className="h-5 w-5 text-emerald-600" /> : <BluetoothOff className="h-5 w-5 opacity-50" />}
            <div className="mr-auto min-w-0">
              <div className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>Connected printer</div>
              <div className="font-semibold truncate" aria-live="polite">
                {btStatus.connected ? btStatus.name || 'Bluetooth printer' : device.printer ? `${device.printer.name} (not connected)` : 'None'}
              </div>
            </div>
            <BtButtons device={device} caps={caps} connected={btStatus.connected} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
            <Toggle
              label="Remember printer"
              hint="Keep the paired printer after the page closes"
              checked={device.rememberPrinter}
              onChange={(v) => setDevice({ rememberPrinter: v, ...(v ? {} : { autoConnect: false }) })}
            />
            <Toggle
              label="Auto connect"
              hint="Reconnect to the remembered printer when you print"
              checked={device.autoConnect}
              disabled={!device.rememberPrinter}
              onChange={(v) => setDevice({ autoConnect: v })}
            />
          </div>
        </div>
      </Section>

      {/* ── Profile editor ───────────────────────────────── */}
      <Section
        icon={Printer}
        title="Printer profile"
        right={
          canEdit ? (
            <div className="flex flex-wrap gap-1.5">
              {!current.isDefault && (
                <button type="button" onClick={makeDefault} className="btn-ghost !py-1.5 !px-3 text-xs"><Star className="h-3.5 w-3.5" /> Make default</button>
              )}
              <button type="button" onClick={removeProfile} disabled={profiles.length <= 1} className="btn-ghost !py-1.5 !px-3 text-xs disabled:opacity-40" title={profiles.length <= 1 ? 'Keep at least one profile' : 'Delete this profile'}>
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
              <button type="button" onClick={addProfile} className="btn-secondary !py-1.5 !px-3 text-xs"><Plus className="h-3.5 w-3.5" /> Add profile</button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 text-xs" style={{ color: 'var(--text-muted)' }}><Lock className="h-3.5 w-3.5" /> Only an admin can change profiles</span>
          )
        }
      >
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Printer profiles">
          {profiles.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === current.id}
              onClick={() => setEditingId(p.id)}
              className={clsx(
                'whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold border transition',
                p.id === current.id ? 'bg-saffron-500 border-saffron-500 text-white' : 'border-saffron-200 dark:border-masala-600 hover:bg-saffron-50 dark:hover:bg-masala-700',
              )}
            >
              {p.name}{p.isDefault ? ' ★' : ''}
            </button>
          ))}
        </div>

        <fieldset disabled={!canEdit} className="mt-4 grid sm:grid-cols-2 gap-4 min-w-0">
          <Field label="Profile name" htmlFor="pr-name" error={errors.name}>
            <input id="pr-name" value={form.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} className={inputCls(errors.name)} style={inputStyle} aria-invalid={Boolean(errors.name)} />
          </Field>
          <Field label="Printer type" htmlFor="pr-type" hint={PRINTER_TYPES.find((t) => t.value === form.printerType)?.hint}>
            <select id="pr-type" value={form.printerType} onChange={(e) => set({ printerType: e.target.value })} className={inputCls()} style={inputStyle}>
              {PRINTER_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Paper size" htmlFor="pr-paper" hint={`Prints ${printableMm(paperMmOf(settings))} mm wide · ${dotsOf(settings)} dots`}>
            <select id="pr-paper" value={String(form.paperWidth)} onChange={(e) => set({ paperWidth: e.target.value === 'custom' ? 'custom' : Number(e.target.value), ...(e.target.value === 'custom' && !form.customWidthMm ? { customWidthMm: 70 } : {}) })} className={inputCls()} style={inputStyle}>
              {PAPER_SIZES.map((p) => <option key={p.value} value={String(p.value)}>{p.label}</option>)}
            </select>
          </Field>
          {form.paperWidth === 'custom' ? (
            <Field label="Custom width (mm)" htmlFor="pr-custom" error={errors.customWidthMm} hint="Roll width, 40 to 120 mm">
              <input id="pr-custom" type="number" min={40} max={120} value={form.customWidthMm ?? ''} onChange={(e) => set({ customWidthMm: e.target.value === '' ? null : Number(e.target.value) })} className={inputCls(errors.customWidthMm)} style={inputStyle} aria-invalid={Boolean(errors.customWidthMm)} />
            </Field>
          ) : <div className="hidden sm:block" />}

          <div className="sm:col-span-2">
            <span className="block text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-muted)' }}>Format</span>
            <div className="grid sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Format">
              {FORMATS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={form.format === f.value}
                  onClick={() => set({ format: f.value })}
                  className={clsx(
                    'text-left rounded-2xl border p-2.5 transition',
                    form.format === f.value ? 'border-saffron-500 bg-saffron-50 dark:bg-masala-700/60' : 'border-saffron-200 dark:border-masala-600',
                  )}
                >
                  <div className="text-sm font-semibold">{f.label}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>{f.hint}</div>
                </button>
              ))}
            </div>
            {form.printerType === 'escpos-raster' && form.format !== 'image' && (
              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-300">This printer type always prints as an image.</p>
            )}
          </div>

          <Field label="Characters per line" htmlFor="pr-cpl" error={errors.charsPerLine} hint={`Default for this paper: ${defaultCharsPerLine(paperMmOf(settings))}. Print a test line to check.`}>
            <div className="flex gap-2">
              <input id="pr-cpl" type="number" min={16} max={96} value={form.charsPerLine} onChange={(e) => set({ charsPerLine: Number(e.target.value) })} className={inputCls(errors.charsPerLine)} style={inputStyle} aria-invalid={Boolean(errors.charsPerLine)} />
              <button type="button" onClick={() => set({ charsPerLine: defaultCharsPerLine(paperMmOf(settings)) })} className="btn-ghost !py-1.5 !px-3 text-xs shrink-0">Auto</button>
            </div>
          </Field>
          <Field label="Encoding" htmlFor="pr-enc" hint="The printer's character set for Modern and Old formats">
            <select id="pr-enc" value={form.encoding} onChange={(e) => set({ encoding: e.target.value })} className={inputCls()} style={inputStyle}>
              {ENCODINGS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </Field>

          <div>
            <span className="block text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-muted)' }} id="pr-dark-label">Darkness</span>
            <div className="inline-flex rounded-full border border-saffron-200 dark:border-masala-600 p-0.5" role="radiogroup" aria-labelledby="pr-dark-label">
              {[1, 2, 3, 4, 5].map((d) => (
                <button key={d} type="button" role="radio" aria-checked={form.darkness === d} onClick={() => set({ darkness: d })}
                  className={clsx('h-8 w-10 rounded-full text-sm font-semibold transition', form.darkness === d ? 'bg-saffron-500 text-white' : 'hover:bg-saffron-100 dark:hover:bg-masala-700')}>
                  {d}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>1 is lightest. Higher uses more battery and wears the head faster.</p>
          </div>
          <Field label="Blank lines after printing" htmlFor="pr-feed" error={errors.feedLines} hint="Paper fed out so the bill clears the tear bar or cutter">
            <input id="pr-feed" type="number" min={0} max={10} value={form.feedLines} onChange={(e) => set({ feedLines: Number(e.target.value) })} className={inputCls(errors.feedLines)} style={inputStyle} aria-invalid={Boolean(errors.feedLines)} />
          </Field>
          <div className="sm:col-span-2">
            <Toggle label="Auto cut" hint="Cut the paper after each print. Printers without a cutter ignore this." checked={form.autoCut} onChange={(v) => set({ autoCut: v })} disabled={!canEdit} />
          </div>
        </fieldset>

        {canEdit && (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
            {dirty && <span className="mr-auto text-xs" style={{ color: 'var(--text-muted)' }}>Unsaved changes. Test prints already use them.</span>}
            <button type="button" onClick={() => { setForm({ name: current.name, ...current.settings }); setErrors({}) }} disabled={!dirty || saving} className="btn-ghost disabled:opacity-40">Discard</button>
            <button type="button" onClick={save} disabled={!dirty || saving} className="btn-primary disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save profile
            </button>
          </div>
        )}
      </Section>

      {/* ── Preview + tests ───────────────────────────────── */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 items-start">
        <Preview settings={settings} org={org} />
        <Section icon={Search} title="Test tools">
          <div className="space-y-2.5">
            <ToolRow title="Test line" hint="One row of digits: if it fits on one line, characters per line is right.">
              <button type="button" className="btn-secondary !py-1.5 !px-3 text-xs" onClick={() => testPrint(buildTestLine(form.name, settings), 'Printer test')}>
                <Printer className="h-3.5 w-3.5" /> Print test line
              </button>
            </ToolRow>
            <ToolRow title="Sample bill" hint="The same bill in each format, to see which your printer handles best.">
              <div className="flex flex-wrap gap-1.5">
                {FORMATS.map((f) => (
                  <button key={f.value} type="button" className="btn-secondary !py-1.5 !px-3 text-xs" onClick={() => testPrint(buildBill(SAMPLE_ORDER, org), `Sample bill ${f.label}`, { format: f.value })}>
                    {f.label}
                  </button>
                ))}
              </div>
            </ToolRow>
            <ToolRow title="Find connection" hint="Lists the channels the printer offers and lets you try each one.">
              <ChannelFinder device={device} caps={caps} />
            </ToolRow>
            <ToolRow title="Reset to defaults" hint={canEdit ? 'Profile back to the defaults for its paper (save to apply), and this device back to the print dialog.' : 'This device back to the print dialog, with no printer remembered.'}>
              <button type="button" className="btn-ghost !py-1.5 !px-3 text-xs" onClick={resetDefaults}><RotateCcw className="h-3.5 w-3.5" /> Reset</button>
            </ToolRow>
          </div>
        </Section>
      </div>
    </div>
  )
}

// ── Bluetooth buttons ─────────────────────────────────────────────────────
function BtButtons({ device, caps, connected }) {
  const [busy, setBusy] = useState(false)
  if (!caps.bluetooth) {
    return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Bluetooth needs Chrome or Edge</span>
  }
  // Pairing must start inside the click, so connectNew is called before any await.
  const connect = () => {
    setBusy(true)
    bt.connectNew(device.printer)
      .then((printer) => {
        saveDevice({ ...device, printer, method: 'bluetooth' })
        toast.success(`Connected to ${printer.name}`)
      })
      .catch((e) => e?.name !== 'NotFoundError' && toast.error(`Could not connect: ${e.message}`))
      .finally(() => setBusy(false))
  }
  const reconnect = () => {
    setBusy(true)
    bt.reconnect(device.printer)
      .then((ok) => (ok ? toast.success('Reconnected') : toast.error('Printer not found. Turn it on, or press Connect to pick it again.')))
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {connected ? (
        <button type="button" className="btn-ghost !py-1.5 !px-3 text-xs" onClick={() => bt.disconnect()}>Disconnect</button>
      ) : device.printer ? (
        <button type="button" className="btn-secondary !py-1.5 !px-3 text-xs" onClick={reconnect} disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bluetooth className="h-3.5 w-3.5" />} Reconnect
        </button>
      ) : null}
      <button type="button" className="btn-primary !py-1.5 !px-3 text-xs" onClick={connect} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bluetooth className="h-3.5 w-3.5" />} {device.printer ? 'Pair another' : 'Connect'}
      </button>
      {device.printer && (
        <button type="button" className="btn-ghost !py-1.5 !px-3 text-xs" onClick={() => { bt.disconnect(); saveDevice({ ...device, printer: null }) }}>Forget</button>
      )}
    </div>
  )
}

// ── Find connection ───────────────────────────────────────────────────────
function ChannelFinder({ device, caps }) {
  const [channels, setChannels] = useState(null)
  const [busy, setBusy] = useState(false)
  if (!caps.bluetooth) return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Needs Chrome or Edge</span>
  const find = () => {
    setBusy(true)
    const go = bt.status().connected ? Promise.resolve() : bt.connectNew(device.printer).then((printer) => saveDevice({ ...device, printer }))
    go.then(() => bt.listChannels(bt.connectedServer()))
      .then((list) => {
        setChannels(list)
        if (!list.length) toast.error('No writable channel found on this printer')
      })
      .catch((e) => e?.name !== 'NotFoundError' && toast.error(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <div className="w-full">
      <button type="button" className="btn-secondary !py-1.5 !px-3 text-xs" onClick={find} disabled={busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />} Find connection
      </button>
      {channels?.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {channels.map((c, i) => {
            const inUse = device.printer?.serviceUuid === c.serviceUuid && device.printer?.charUuid === c.charUuid
            return (
              <li key={c.serviceUuid + c.charUuid} className="flex flex-wrap items-center gap-2 rounded-xl border border-saffron-200 dark:border-masala-600 px-2.5 py-1.5 text-xs">
                <span className="font-semibold">Channel {i + 1}</span>
                <span className="font-mono opacity-70 truncate max-w-[14rem]" title={`${c.serviceUuid} / ${c.charUuid}`}>{c.charUuid.slice(4, 8)}</span>
                <span className="opacity-70">{c.withResponse ? 'acknowledged' : 'fast'}</span>
                {inUse && <span className="text-emerald-700 dark:text-emerald-300 font-semibold">In use</span>}
                <span className="ml-auto flex gap-1">
                  <button type="button" className="btn-ghost !py-1 !px-2 text-xs" onClick={() => bt.tryChannel(c, `Channel ${i + 1} works`).then(() => toast.success(`Sent to channel ${i + 1}. Did it print?`), (e) => toast.error(e.message))}>Try</button>
                  <button type="button" className="btn-secondary !py-1 !px-2 text-xs" onClick={() => { bt.useChannel(c); saveDevice({ ...device, printer: { ...(device.printer || {}), serviceUuid: c.serviceUuid, charUuid: c.charUuid } }); toast.success(`Using channel ${i + 1}`) }}>Use</button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ── Preview at true paper size ──────────────────────────────────────────────
function Preview({ settings, org }) {
  const [kind, setKind] = useState('bill')
  const [actual, setActual] = useState(true)
  const holder = useRef(null)
  const blocks = useMemo(
    () => (kind === 'kot' ? buildKot(SAMPLE_ORDER) : kind === 'test' ? buildTestLine('Preview', settings) : buildBill(SAMPLE_ORDER, org)),
    [kind, settings, org],
  )
  const ok = settingsValid(settings)
  useEffect(() => {
    if (!holder.current || !ok) return
    const { canvas, printMm } = previewCanvas(blocks, settings)
    canvas.style.width = `${printMm}mm`
    canvas.style.height = 'auto'
    canvas.style.display = 'block'
    canvas.style.imageRendering = 'pixelated'
    canvas.setAttribute('role', 'img')
    canvas.setAttribute('aria-label', `Preview of the ${kind === 'kot' ? 'kitchen ticket' : kind === 'test' ? 'test line' : 'sample bill'}`)
    holder.current.replaceChildren(canvas)
  }, [blocks, settings, ok, kind])
  const paperMm = paperMmOf(settings)
  const printMm = printableMm(paperMm)
  return (
    <Section
      icon={Eye}
      title="Print preview"
      right={
        <div className="flex gap-1">
          {[['bill', 'Bill'], ['kot', 'KOT'], ['test', 'Test']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={clsx('rounded-full px-2.5 py-1 text-xs font-semibold', kind === k ? 'bg-saffron-500 text-white' : 'hover:bg-saffron-100 dark:hover:bg-masala-700')}>{l}</button>
          ))}
        </div>
      }
    >
      <div className="flex items-center justify-between text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
        <span>{paperMm} mm roll · {printMm} mm printed · {settings.format}{settings.format !== 'image' ? ' (printer font; lines and columns match)' : ''}</span>
        <button type="button" className="underline" onClick={() => setActual((a) => !a)}>{actual ? 'Fit to panel' : 'Actual size'}</button>
      </div>
      <div className="overflow-auto rounded-2xl bg-masala-100/60 dark:bg-masala-900/60 p-4 max-h-[640px] theme-fixed">
        <div
          className="mx-auto bg-white shadow-md"
          style={{ width: actual ? `${paperMm}mm` : '100%', maxWidth: actual ? 'none' : `${paperMm}mm`, padding: `3mm ${(paperMm - printMm) / 2}mm 4mm`, boxSizing: 'border-box' }}
        >
          {ok ? (
            <div ref={holder} style={actual ? undefined : { width: '100%' }} className={actual ? '' : '[&>canvas]:!w-full'} />
          ) : (
            <p className="text-xs text-masala-700 p-2">Fix the settings to see a preview.</p>
          )}
        </div>
      </div>
    </Section>
  )
}

// ── Small pieces ─────────────────────────────────────────────────────────
function toSettings(form) {
  const { name: _name, ...s } = form // eslint-disable-line no-unused-vars
  const valid = settingsValid(s)
  return valid ? s : { ...s, customWidthMm: 70, charsPerLine: Math.min(96, Math.max(16, Number(s.charsPerLine) || 32)) }
}
function settingsValid(s) {
  if (s.paperWidth === 'custom' && !(s.customWidthMm >= 40 && s.customWidthMm <= 120)) return false
  return Number.isInteger(Number(s.charsPerLine)) && s.charsPerLine >= 16 && s.charsPerLine <= 96
}
function validate(f) {
  const e = {}
  if (!String(f.name || '').trim()) e.name = 'Give the profile a name'
  if (f.paperWidth === 'custom' && !(Number.isInteger(f.customWidthMm) && f.customWidthMm >= 40 && f.customWidthMm <= 120)) e.customWidthMm = 'Enter a width from 40 to 120 mm'
  if (!(Number.isInteger(f.charsPerLine) && f.charsPerLine >= 16 && f.charsPerLine <= 96)) e.charsPerLine = 'Use a whole number from 16 to 96'
  if (!(Number.isInteger(f.feedLines) && f.feedLines >= 0 && f.feedLines <= 10)) e.feedLines = 'Use a whole number from 0 to 10'
  return e
}

const inputStyle = { background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }
const inputCls = (err) => clsx('w-full rounded-2xl px-3 py-2 text-sm outline-none border focus:border-saffron-400 disabled:opacity-70', err && '!border-chilli-500')

function Section({ icon: Icon, title, right, children }) {
  return (
    <section className="card p-4 sm:p-5 min-w-0">
      <div className="flex flex-wrap items-center gap-2 justify-between mb-3">
        <h2 className="font-display text-lg flex items-center gap-2"><Icon className="h-4 w-4 text-saffron-600" /> {title}</h2>
        {right}
      </div>
      {children}
    </section>
  )
}

function Field({ label, htmlFor, hint, error, children }) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className="block text-xs font-semibold uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-muted)' }}>{label}</label>
      {children}
      {(error || hint) && (
        <p className={clsx('mt-1 text-[11px]', error ? 'text-chilli-700 dark:text-chilli-300 font-semibold' : '')} style={error ? undefined : { color: 'var(--text-muted)' }}>{error || hint}</p>
      )}
    </div>
  )
}

function Toggle({ label, hint, checked, onChange, disabled }) {
  return (
    <label className={clsx('flex items-start gap-2.5 cursor-pointer select-none', disabled && 'opacity-50 cursor-not-allowed')}>
      <input type="checkbox" className="peer sr-only" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" className={clsx('mt-0.5 h-5 w-9 shrink-0 rounded-full transition relative peer-focus-visible:ring-2 peer-focus-visible:ring-saffron-400', checked ? 'bg-saffron-500' : 'bg-masala-300 dark:bg-masala-600')}>
        <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
      </span>
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
      </span>
    </label>
  )
}

function ToolRow({ title, hint, children }) {
  return (
    <div className="rounded-2xl border border-saffron-200 dark:border-masala-600 p-3">
      <div className="text-sm font-semibold">{title}</div>
      <div className="text-[11px] mb-2" style={{ color: 'var(--text-muted)' }}>{hint}</div>
      {children}
    </div>
  )
}

// The same settings in a dialog, for the cashier desk and the bill window.
export function PrinterSettingsDialog({ open, onClose }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70] bg-masala-900/50 backdrop-blur-sm flex items-start justify-center p-3 sm:p-6 overflow-y-auto" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="printer-dialog-title" className="w-full max-w-5xl rounded-3xl p-4 sm:p-6 my-auto" style={{ background: 'var(--bg, #fffaf3)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-3">
          <h2 id="printer-dialog-title" className="font-display text-2xl flex items-center gap-2"><Printer className="h-5 w-5 text-saffron-600" /> Printer settings</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-full hover:bg-saffron-100 dark:hover:bg-masala-700">✕</button>
        </div>
        <PrinterSettings />
      </div>
    </div>
  )
}
