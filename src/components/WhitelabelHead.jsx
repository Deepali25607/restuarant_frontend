import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { useOrgStore } from '../store/useOrgStore'
import { useAuthStore } from '../store/useAuthStore'
import { usePlatformStore } from '../store/usePlatformStore'

// Keeps the document <title> and favicon in sync with whichever org the
// current page is about. Both stores persist in localStorage and are shared
// by every tab, so the route decides which one applies:
//   • staff consoles (/admin, /kitchen, /cashier) → the signed-in user's org
//   • platform pages (/, /super-admin, /signup, /admin/login) → platform brand
//   • customer pages (everything else) → the restaurant being browsed
// Otherwise a customer page opened in a new tab would take the name of
// whichever restaurant's staff last signed in on this browser.
const STAFF_PREFIXES = ['/admin', '/kitchen', '/cashier']
const PLATFORM_PREFIXES = ['/super-admin', '/signup', '/admin/login']
const under = (path, prefixes) =>
  prefixes.some((p) => path === p || path.startsWith(`${p}/`))

function setFavicon(href) {
  let link = document.querySelector("link[rel='icon']")
  if (!link) {
    link = document.createElement('link')
    link.rel = 'icon'
    document.head.appendChild(link)
  }
  link.href = href
}

export default function WhitelabelHead() {
  const branding = useOrgStore((s) => s.branding)
  const userOrg = useAuthStore((s) => s.user?.organization)
  const platform = usePlatformStore((s) => s.platform)
  const { pathname } = useLocation()
  const active = pathname === '/' || under(pathname, PLATFORM_PREFIXES)
    ? platform
    : under(pathname, STAFF_PREFIXES)
      ? userOrg || platform
      : branding || platform

  useEffect(() => {
    const name = active?.name || platform?.name || 'OrderNow'
    document.title = name
    const logoUrl = active?.logoUrl || platform?.logoUrl
    if (logoUrl) setFavicon(logoUrl)
    else {
      // Curry-orange flame as a tiny SVG data-URI fallback. Kept inline so
      // the browser doesn't choke when no logo is configured anywhere.
      const colour = active?.themeColor || platform?.themeColor || '#ea580c'
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><circle cx='32' cy='32' r='30' fill='${encodeURIComponent(colour)}'/><text x='32' y='42' font-size='34' text-anchor='middle' fill='white' font-family='sans-serif' font-weight='bold'>🌶</text></svg>`
      setFavicon(`data:image/svg+xml,${svg}`)
    }
  }, [active?.name, active?.logoUrl, active?.themeColor, platform?.name, platform?.logoUrl, platform?.themeColor])

  return null
}
