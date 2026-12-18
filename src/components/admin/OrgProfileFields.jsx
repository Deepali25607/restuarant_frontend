import { useState } from 'react'
import { MapPin, LocateFixed, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { getCurrentPosition } from '../../lib/geo'

// Organization profile inputs shared by the Super Admin restaurant dialog and
// the restaurant's own Settings > Company profile page.

const WEEK_DAYS = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
]

// `geocode` is the address lookup the current user may call: super admins use
// the platform endpoint, restaurant admins their own organization's.
export function MapLocationField({ initial, onChange, geocode }) {
  const [busy, setBusy] = useState('')
  const located = Number.isFinite(Number(initial.latitude)) && initial.latitude !== null && initial.latitude !== ''
  const findFromAddress = async () => {
    setBusy('address')
    try {
      const hit = await geocode({ address: initial.address, city: initial.city, state: initial.state, pincode: initial.pincode })
      onChange({ latitude: hit.latitude, longitude: hit.longitude })
      toast.success(hit.precision === 'address' ? 'Found the address on the map' : `Located by ${hit.precision} (approximate)`)
    } catch (e) {
      toast.error(e?.response?.data?.message || e.message)
    } finally {
      setBusy('')
    }
  }
  const useMyLocation = async () => {
    setBusy('device')
    try {
      const p = await getCurrentPosition()
      onChange({ latitude: Number(p.latitude.toFixed(6)), longitude: Number(p.longitude.toFixed(6)) })
    } catch (e) {
      toast.error(e.message === 'denied' ? 'Location permission was denied' : 'Could not get your location')
    } finally {
      setBusy('')
    }
  }
  const coordInput = (key, label) => (
    <label className="block flex-1 min-w-[130px]">
      <span className="text-[10px] font-semibold uppercase tracking-widest" style={{ color: 'var(--text-muted)' }}>{label}</span>
      <input
        value={initial[key] ?? ''}
        onChange={(e) => onChange({ [key]: e.target.value === '' ? null : e.target.value })}
        inputMode="decimal"
        placeholder="—"
        className="mt-1 w-full rounded-2xl border px-3 py-2 text-sm font-mono outline-none"
        style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }}
      />
    </label>
  )
  return (
    <div className="sm:col-span-2 rounded-2xl border border-saffron-200/70 dark:border-masala-700 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-widest text-masala-700 dark:text-saffron-300 inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5" /> Map location
        </span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={findFromAddress} disabled={!!busy} className="btn-ghost !py-1 !px-3 text-xs">
            {busy === 'address' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />} Find from address
          </button>
          <button type="button" onClick={useMyLocation} disabled={!!busy} className="btn-ghost !py-1 !px-3 text-xs">
            {busy === 'device' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />} Use my current location
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {coordInput('latitude', 'Latitude')}
        {coordInput('longitude', 'Longitude')}
      </div>
      <div className="text-[10px] mt-1.5 opacity-70">
        {located
          ? 'Used to show this restaurant to nearby customers on the homepage.'
          : 'Not located yet. It is looked up from the address when you save, or set it here.'}
      </div>
    </div>
  )
}

export function BusinessHoursEditor({ value, onChange }) {
  // The org list endpoint may return businessHours as a JSON-encoded string
  // (raw DB column) instead of an array. Parse defensively so this editor
  // never crashes the Edit dialog with `value.map is not a function`.
  let rows = []
  if (Array.isArray(value)) rows = value
  else if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) rows = parsed
    } catch {
      /* malformed JSON → fall through to empty list */
    }
  }
  const byDay = new Map(rows.map((row) => [row.day, row]))
  const update = (day, patch) => {
    const next = WEEK_DAYS.map((d) => {
      const current = byDay.get(d.key) || { day: d.key, open: '', close: '' }
      if (d.key !== day) return current
      return { ...current, ...patch }
    }).filter((row) => row.open || row.close || row.closed)
    onChange(next)
  }
  return (
    <div className="rounded-2xl border border-saffron-200/70 dark:border-masala-700 p-3">
      <div className="text-xs font-semibold uppercase tracking-widest opacity-80 mb-2">
        Business hours
      </div>
      <div className="space-y-1.5">
        {WEEK_DAYS.map((d) => {
          const row = byDay.get(d.key) || { day: d.key, open: '', close: '', closed: false }
          return (
            <div key={d.key} className="grid grid-cols-[60px_1fr_1fr_auto] items-center gap-2 text-sm">
              <span className="font-semibold uppercase tracking-widest opacity-80">{d.label}</span>
              <input
                type="time"
                value={row.open || ''}
                onChange={(e) => update(d.key, { open: e.target.value, closed: false })}
                disabled={row.closed}
                className="rounded-xl border px-2 py-1 text-sm font-mono disabled:opacity-50"
                style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }}
              />
              <input
                type="time"
                value={row.close || ''}
                onChange={(e) => update(d.key, { close: e.target.value, closed: false })}
                disabled={row.closed}
                className="rounded-xl border px-2 py-1 text-sm font-mono disabled:opacity-50"
                style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }}
              />
              <label className="text-[11px] inline-flex items-center gap-1 opacity-80">
                <input
                  type="checkbox"
                  checked={!!row.closed}
                  onChange={(e) => update(d.key, { closed: e.target.checked, open: '', close: '' })}
                />
                Closed
              </label>
            </div>
          )
        })}
      </div>
      <div className="text-[10px] mt-2 opacity-70">
        Leave both fields blank to keep a day unset (treated as closed).
      </div>
    </div>
  )
}
