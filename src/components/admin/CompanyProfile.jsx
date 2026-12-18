import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Building2, MapPin, Phone, Globe2, Clock, Save, Loader2, Upload, Trash2, Link2, Copy, Check, BadgeCheck } from 'lucide-react'
import clsx from 'clsx'
import { toast } from 'sonner'
import { fetchOrgSettings, updateOrgSettings, uploadImage, geocodeMyOrgAddress, me } from '../../lib/api'
import { useAuthStore } from '../../store/useAuthStore'
import { INDIAN_STATES, isValidPincode } from '../../lib/address'
import { MapLocationField, BusinessHoursEditor } from './OrgProfileFields'

// Settings > Company profile: the restaurant's own identity, address,
// contact details, regional settings and opening hours. The plan and the
// customer link (slug) stay with the platform team and are shown read-only.

const FIELDS = [
  'name', 'logoUrl', 'themeColor',
  'address', 'city', 'state', 'pincode', 'latitude', 'longitude',
  'contactPhone', 'contactEmail', 'gstNumber',
  'timezone', 'locale', 'currency', 'currencySymbol',
  'businessHours',
]
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिन्दी (Hindi)' },
  { value: 'bn', label: 'বাংলা (Bengali)' },
]
const CURRENCIES = [
  { code: 'INR', symbol: '₹' },
  { code: 'USD', symbol: '$' },
  { code: 'EUR', symbol: '€' },
  { code: 'GBP', symbol: '£' },
  { code: 'AED', symbol: 'AED' },
  { code: 'SGD', symbol: 'S$' },
  { code: 'NPR', symbol: 'रू' },
  { code: 'LKR', symbol: 'Rs' },
  { code: 'BDT', symbol: '৳' },
]
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')

function pick(s) {
  const out = {}
  for (const k of FIELDS) out[k] = s[k] ?? (k === 'businessHours' ? [] : k === 'latitude' || k === 'longitude' ? null : '')
  return out
}
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const normNum = (v) => (v === '' || v === null || v === undefined ? null : Number(v))

function validate(f) {
  const e = {}
  if (!f.name.trim()) e.name = 'Restaurant name is required'
  if (!/^#[0-9a-f]{6}$/i.test(f.themeColor)) e.themeColor = 'Use a hex colour like #ea580c'
  if (!isValidPincode(f.pincode)) e.pincode = 'Pincode must be a 6-digit number'
  const gst = f.gstNumber.trim().toUpperCase().replace(/\s+/g, '')
  if (gst && !GSTIN.test(gst)) e.gstNumber = 'GSTIN must be 15 characters, like 29AAACM1234A1ZN'
  if (f.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail.trim())) e.contactEmail = 'Enter a valid email address'
  const p = f.contactPhone.trim()
  if (p && (!/^[+\d\s()-]{7,20}$/.test(p) || p.replace(/\D/g, '').length < 7)) e.contactPhone = 'Enter a valid phone number'
  if (!f.currencySymbol.trim()) e.currencySymbol = 'Required'
  for (const k of ['latitude', 'longitude']) {
    const v = normNum(f[k])
    if (v !== null && !Number.isFinite(v)) e[k] = 'Must be a number'
  }
  const half = (f.businessHours || []).find((r) => !r.closed && (!r.open || !r.close))
  if (half) e.businessHours = `Set both opening and closing time for ${half.day[0].toUpperCase() + half.day.slice(1)}, or mark it closed`
  return e
}

export default function CompanyProfile() {
  const [initial, setInitial] = useState(null) // last saved profile
  const [meta, setMeta] = useState(null) // read-only: slug, plan
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const formRef = useRef(null)

  const load = (s) => {
    const p = pick(s)
    setInitial(p)
    setForm(p)
    setMeta({ slug: s.slug, plan: s.subscriptionPlan })
  }
  useEffect(() => {
    fetchOrgSettings()
      .then(load)
      .catch((e) => setLoadError(e?.response?.data?.message || e.message))
  }, [])

  const changed = useMemo(() => {
    if (!form || !initial) return {}
    const out = {}
    for (const k of FIELDS) {
      const a = k === 'latitude' || k === 'longitude' ? normNum(form[k]) : form[k]
      const b = k === 'latitude' || k === 'longitude' ? normNum(initial[k]) : initial[k]
      if (!same(a, b)) out[k] = a
    }
    return out
  }, [form, initial])
  const dirty = Object.keys(changed).length > 0

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }))
    setErrors((e) => {
      const next = { ...e }
      for (const k of Object.keys(patch)) delete next[k]
      return next
    })
  }

  const save = async () => {
    const errs = validate(form)
    // Render the error state now so the first invalid field can take focus.
    flushSync(() => setErrors(errs))
    if (Object.keys(errs).length) {
      toast.error('Please fix the highlighted fields')
      const first = formRef.current?.querySelector('[aria-invalid="true"]')
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      first?.focus?.({ preventScroll: true })
      return
    }
    setSaving(true)
    try {
      // Send only what changed, so an untouched address doesn't trigger a
      // fresh map lookup and old data never fails new validation.
      const updated = await updateOrgSettings(changed)
      load(updated)
      // The sidebar, tab title and receipts read the signed-in user's copy.
      me()
        .then((u) => useAuthStore.getState().updateUser(u))
        .catch(() => {})
      toast.success('Company profile saved')
    } catch (e) {
      const data = e?.response?.data
      if (data?.field) setErrors({ [data.field]: data.message })
      toast.error(data?.message || e.message)
    } finally {
      setSaving(false)
    }
  }

  if (loadError) return <div className="card p-4 text-chilli-700">{loadError}</div>
  if (!form) {
    return (
      <div className="card p-10 flex items-center justify-center text-masala-600">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Loading profile…
      </div>
    )
  }

  const customerLink = `${window.location.origin}${basePath}/order/${meta.slug}`
  const currencyKnown = CURRENCIES.some((c) => c.code === form.currency)
  const states = INDIAN_STATES.includes(form.state) || !form.state ? INDIAN_STATES : [form.state, ...INDIAN_STATES]

  return (
    <div ref={formRef} className="space-y-5 pb-24">
      <p className="text-sm text-masala-600 dark:text-saffron-200/70">
        How your restaurant appears to guests: on the menu, bills, receipts and the OrderNow homepage.
      </p>

      <Section icon={Building2} title="Brand">
        <div className="flex flex-col sm:flex-row gap-5">
          <LogoField
            logoUrl={form.logoUrl}
            name={form.name}
            color={form.themeColor}
            onChange={(logoUrl) => set({ logoUrl })}
            error={errors.logoUrl}
          />
          <div className="flex-1 grid gap-4">
            <TextField label="Restaurant name" required value={form.name} onChange={(name) => set({ name })} error={errors.name} maxLength={80} />
            <div>
              <FieldLabel htmlFor="pf-theme">Theme colour</FieldLabel>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(form.themeColor) ? form.themeColor : '#ea580c'}
                  onChange={(e) => set({ themeColor: e.target.value })}
                  className="h-10 w-12 rounded-xl border cursor-pointer"
                  style={{ borderColor: 'var(--input-border)' }}
                  aria-label="Pick theme colour"
                />
                <input
                  id="pf-theme"
                  value={form.themeColor}
                  onChange={(e) => set({ themeColor: e.target.value.trim() })}
                  aria-invalid={Boolean(errors.themeColor)}
                  className={inputCls(errors.themeColor, 'font-mono w-32')}
                  style={inputStyle}
                />
              </div>
              <Hint error={errors.themeColor}>Used for buttons, QR sheets and your menu header.</Hint>
            </div>
          </div>
        </div>
      </Section>

      <Section icon={MapPin} title="Address">
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <TextField label="Address" value={form.address} onChange={(address) => set({ address })} hint="Building, street, area" maxLength={200} />
          </div>
          <TextField label="City" value={form.city} onChange={(city) => set({ city })} error={errors.city} maxLength={80} />
          <div>
            <FieldLabel htmlFor="pf-state">State</FieldLabel>
            <select id="pf-state" value={form.state} onChange={(e) => set({ state: e.target.value })} className={inputCls()} style={inputStyle}>
              <option value="">Select state…</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <TextField
            label="Pincode"
            value={form.pincode}
            onChange={(v) => set({ pincode: v.replace(/\D/g, '').slice(0, 6) })}
            error={errors.pincode}
            inputMode="numeric"
            hint="6 digits"
          />
          <div className="hidden sm:block" />
          <MapLocationField initial={form} onChange={set} geocode={geocodeMyOrgAddress} />
          {(errors.latitude || errors.longitude) && <p className="sm:col-span-2 text-xs text-chilli-700 dark:text-chilli-300">Latitude and longitude must be numbers.</p>}
        </div>
      </Section>

      <Section icon={Phone} title="Contact & tax">
        <div className="grid sm:grid-cols-2 gap-4">
          <TextField label="Contact phone" type="tel" value={form.contactPhone} onChange={(contactPhone) => set({ contactPhone })} error={errors.contactPhone} hint="Shown on bills and receipts" />
          <TextField label="Contact email" type="email" value={form.contactEmail} onChange={(contactEmail) => set({ contactEmail })} error={errors.contactEmail} />
          <TextField
            label="GSTIN"
            value={form.gstNumber}
            onChange={(v) => set({ gstNumber: v.toUpperCase() })}
            error={errors.gstNumber}
            hint="15 characters. Printed on tax invoices; leave blank if not registered."
            maxLength={15}
            className="font-mono"
          />
        </div>
      </Section>

      <Section icon={Globe2} title="Regional settings">
        <div className="grid sm:grid-cols-2 gap-4">
          <TimezoneField value={form.timezone} onChange={(timezone) => set({ timezone })} error={errors.timezone} />
          <div>
            <FieldLabel htmlFor="pf-locale">Default language</FieldLabel>
            <select id="pf-locale" value={form.locale} onChange={(e) => set({ locale: e.target.value })} className={inputCls(errors.locale)} style={inputStyle}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <Hint error={errors.locale}>Guests can still switch language on the menu.</Hint>
          </div>
          <div>
            <FieldLabel htmlFor="pf-currency">Currency</FieldLabel>
            <select
              id="pf-currency"
              value={form.currency}
              onChange={(e) => {
                const c = CURRENCIES.find((x) => x.code === e.target.value)
                set({ currency: e.target.value, ...(c ? { currencySymbol: c.symbol } : {}) })
              }}
              className={inputCls(errors.currency)}
              style={inputStyle}
            >
              {!currencyKnown && form.currency && <option value={form.currency}>{form.currency}</option>}
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            <Hint error={errors.currency} />
          </div>
          <TextField label="Currency symbol" value={form.currencySymbol} onChange={(currencySymbol) => set({ currencySymbol })} error={errors.currencySymbol} maxLength={4} hint="Shown next to prices, e.g. ₹" />
        </div>
      </Section>

      <Section icon={Clock} title="Business hours">
        <BusinessHoursEditor value={form.businessHours} onChange={(businessHours) => set({ businessHours })} />
        {errors.businessHours && (
          <p role="alert" aria-invalid="true" tabIndex={-1} className="mt-2 text-xs font-semibold text-chilli-700 dark:text-chilli-300">
            {errors.businessHours}
          </p>
        )}
      </Section>

      <Section icon={BadgeCheck} title="Account">
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div className="min-w-0">
            <FieldLabel>Customer link</FieldLabel>
            <div className="mt-1.5 flex items-center gap-2 rounded-2xl border px-3 py-2" style={inputStyle}>
              <Link2 className="h-4 w-4 opacity-60 shrink-0" />
              <span className="flex-1 min-w-0 truncate font-mono text-xs" title={customerLink}>
                {customerLink}
              </span>
              <CopyButton text={customerLink} />
            </div>
            <Hint>Stays the same if you rename the restaurant, so printed QR codes keep working.</Hint>
          </div>
          <div>
            <FieldLabel>Plan</FieldLabel>
            <div className="mt-1.5 rounded-2xl border px-3 py-2 capitalize" style={inputStyle}>
              {meta.plan || '—'}
            </div>
            <Hint>Managed by OrderNow. Contact support to change your plan.</Hint>
          </div>
        </div>
      </Section>

      {/* Save bar sticks to the bottom so it's reachable from any section. */}
      <div className="sticky bottom-4 z-10">
        <div className="card px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {dirty ? `${Object.keys(changed).length} unsaved change${Object.keys(changed).length > 1 ? 's' : ''}` : 'All changes saved'}
          </span>
          <div className="flex gap-2">
            {dirty && (
              <button type="button" className="btn-ghost !py-2" onClick={() => {
                  setForm(initial)
                  setErrors({})
                }} disabled={saving}>
                Discard
              </button>
            )}
            <button type="button" onClick={save} disabled={!dirty || saving} className="btn-primary !py-2 disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'Saving…' : 'Save profile'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Pieces ────────────────────────────────────────────────────────────
const inputStyle = { background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }
const inputCls = (error, extra = '') =>
  clsx(
    'mt-1.5 w-full rounded-2xl border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-saffron-300 dark:focus:ring-masala-600',
    error && '!border-chilli-500 ring-2 ring-chilli-200 dark:ring-chilli-900',
    extra,
  )

function Section({ icon: Icon, title, children }) {
  return (
    <section className="card p-5 sm:p-6">
      <h3 className="flex items-center gap-2 font-semibold mb-4" style={{ color: 'var(--text)' }}>
        <Icon className="h-4 w-4 text-saffron-600" /> {title}
      </h3>
      {children}
    </section>
  )
}

function FieldLabel({ htmlFor, children, required }) {
  return (
    <label htmlFor={htmlFor} className="text-xs font-semibold uppercase tracking-widest text-masala-700 dark:text-saffron-300">
      {children}
      {required && <span className="text-chilli-600 dark:text-chilli-300"> *</span>}
    </label>
  )
}

function Hint({ error, children }) {
  if (error) return <p className="text-[11px] mt-1 font-semibold text-chilli-700 dark:text-chilli-300">{error}</p>
  if (!children) return null
  return <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{children}</p>
}

function TextField({ label, value, onChange, error, hint, required, type = 'text', inputMode, maxLength, className }) {
  const id = `pf-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`
  return (
    <div>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      <input
        id={id}
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        inputMode={inputMode}
        maxLength={maxLength}
        required={required}
        aria-invalid={Boolean(error)}
        className={inputCls(error, className)}
        style={inputStyle}
      />
      <Hint error={error}>{hint}</Hint>
    </div>
  )
}

function TimezoneField({ value, onChange, error }) {
  const zones = useMemo(() => {
    let list
    try {
      list = Intl.supportedValuesOf('timeZone')
    } catch {
      list = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Kathmandu', 'Asia/Dhaka', 'Asia/Colombo', 'Europe/London', 'America/New_York', 'UTC']
    }
    return value && !list.includes(value) ? [value, ...list] : list
  }, [value])
  return (
    <div>
      <FieldLabel htmlFor="pf-tz">Timezone</FieldLabel>
      <select id="pf-tz" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(error)} className={inputCls(error)} style={inputStyle}>
        {zones.map((z) => (
          <option key={z} value={z}>
            {z.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
      <Hint error={error}>Used for order numbers, reports and opening hours.</Hint>
    </div>
  )
}

function LogoField({ logoUrl, name, color, onChange, error }) {
  const [uploading, setUploading] = useState(false)
  const [broken, setBroken] = useState(false)
  const fileRef = useRef(null)
  const initials = (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  const upload = async (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) return toast.error('Please choose an image file')
    if (file.size > 5 * 1024 * 1024) return toast.error('Logo must be under 5 MB')
    setUploading(true)
    try {
      const res = await uploadImage(file)
      setBroken(false)
      onChange(res.url)
      toast.success('Logo uploaded. Save the profile to apply it.')
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message)
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className="sm:w-44 shrink-0">
      <FieldLabel>Logo</FieldLabel>
      <div
        className="mt-1.5 h-28 w-28 rounded-3xl flex items-center justify-center overflow-hidden text-white font-display text-3xl shadow-warm"
        style={{ background: logoUrl && !broken ? 'var(--input-bg)' : color || '#ea580c' }}
      >
        {logoUrl && !broken ? (
          <img src={logoUrl} alt="Restaurant logo" className="h-full w-full object-cover" onError={() => setBroken(true)} onLoad={() => setBroken(false)} />
        ) : (
          initials
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
          upload(e.target.files?.[0])
          e.target.value = '' // allow re-picking the same file
        }}
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="btn-ghost !py-1 !px-2.5 text-xs">
          {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} {logoUrl ? 'Change' : 'Upload'}
        </button>
        {logoUrl && (
          <button type="button" onClick={() => onChange('')} className="btn-ghost !py-1 !px-2.5 text-xs text-chilli-700 dark:text-chilli-300">
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
        )}
      </div>
      {broken && <p className="text-[11px] mt-1 text-amber-700 dark:text-amber-300">This image couldn't be loaded.</p>}
      <Hint error={error}>Square image works best.</Hint>
    </div>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error('Could not copy. Select the link and copy it manually.')
    }
  }
  return (
    <button type="button" onClick={copy} className="p-1.5 rounded-full hover:bg-saffron-100 dark:hover:bg-masala-700" aria-label="Copy customer link" title="Copy">
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}
