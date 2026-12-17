import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import clsx from 'clsx'
import { Flame, LogIn, Store, Search, MapPin, Star, ArrowRight, Copy, Check, Utensils, LocateFixed, Loader2, Navigation } from 'lucide-react'
import { fetchRestaurants, fetchVisitorCity } from '../lib/api'
import { usePlatformStore } from '../store/usePlatformStore'
import { fullAddress, localityLine } from '../lib/address'
import { distanceKm, formatDistance, getCurrentPosition, hasCoords } from '../lib/geo'
import ThemeToggle from '../components/ThemeToggle'
import GetAppButton from '../components/GetAppButton'

// Platform homepage (the bare /OrderNow URL): the OrderNow brand plus a
// directory of every restaurant on the platform. Picking one goes through
// /order/<slug>, the same entry the restaurant's own QR codes and shared
// links use, which loads its branding and asks for a table.

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '')
const linkFor = (slug) => `${window.location.origin}${basePath}/order/${slug}`

// "Near me" radius options, in km. 'all' = no distance limit (still sorted).
const RADII = [5, 10, 25, 50, 'all']
const DEFAULT_RADIUS = 25

export default function Home() {
  const platform = usePlatformStore((s) => s.platform)
  const name = platform?.name || 'OrderNow'
  const tagline = platform?.tagline || 'Powered by Nexussoftlab'
  const [restaurants, setRestaurants] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  // Visitor location: 'locating' | 'ready' | 'denied' | 'unavailable'.
  // Distances are computed here in the browser. Only a ~1 km-rounded copy is
  // sent to our backend, once, to look up the city name for display.
  const [loc, setLoc] = useState({ status: 'locating', position: null })
  const [place, setPlace] = useState(null) // { city, state } | null
  const [radius, setRadius] = useState(DEFAULT_RADIUS)

  useEffect(() => {
    let alive = true
    fetchRestaurants()
      .then((d) => alive && setRestaurants(d))
      .catch((e) => alive && setError(e?.response?.data?.message || e.message))
    return () => {
      alive = false
    }
  }, [])

  const requestPosition = () =>
    getCurrentPosition()
      .then((position) => {
        setLoc({ status: 'ready', position })
        // City is a nice-to-have label; distances work without it.
        fetchVisitorCity(position).then(setPlace).catch(() => setPlace(null))
      })
      .catch((e) => setLoc({ status: e.message === 'denied' ? 'denied' : 'unavailable', position: null }))
  // "Use my location" button: show the spinner again, then retry.
  const locate = () => {
    setLoc((l) => ({ ...l, status: 'locating' }))
    requestPosition()
  }
  // Ask for the visitor's location on arrival (state starts as 'locating') so
  // nearby restaurants show first.
  useEffect(() => {
    requestPosition()
  }, [])

  const { shown, hidden } = useMemo(() => {
    if (!restaurants) return { shown: [], hidden: 0 }
    const q = query.trim().toLowerCase()
    const matched = q
      ? restaurants.filter((r) => `${r.name} ${fullAddress(r)}`.toLowerCase().includes(q))
      : restaurants
    if (loc.status !== 'ready') return { shown: matched, hidden: 0 }
    // Closest first; restaurants not yet placed on the map go last.
    const withDistance = matched
      .map((r) => ({ ...r, distance: hasCoords(r) ? distanceKm(loc.position, r) : null }))
      .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity))
    if (radius === 'all') return { shown: withDistance, hidden: 0 }
    const near = withDistance.filter((r) => r.distance != null && r.distance <= radius)
    return { shown: near, hidden: withDistance.length - near.length }
  }, [restaurants, query, loc, radius])

  const nearMode = loc.status === 'ready' && radius !== 'all'

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="absolute inset-0 bg-spice-radial pointer-events-none" />
      <div className="relative max-w-6xl mx-auto px-5 md:px-10 pt-8 pb-20">
        <nav className="flex flex-wrap items-center justify-between gap-y-3">
          <Link to="/" className="flex items-center gap-2">
            <div className="h-10 w-10 rounded-full bg-curry-gradient flex items-center justify-center shadow-warm overflow-hidden shrink-0">
              {platform?.logoUrl ? (
                <img src={platform.logoUrl} alt="" className="w-full h-full object-cover" />
              ) : (
                <Flame className="h-5 w-5 text-white" />
              )}
            </div>
            <div className="leading-tight">
              <div className="font-display text-xl">{name}</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-saffron-600">{tagline}</div>
            </div>
          </Link>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link
              to="/admin/login"
              className="inline-flex items-center gap-1.5 rounded-full border border-saffron-200 dark:border-masala-700 bg-white/70 dark:bg-masala-800/60 px-3 py-1.5 text-sm font-semibold text-masala-700 dark:text-saffron-200 hover:bg-saffron-50 dark:hover:bg-masala-700 transition"
            >
              <LogIn className="h-4 w-4" />
              <span>Sign in</span>
            </Link>
            <Link
              to="/signup"
              title="List your restaurant"
              className="inline-flex items-center gap-1.5 rounded-full bg-curry-gradient text-white px-3.5 py-1.5 text-sm font-semibold shadow-warm hover:shadow-plate transition"
            >
              <Store className="h-4 w-4" />
              <span className="sm:hidden">Sign up</span>
              <span className="hidden sm:inline">List your restaurant</span>
            </Link>
            <GetAppButton />
            <ThemeToggle />
          </div>
        </nav>

        <motion.header
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="mt-14 md:mt-20 max-w-3xl"
        >
          <span className="eyebrow">
            <Utensils className="h-3.5 w-3.5" /> Restaurants on {name}
          </span>
          <h1 className="mt-4 text-4xl sm:text-5xl md:text-6xl leading-[1.05]">
            Scan, order and enjoy at your{' '}
            <span className="bg-curry-gradient bg-clip-text text-transparent">favourite restaurants</span>
          </h1>
          <p className="mt-5 text-base md:text-lg" style={{ color: 'var(--text-muted)' }}>
            Pick a restaurant below to see its menu and order straight from your table, room or for takeaway.
          </p>
        </motion.header>

        <LocationBar loc={loc} place={place} radius={radius} onRadius={setRadius} onLocate={locate} />

        <div className="mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="font-display text-2xl">
            {nearMode ? `Restaurants near ${place?.city || 'you'}` : 'All restaurants'}
            {restaurants && (
              <span className="ml-2 text-sm font-sans align-middle" style={{ color: 'var(--text-muted)' }}>
                ({shown.length})
              </span>
            )}
          </h2>
          <label className="flex items-center gap-2 rounded-full border px-4 py-2.5 w-full sm:w-80" style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)' }}>
            <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, city or pincode…"
              className="flex-1 min-w-0 bg-transparent outline-none text-sm"
              aria-label="Search restaurants"
            />
          </label>
        </div>

        {error ? (
          <div className="card p-6 mt-6 text-chilli-700">Couldn&apos;t load restaurants: {error}</div>
        ) : !restaurants ? (
          <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="card h-56 animate-pulse" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="card p-8 mt-6 text-center" style={{ color: 'var(--text-muted)' }}>
            {restaurants.length === 0
              ? 'No restaurants are listed yet.'
              : nearMode
                ? `No restaurants${query ? ` matching “${query}”` : ''} within ${radius} km of you yet.`
                : `No restaurants match “${query}”.`}
            {nearMode && hidden > 0 && (
              <div className="mt-4">
                <button type="button" onClick={() => setRadius('all')} className="btn-secondary !py-2 !px-4 text-sm">
                  Show all {hidden} restaurant{hidden === 1 ? '' : 's'}, nearest first
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="mt-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {shown.map((r, i) => (
                <RestaurantCard key={r.id} r={r} index={i} />
              ))}
            </div>
            {nearMode && hidden > 0 && (
              <div className="mt-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                {hidden} more restaurant{hidden === 1 ? '' : 's'} farther than {radius} km.{' '}
                <button type="button" onClick={() => setRadius('all')} className="font-semibold text-saffron-700 dark:text-saffron-300 hover:underline">
                  Show all
                </button>
              </div>
            )}
          </>
        )}

        <footer className="mt-16 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {name} · {tagline} © {new Date().getFullYear()}
        </footer>
      </div>
    </div>
  )
}

function RestaurantCard({ r, index }) {
  const [copied, setCopied] = useState(false)
  const url = linkFor(r.slug)
  const colour = r.themeColor || '#ea580c'
  const initials = r.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard can be blocked (http, permissions); the link is still visible */
    }
  }

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.04 }}
      className="card p-5 flex flex-col"
    >
      <div className="flex items-start gap-3">
        <div
          className="h-12 w-12 rounded-2xl flex items-center justify-center text-white font-bold shadow-warm overflow-hidden shrink-0"
          style={{ background: `linear-gradient(135deg, ${colour}, ${colour}cc)` }}
        >
          {r.logoUrl ? <img src={r.logoUrl} alt="" className="w-full h-full object-cover" /> : initials}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-xl leading-tight break-words">{r.name}</h3>
          <Rating rating={r.rating} />
        </div>
        {r.distance != null && (
          <span className="chip shrink-0" title="Straight-line distance from you">
            <Navigation className="h-3 w-3" /> {formatDistance(r.distance)}
          </span>
        )}
      </div>

      <p className="mt-4 flex items-start gap-1.5 text-sm" style={{ color: 'var(--text-muted)' }}>
        <MapPin className="h-4 w-4 shrink-0 mt-0.5" />
        <span className="break-words">
          {r.address || localityLine(r) ? (
            <>
              {r.address && <span className="block">{r.address}</span>}
              {localityLine(r) && <span className="block">{localityLine(r)}</span>}
            </>
          ) : (
            'Address not listed'
          )}
        </span>
      </p>

      <div className="mt-4 flex items-center gap-2 rounded-2xl border px-3 py-1.5" style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)' }}>
        <span className="flex-1 min-w-0 truncate text-xs font-mono" title={url}>
          {url}
        </span>
        <button
          type="button"
          onClick={copy}
          className="p-1.5 rounded-full text-saffron-700 hover:bg-saffron-100 dark:text-saffron-300 dark:hover:bg-masala-700 shrink-0"
          aria-label={`Copy link to ${r.name}`}
          title={copied ? 'Copied' : 'Copy link'}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>

      <Link to={`/order/${r.slug}`} className="btn-primary mt-4 !py-2.5 w-full">
        Order now <ArrowRight className="h-4 w-4" />
      </Link>
    </motion.article>
  )
}

// Location status + radius picker above the list.
function LocationBar({ loc, place, radius, onRadius, onLocate }) {
  if (loc.status === 'locating') {
    return (
      <div className="mt-10 card !shadow-none px-4 py-3 flex items-center gap-2 text-sm" style={{ color: 'var(--text-muted)' }}>
        <Loader2 className="h-4 w-4 animate-spin text-saffron-600" /> Finding restaurants near you…
      </div>
    )
  }
  if (loc.status !== 'ready') {
    return (
      <div className="mt-10 card !shadow-none px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
        <div className="flex items-start gap-2" style={{ color: 'var(--text-muted)' }}>
          <MapPin className="h-4 w-4 shrink-0 mt-0.5 text-saffron-600" />
          <span>
            {loc.status === 'denied'
              ? 'Location access is off, so all restaurants are shown. Allow location for this site in your browser to see the ones near you.'
              : 'Couldn’t get your location, so all restaurants are shown.'}
          </span>
        </div>
        <button type="button" onClick={onLocate} className="btn-secondary !py-2 !px-4 text-sm shrink-0">
          <LocateFixed className="h-4 w-4" /> Use my location
        </button>
      </div>
    )
  }
  return (
    <div className="mt-10 card !shadow-none px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-sm">
      <div className="flex items-center gap-2 min-w-0" style={{ color: 'var(--text-muted)' }}>
        <LocateFixed className="h-4 w-4 shrink-0 text-emerald-600" />
        {place?.city || place?.state ? (
          <span className="min-w-0">
            You&apos;re in{' '}
            <span className="font-semibold" style={{ color: 'var(--text)' }}>
              {[place.city, place.state].filter(Boolean).join(', ')}
            </span>
            <span className="hidden sm:inline"> · nearest restaurants first</span>
          </span>
        ) : (
          <span>Showing restaurants by distance from you</span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Distance">
        {RADII.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => onRadius(r)}
            aria-pressed={radius === r}
            className={clsx(
              'rounded-full px-3 py-1 text-xs font-semibold border transition',
              radius === r
                ? 'bg-curry-gradient text-white border-transparent shadow-warm'
                : 'border-saffron-200 dark:border-masala-700 hover:bg-saffron-50 dark:hover:bg-masala-700',
            )}
          >
            {r === 'all' ? 'Any distance' : `${r} km`}
          </button>
        ))}
      </div>
    </div>
  )
}

function Rating({ rating }) {
  if (!rating?.count) {
    return (
      <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
        No ratings yet
      </div>
    )
  }
  const full = Math.round(rating.average)
  return (
    <div className="mt-1 flex items-center gap-1.5 text-sm" aria-label={`Rated ${rating.average} out of 5 from ${rating.count} reviews`}>
      <span className="flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={n <= full ? 'h-3.5 w-3.5 text-amber-500 fill-amber-400' : 'h-3.5 w-3.5 text-masala-300 dark:text-masala-600'} />
        ))}
      </span>
      <span className="font-semibold">{rating.average.toFixed(1)}</span>
      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
        ({rating.count} {rating.count === 1 ? 'review' : 'reviews'})
      </span>
    </div>
  )
}
