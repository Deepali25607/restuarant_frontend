// Web Bluetooth transport for receipt printers (Chrome and Edge on desktop and
// Android; not Safari or iOS). The rules here are what make cheap printers
// print reliably. See docs/PRINTING.md before changing them.

// Bluetooth services used by common receipt printers. Web Bluetooth only lets
// a page open services it listed when pairing, and many printers advertise no
// service at all, so pairing accepts all devices and lists these.
export const KNOWN_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // most Chinese ESC/POS printers (char 2AF1)
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Xprinter, Rongta, many 58 mm units
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip/ISSC transparent UART
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 style modules
  '0000ae30-0000-1000-8000-00805f9b34fb', // "cat"-style mini printers
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '00001101-0000-1000-8000-00805f9b34fb',
]

const state = {
  device: null,
  server: null,
  char: null,
  chunk: 180, // bytes per write; drops to 20 if the printer rejects bigger
  busy: Promise.resolve(), // one GATT operation at a time
}
const listeners = new Set()
export const onStatus = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
const emit = () => listeners.forEach((fn) => fn(status()))

export function status() {
  return {
    connected: Boolean(state.char && state.server?.connected),
    name: state.device?.name || null,
    id: state.device?.id || null,
  }
}

export const supported = () => typeof navigator !== 'undefined' && Boolean(navigator.bluetooth) && window.isSecureContext

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Must be called straight from a click: browsers only show the pairing
// chooser in response to a user gesture, so do no awaiting before this.
export function requestPrinter() {
  if (!supported()) return Promise.reject(new Error('This browser cannot use Bluetooth printers. Use Chrome or Edge.'))
  return navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: KNOWN_SERVICES })
}

const writable = (c) => c.properties.write || c.properties.writeWithoutResponse

// Every writable channel the printer offers, known services first.
export async function listChannels(server) {
  const found = []
  let services = []
  try {
    services = await server.getPrimaryServices()
  } catch {
    for (const uuid of KNOWN_SERVICES) {
      try {
        services.push(await server.getPrimaryService(uuid))
      } catch {
        /* not on this printer */
      }
    }
  }
  services.sort((a, b) => rank(a.uuid) - rank(b.uuid))
  for (const svc of services) {
    let chars
    try {
      chars = await svc.getCharacteristics()
    } catch {
      continue
    }
    for (const c of chars) {
      if (writable(c)) {
        found.push({
          serviceUuid: svc.uuid,
          charUuid: c.uuid,
          withResponse: Boolean(c.properties.write),
          withoutResponse: Boolean(c.properties.writeWithoutResponse),
          char: c,
        })
      }
    }
  }
  return found
}
const rank = (uuid) => {
  const i = KNOWN_SERVICES.indexOf(uuid)
  return i === -1 ? 99 : i
}

async function openChannel(device, preferred) {
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect()
  const channels = await listChannels(server)
  if (!channels.length) throw new Error('This printer has no channel we can print to. Try "Find connection".')
  const pick =
    (preferred && channels.find((c) => c.serviceUuid === preferred.serviceUuid && c.charUuid === preferred.charUuid)) ||
    channels[0]
  state.device = device
  state.server = server
  state.char = pick.char
  state.chunk = 180
  device.removeEventListener('gattserverdisconnected', onDisconnect)
  device.addEventListener('gattserverdisconnected', onDisconnect)
  emit()
  return { serviceUuid: pick.serviceUuid, charUuid: pick.charUuid, channels }
}

function onDisconnect() {
  state.char = null
  state.server = null
  emit()
}

// Pair (from a click) and connect. Returns the printer to remember.
export async function connectNew(preferred) {
  const device = await requestPrinter()
  const ch = await openChannel(device, preferred)
  return { id: device.id, name: device.name || 'Bluetooth printer', serviceUuid: ch.serviceUuid, charUuid: ch.charUuid }
}

// Reconnect to a remembered printer without the chooser. Needs a browser with
// navigator.bluetooth.getDevices (Chrome 85+ with the permissions backend).
export async function reconnect(saved) {
  if (status().connected) return true
  if (!saved?.id || !supported() || typeof navigator.bluetooth.getDevices !== 'function') return false
  const devices = await navigator.bluetooth.getDevices()
  const device = devices.find((d) => d.id === saved.id)
  if (!device) return false
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await openChannel(device, saved)
      return true
    } catch {
      await sleep(400 * (attempt + 1)) // printers often refuse the first connect after waking
    }
  }
  return false
}

export function disconnect() {
  try {
    state.device?.gatt?.disconnect()
  } catch {
    /* already gone */
  }
  state.char = null
  state.server = null
  emit()
}

async function writeChunk(char, bytes) {
  if (char.properties.write && typeof char.writeValueWithResponse === 'function') return char.writeValueWithResponse(bytes)
  if (char.properties.writeWithoutResponse && typeof char.writeValueWithoutResponse === 'function') {
    await char.writeValueWithoutResponse(bytes)
    return sleep(8) // no acknowledgement: pace ourselves so the buffer can drain
  }
  return char.writeValue(bytes)
}

async function sendBytes(bytes) {
  let offset = 0
  while (offset < bytes.length) {
    const char = state.char
    if (!char) throw new Error('The printer disconnected while printing.')
    const piece = bytes.subarray(offset, offset + state.chunk)
    try {
      await writeChunk(char, piece)
      offset += piece.length
    } catch (e) {
      // Many printers accept only 20-byte writes; retry this piece smaller.
      if (state.chunk > 20) {
        state.chunk = 20
        await sleep(50)
        continue
      }
      throw e
    }
  }
}

// parts: [{ bytes, pauseMs }] from buildJob. Writes are queued so two prints
// never interleave ("GATT operation already in progress").
export function send(parts) {
  const run = async () => {
    if (!status().connected) throw new Error('No Bluetooth printer connected.')
    for (const p of parts) {
      await sendBytes(p.bytes)
      if (p.pauseMs) await sleep(p.pauseMs)
    }
    // Stay connected: dropping the link straight away can cut off the end of
    // the job on printers that are still emptying their buffer.
    await sleep(200)
  }
  const job = state.busy.then(run, run)
  state.busy = job.catch(() => {})
  return job
}

// Send a short line to one channel, to see which one the printer listens on.
export async function tryChannel(channel, label) {
  const msg = new TextEncoder().encode(`\x1b@${label}\n\n\n`)
  const prev = state.char
  state.char = channel.char
  try {
    await sendBytes(msg)
  } finally {
    state.char = prev || channel.char
  }
}

// Use a channel found by the probe from now on.
export function useChannel(channel) {
  state.char = channel.char
  emit()
}

export const connectedServer = () => state.server
