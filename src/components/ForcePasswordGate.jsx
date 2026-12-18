import { useLocation } from 'react-router-dom'
import { useAuthStore } from '../store/useAuthStore'
import ChangePasswordModal from './ChangePasswordModal'

// Staff consoles where a signed-in account can be waiting on a new password.
const CONSOLE_PATHS = ['/admin', '/kitchen', '/cashier', '/super-admin']

// After an admin resets someone's password, that person's first sign-in lands
// here: a set-password prompt that can't be dismissed, on every console. The
// server refuses their other requests until it's done.
export default function ForcePasswordGate() {
  const { pathname } = useLocation()
  const pending = useAuthStore((s) => Boolean(s.token && s.user?.mustChangePassword))
  const onConsole = CONSOLE_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'))
  // The login page lives under /admin too; wait until they are signed in.
  if (!pending || !onConsole || pathname.startsWith('/admin/login')) return null
  return <ChangePasswordModal open forced />
}
