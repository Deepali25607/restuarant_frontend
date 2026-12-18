import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { fetchPrinterProfiles } from '../api'
import { activeProfile, loadDevice } from './settings'
import { printBlocks, downloadPdf } from './print'

// Profiles are fetched once per page load and shared by every caller.
let cache = null
let inflight = null
const subscribers = new Set()

export function refreshPrinterProfiles() {
  inflight = fetchPrinterProfiles()
    .then((list) => {
      cache = list
      subscribers.forEach((fn) => fn(list))
      return list
    })
    .catch(() => cache || [])
    .finally(() => {
      inflight = null
    })
  return inflight
}

export function setPrinterProfilesCache(list) {
  cache = list
  subscribers.forEach((fn) => fn(list))
}

export function usePrinterProfiles() {
  const [profiles, setProfiles] = useState(cache)
  useEffect(() => {
    subscribers.add(setProfiles)
    if (!cache && !inflight) refreshPrinterProfiles()
    return () => subscribers.delete(setProfiles)
  }, [])
  return profiles
}

export function usePrinterDevice() {
  const [device, setDevice] = useState(loadDevice)
  useEffect(() => {
    const on = () => setDevice(loadDevice())
    window.addEventListener('printer-device-changed', on)
    window.addEventListener('storage', on)
    return () => {
      window.removeEventListener('printer-device-changed', on)
      window.removeEventListener('storage', on)
    }
  }, [])
  return device
}

// print(blocks, title): call it directly from a click handler, with no await
// before it, so a Bluetooth pairing prompt or iOS share sheet may open.
export function usePrinter() {
  const profiles = usePrinterProfiles()
  const device = usePrinterDevice()
  const profile = activeProfile(profiles, device)
  const print = useCallback(
    (blocks, title = 'Receipt') =>
      printBlocks(blocks, profile, { title, device }).then(
        (res) => {
          if (res.method === 'bluetooth' && res.job?.usedFormat === 'image' && profile.settings.format !== 'image') {
            toast.info('Printed as an image', { description: 'The bill has letters the printer font cannot show.' })
          }
          return res
        },
        (e) => {
          toast.error(e?.message || 'Printing failed', {
            duration: 12000,
            action: e?.canPdf === false ? undefined : { label: 'Download PDF', onClick: () => downloadPdf(blocks, profile.settings, title) },
          })
          return { error: e }
        },
      ),
    [profile, device],
  )
  return { print, profile, profiles, device }
}
