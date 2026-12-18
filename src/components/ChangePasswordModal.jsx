import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { KeyRound, X, Eye, EyeOff, Loader2, LogOut } from 'lucide-react'
import clsx from 'clsx'
import { toast } from 'sonner'
import { changePassword } from '../lib/api'
import { useAuthStore } from '../store/useAuthStore'

// Self-service password change. Any signed-in staff member can update their own
// password by re-entering the current one. Shared across the admin console,
// cashier desk, and kitchen screen.
//
// `forced`: the account was given a temporary password by an admin. The
// dialog can't be dismissed (only signed out of), and the person has just
// signed in with the temporary password, so it isn't asked for again.
export default function ChangePasswordModal({ open, onClose, forced = false }) {
  const userName = useAuthStore((s) => s.user?.name)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const reset = () => {
    setCurrent('')
    setNext('')
    setConfirm('')
    setError('')
    setShow(false)
  }

  const close = () => {
    if (busy || forced) return
    reset()
    onClose()
  }

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (next.length < 6) {
      setError('New password must be at least 6 characters')
      return
    }
    if (next !== confirm) {
      setError('New passwords do not match')
      return
    }
    if (!forced && next === current) {
      setError('New password must be different from the current one')
      return
    }
    setBusy(true)
    try {
      const res = await changePassword(forced ? { newPassword: next } : { currentPassword: current, newPassword: next })
      // The server signs out every older session, this one included, and
      // returns a fresh token for this device.
      const auth = useAuthStore.getState()
      if (res?.token) auth.setAuth({ token: res.token, user: { ...auth.user, mustChangePassword: false } })
      toast.success(forced ? 'New password saved' : 'Password updated')
      reset()
      onClose?.()
      // Everything behind the prompt was refused until now: load it afresh.
      if (forced) setTimeout(() => window.location.reload(), 900)
    } catch (err) {
      setError(err?.response?.data?.message || err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}
          className="fixed inset-0 z-[60] bg-masala-900/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pw-title"
            className="card p-6 w-full max-w-sm"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <div className="h-9 w-9 rounded-full bg-curry-gradient flex items-center justify-center shadow-warm">
                  <KeyRound className="h-4 w-4 text-white" />
                </div>
                <h2 id="pw-title" className="font-display text-xl">{forced ? 'Set a new password' : 'Change password'}</h2>
              </div>
              {!forced && (
                <button onClick={close} aria-label="Close" className="p-2 rounded-full hover:bg-saffron-100 dark:hover:bg-masala-700">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            {forced && (
              <p className="mt-3 text-sm" style={{ color: 'var(--text-muted)' }}>
                {userName ? `Welcome, ${userName}. ` : ''}Your administrator reset your password. Choose a new one that only you know to continue.
              </p>
            )}

            <form onSubmit={submit} className="mt-5 space-y-3">
              {!forced && <Field label="Current password" value={current} onChange={setCurrent} show={show} autoFocus autoComplete="current-password" />}
              <Field label="New password" value={next} onChange={setNext} show={show} autoFocus={forced} autoComplete="new-password" hint="At least 6 characters" />
              <Field label="Confirm new password" value={confirm} onChange={setConfirm} show={show} autoComplete="new-password" />

              <label className="flex items-center gap-2 text-xs text-masala-600 dark:text-saffron-200/70 select-none cursor-pointer">
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="inline-flex items-center gap-1.5"
                >
                  {show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {show ? 'Hide' : 'Show'} passwords
                </button>
              </label>

              {error && (
                <div className="text-sm text-chilli-700 dark:text-chilli-300 bg-chilli-50 dark:bg-chilli-900/30 border border-chilli-200 dark:border-chilli-900 rounded-2xl px-3 py-2">
                  {error}
                </div>
              )}

              <button type="submit" disabled={busy} className="btn-primary w-full mt-1 disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                {busy ? 'Updating…' : forced ? 'Set password' : 'Update password'}
              </button>
              {forced && (
                <button
                  type="button"
                  onClick={() => useAuthStore.getState().logout()}
                  className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-semibold py-1.5"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out instead
                </button>
              )}
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function Field({ label, value, onChange, show, autoFocus, autoComplete = 'off', hint }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold uppercase tracking-widest text-masala-700 dark:text-saffron-200/80">
        {label}
      </span>
      <input
        type={show ? 'text' : 'password'}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        className={clsx(
          'mt-1 w-full rounded-2xl px-3 py-2 text-sm outline-none border focus:border-saffron-400',
        )}
        style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }}
      />
      {hint && <span className="mt-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
    </label>
  )
}
