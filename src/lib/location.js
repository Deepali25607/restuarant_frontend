// Shared helper for labelling an order's origin — a dine-in table, a
// room-service room, or a takeaway pickup. Accepts an order ({ serviceType,
// tableNo }) or a raw { serviceType, number }. `short` gives the compact
// "T2" / "R101" / "T/A" form.
export function locationLabel(o, { short = false } = {}) {
  const serviceType = o?.serviceType
  const n = o?.tableNo ?? o?.number ?? ''
  if (serviceType === 'takeaway') {
    if (short) return 'T/A'
    return n ? `Takeaway #${n}` : 'Takeaway'
  }
  const isRoom = serviceType === 'room'
  if (short) return `${isRoom ? 'R' : 'T'}${n}`
  return `${isRoom ? 'Room' : 'Table'} ${n}`
}

// "9876543210" → "98765 43210" for display; tel: links use +91 + digits.
export function formatMobile(phone) {
  const d = String(phone || '').replace(/\D+/g, '')
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : d
}

export function locationNoun(serviceType) {
  if (serviceType === 'takeaway') return 'Takeaway'
  return serviceType === 'room' ? 'Room' : 'Table'
}

// The human-facing order number. New orders carry a per-day sequential
// `orderNumber` (1, 2, 3 … resetting each day); older orders that predate it
// fall back to a short slice of the internal id so nothing renders blank.
export function orderNo(order) {
  if (order?.orderNumber != null) return String(order.orderNumber)
  return String(order?.id || '').slice(-6).toUpperCase()
}

// Same value with a leading "#", for inline display like "#12".
export function orderLabel(order) {
  return `#${orderNo(order)}`
}
