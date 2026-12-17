// Compact "how long ago" label for order cards: "12 min", "3h 05m", "4d".
// Stale orders (e.g. never closed) otherwise showed as "270468 min", which
// also overflowed the badge on phones.
export function formatAge(minutes) {
  const m = Math.max(0, Math.floor(minutes))
  if (m < 60) return `${m} min`
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
  return `${Math.floor(m / (24 * 60))}d`
}
