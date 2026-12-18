import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Wallet,
  BadgeIndianRupee,
  CreditCard,
  QrCode,
  Banknote,
  Coins,
  CheckCircle2,
  Receipt,
  X,
  Split,
  LogOut,
  LayoutGrid,
  KeyRound,
  Flame,
  Printer,
  Zap,
  Sparkles,
  Phone,
  Clock,
  Loader2,
} from 'lucide-react'
import clsx from 'clsx'
import { toast } from 'sonner'
import { useAuthStore } from '../../store/useAuthStore'
import {
  fetchBillingTables,
  markOrderPaid,
  markOrderPayLater,
  setOrderTax,
  splitBill,
  paymentStatus,
  createRazorpayOrder,
  verifyRazorpayPayment,
  loyaltyLookup,
  fetchOrgBranding,
} from '../../lib/api'
import { openRazorpayCheckout } from '../../lib/razorpay'
import { getSocket } from '../../lib/socket'
import ThemeToggle from '../../components/ThemeToggle'
import ChangePasswordModal from '../../components/ChangePasswordModal'
import { PrinterSettingsDialog } from '../../components/admin/PrinterSettings'
import { usePrinter } from '../../lib/printer/usePrinter'
import { buildBill, buildKot, loadPrintImage } from '../../lib/printer/receipt'
import { PRINT_METHODS } from '../../lib/printer/settings'
import { locationLabel, locationNoun, orderLabel, formatMobile } from '../../lib/location'

export default function CashierPortal() {
  const { user, token, logout } = useAuthStore()
  const navigate = useNavigate()
  const [groups, setGroups] = useState([])
  const [active, setActive] = useState(null) // { tableNo, orders, total }
  const [paidToday, setPaidToday] = useState(0)
  const [error, setError] = useState('')
  const [rzpReady, setRzpReady] = useState(false)
  const [qrUrl, setQrUrl] = useState('')
  const [pwOpen, setPwOpen] = useState(false)
  const [printerOpen, setPrinterOpen] = useState(false)

  useEffect(() => {
    paymentStatus()
      .then((s) => setRzpReady(Boolean(s.configured)))
      .catch(() => {})
  }, [])

  // Pull the restaurant's payment QR (public branding) so we can print it on
  // receipts for customers who'd rather scan-and-pay at the table.
  useEffect(() => {
    const key = user?.organization?.slug || user?.organization?.id
    if (!key) return
    fetchOrgBranding(key)
      .then((b) => setQrUrl(b.paymentQrUrl || ''))
      .catch(() => {})
  }, [user])

  useEffect(() => {
    if (!token) return
    let alive = true
    const load = async () => {
      try {
        const data = await fetchBillingTables()
        if (alive) setGroups(data)
      } catch (e) {
        if (alive) setError(e?.response?.data?.message || e.message)
      }
    }
    load()

    const socket = getSocket()
    socket.emit('join:admin')
    const refresh = () => load()
    const onPaid = (order) => {
      setPaidToday((v) => v + (order.amounts?.total || 0))
      load()
    }
    const onClaim = (order) => {
      toast.info(`${locationLabel(order)} reports a QR payment`, {
        description: `${orderLabel(order)} · ₹${order.amounts?.total} — verify & confirm to settle`,
        duration: 10000,
      })
      load()
    }
    socket.on('order:new', refresh)
    socket.on('order:updated', refresh)
    socket.on('order:paid', onPaid)
    socket.on('order:paymentClaimed', onClaim)
    return () => {
      alive = false
      socket.off('order:new', refresh)
      socket.off('order:updated', refresh)
      socket.off('order:paid', onPaid)
      socket.off('order:paymentClaimed', onClaim)
    }
  }, [token])

  // Hooks must all run before the signed-out early return below, or React
  // throws "rendered fewer hooks than expected" when the user signs out.
  const sortedGroups = useMemo(
    () => [...groups].sort((a, b) => Number(a.tableNo) - Number(b.tableNo)),
    [groups],
  )

  if (!token || !user) {
    return <Navigate to="/admin/login" replace state={{ from: '/cashier' }} />
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 backdrop-blur-xl bg-cream/80 dark:bg-masala-900/70 border-b border-saffron-200/60 dark:border-masala-700/60">
        <div className="px-4 md:px-8 min-h-16 py-2 flex flex-wrap items-center justify-between gap-y-2">
          <div className="flex items-center gap-2">
            <div className="h-10 w-10 rounded-full bg-curry-gradient flex items-center justify-center shadow-warm">
              <Flame className="h-5 w-5 text-white" />
            </div>
            <div className="leading-tight">
              <div className="font-display text-lg text-masala-900">Cashier Desk</div>
              <div className="text-[10px] uppercase tracking-[0.25em] text-saffron-700">
                {user.name} · {user.role}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1 sm:gap-3">
            <div className="card !shadow-none !bg-cream px-3 py-1.5 flex items-center gap-2">
              <Coins className="h-4 w-4 text-emerald-700" />
              <div className="leading-tight">
                <div className="text-[10px] uppercase tracking-widest text-masala-600">
                  Drawer today
                </div>
                <div className="font-display text-base text-masala-900 leading-none">
                  ₹{paidToday.toLocaleString()}
                </div>
              </div>
            </div>
            <ThemeToggle />
            {(user.permissions || []).includes('dashboard.view') && (
              <button onClick={() => navigate('/admin')} className="btn-ghost !px-2.5 sm:!px-4" aria-label="Console">
                <LayoutGrid className="h-4 w-4" /> <span className="hidden sm:inline">Console</span>
              </button>
            )}
            <button onClick={() => setPrinterOpen(true)} className="btn-ghost !px-2.5 sm:!px-4" aria-label="Printer settings">
              <Printer className="h-4 w-4" /> <span className="hidden sm:inline">Printer</span>
            </button>
            <button onClick={() => setPwOpen(true)} className="btn-ghost !px-2.5 sm:!px-4" aria-label="Change password">
              <KeyRound className="h-4 w-4" /> <span className="hidden sm:inline">Password</span>
            </button>
            <button
              onClick={() => {
                logout()
                navigate('/admin/login')
              }}
              className="btn-ghost !px-2.5 sm:!px-4"
              aria-label="Logout"
            >
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="px-4 md:px-8 py-6">
        <div className="mb-4">
          <span className="eyebrow">
            <Wallet className="h-3.5 w-3.5" /> Open bills
          </span>
          <h1 className="section-heading mt-1">Tables awaiting payment</h1>
        </div>

        {error && (
          <div className="card p-3 text-chilli-700 mb-4">{error}</div>
        )}

        {sortedGroups.length === 0 ? (
          <div className="card p-10 text-center text-masala-700">
            No pending bills. The kitchen is humming smoothly. 🌶️
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {sortedGroups.map((g) => (
              <TableBillCard key={g.tableNo} group={g} onOpen={() => setActive(g)} />
            ))}
          </div>
        )}
      </main>

      <AnimatePresence>
        {active && (
          <BillModal
            group={active}
            rzpReady={rzpReady}
            qrUrl={qrUrl}
            onClose={() => setActive(null)}
            onPaid={(order) => {
              toast.success(`${locationLabel(order)} paid · ₹${order.amounts.total}`, {
                description: order.payment?.change > 0 ? `Give back ₹${order.payment.change} change` : undefined,
                duration: order.payment?.change > 0 ? 8000 : undefined,
              })
              setActive(null)
            }}
            onPayLater={(order) => {
              toast.success(`${locationLabel(order)} sent to kitchen · bill kept open (₹${order.amounts.total})`)
              setActive(null)
            }}
            onError={(msg) => toast.error(msg)}
          />
        )}
      </AnimatePresence>

      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
      <PrinterSettingsDialog open={printerOpen} onClose={() => setPrinterOpen(false)} />
    </div>
  )
}

function TableBillCard({ group, onOpen }) {
  const hasClaim = group.orders.some((o) => o.payment?.claimedAt && o.payment?.status !== 'paid')
  // Takeaway guests leave a mobile number at checkout so the desk can reach them.
  const contactPhone = group.orders.find((o) => o.contact?.phone)?.contact?.phone
  return (
    <motion.button
      layout
      onClick={onOpen}
      whileHover={{ y: -2 }}
      className={clsx(
        'card p-4 text-left flex flex-col gap-3 relative overflow-hidden',
        hasClaim && 'ring-2 ring-indigo-400',
      )}
    >
      <div className="absolute -top-10 -right-10 h-28 w-28 rounded-full bg-saffron-200/40 blur-2xl pointer-events-none" />
      <div className="relative flex items-start justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-widest text-masala-600">{locationNoun(group.serviceType)}</div>
          <div className="font-display text-3xl text-masala-900 leading-none">
            {locationLabel(group, { short: true })}
          </div>
          {contactPhone && (
            // Plain text: the whole card is a button, and a link can't nest in it.
            <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-saffron-700 dark:text-saffron-300">
              <Phone className="h-3 w-3" /> {formatMobile(contactPhone)}
            </span>
          )}
        </div>
        <span className="chip">
          {group.orders.length} order{group.orders.length > 1 ? 's' : ''}
        </span>
      </div>
      <div className="relative font-display text-2xl text-masala-900">
        ₹{group.total.toLocaleString()}
      </div>
      {hasClaim ? (
        <div className="relative inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-indigo-500" />
          </span>
          <QrCode className="h-3.5 w-3.5" /> QR payment reported · confirm →
        </div>
      ) : (
        <div className="relative text-xs text-saffron-700 font-semibold">
          Tap to settle →
        </div>
      )}
    </motion.button>
  )
}

function BillModal({ group: rawGroup, rzpReady, qrUrl, onClose, onPaid, onPayLater, onError }) {
  // Orders changed in this window (GST removed or added back), shown at once
  // until the list refreshes with the same data.
  const [updates, setUpdates] = useState({})
  const group = useMemo(() => {
    const orders = rawGroup.orders.map((o) => {
      const u = updates[o.id]
      return u && u.amounts?.taxWaived !== o.amounts?.taxWaived ? u : o
    })
    return { ...rawGroup, orders, total: orders.reduce((s, o) => s + (o.amounts?.total || 0), 0) }
  }, [rawGroup, updates])
  const [taxBusy, setTaxBusy] = useState(null)
  const toggleTax = async (o) => {
    setTaxBusy(o.id)
    try {
      const updated = await setOrderTax(o.id, Boolean(o.amounts?.taxWaived))
      setUpdates((m) => ({ ...m, [o.id]: updated }))
      toast.success(updated.amounts.taxWaived ? `GST removed · total now ₹${updated.amounts.total}` : `GST added back · total now ₹${updated.amounts.total}`)
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    } finally {
      setTaxBusy(null)
    }
  }
  // Restaurant name shown in the Razorpay checkout window.
  const orgName = useAuthStore((s) => s.user?.organization?.name)
  const [tip, setTip] = useState(0)
  const [splits, setSplits] = useState(null)
  // Per order: what the customer actually handed over, and whether a short
  // payment has been knowingly accepted.
  const [received, setReceived] = useState({})
  const [acceptShort, setAcceptShort] = useState({})
  // Printing goes through the device's printer settings (Bluetooth, print
  // dialog, share or PDF). The pay QR is loaded up front because a print must
  // start straight from the click.
  const { print, profile, device } = usePrinter()
  const org = useAuthStore((s) => s.user?.organization)
  const [printerOpen, setPrinterOpen] = useState(false)
  const [payQr, setPayQr] = useState(null)
  useEffect(() => {
    let live = true
    loadPrintImage(qrUrl).then((img) => live && setPayQr(img))
    return () => {
      live = false
    }
  }, [qrUrl])
  const billBlocks = (o) => {
    const c = cashState(o)
    return buildBill(o, org, { tip, payQr, cash: c.entered ? { received: c.amount, change: c.change } : undefined })
  }
  const [loyaltyPhone, setLoyaltyPhone] = useState('')
  const [loyaltyMember, setLoyaltyMember] = useState(null)

  // Pre-fill the phone from the first order if customer already gave it at the table.
  useEffect(() => {
    const existing = group.orders.find((o) => o.loyalty?.phone)?.loyalty?.phone
    if (existing) setLoyaltyPhone(existing)
  }, [group])

  const lookup = async () => {
    const digits = loyaltyPhone.replace(/\D+/g, '').slice(-10)
    if (digits.length !== 10) return onError('Enter a 10-digit number')
    try {
      const res = await loyaltyLookup(digits)
      setLoyaltyMember(res)
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    }
  }

  const doSplit = async (parts, orderId) => {
    try {
      const res = await splitBill(orderId, parts)
      setSplits({ orderId, ...res })
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    }
  }

  const pay = async (orderId, method) => {
    const order = group.orders.find((o) => o.id === orderId)
    const cash = cashState(order)
    if (cash.entered) {
      if (cash.short > 0 && !acceptShort[orderId]) {
        return onError(`Collect ₹${cash.short} more, or tick "Accept ₹${cash.short} short".`)
      }
      if (cash.change > 0 && method !== 'counter') {
        return onError('Only cash can be more than the bill. Add the extra as a tip instead.')
      }
    }
    try {
      const updated = await markOrderPaid(orderId, {
        method,
        tip,
        loyaltyPhone: loyaltyPhone ? loyaltyPhone.replace(/\D+/g, '').slice(-10) : undefined,
        ...(cash.entered ? { amountPaid: cash.amount, acceptShort: cash.short > 0 } : {}),
      })
      onPaid(updated)
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    }
  }

  // Defer payment: send the order to the kitchen now, leave the bill open.
  const sendToKitchen = async (orderId) => {
    try {
      const updated = await markOrderPayLater(orderId)
      onPayLater(updated)
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    }
  }

  const chargeOnline = async (orderId) => {
    try {
      if (tip > 0) await markOrderPaid(orderId, { tip }).catch(() => {})
      const rzpOrder = await createRazorpayOrder(orderId)
      const resp = await openRazorpayCheckout({
        keyId: rzpOrder.keyId,
        rzpOrder,
        name: orgName,
        description: `${locationLabel(group)}`,
        onDismiss: () => onError('Customer cancelled the payment'),
      })
      if (!resp) return
      const updated = await verifyRazorpayPayment(orderId, {
        razorpay_order_id: resp.razorpay_order_id,
        razorpay_payment_id: resp.razorpay_payment_id,
        razorpay_signature: resp.razorpay_signature,
      })
      onPaid(updated)
    } catch (e) {
      onError(e?.response?.data?.message || e.message)
    }
  }

  const grandTotal = group.total + tip

  // What's due on one order right now, and the change or shortfall against
  // the amount the cashier typed in.
  const cashState = (o) => {
    const due = (o?.amounts?.total || 0) + tip
    const raw = received[o?.id] ?? ''
    const entered = raw !== ''
    const amount = entered ? Math.max(0, Math.floor(Number(raw) || 0)) : due
    return { due, entered, amount, change: Math.max(0, amount - due), short: Math.max(0, due - amount) }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-masala-900/40 backdrop-blur-sm flex items-end md:items-center justify-center p-4"
    >
      <motion.div
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 30, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="card p-6 w-full max-w-xl max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between">
          <div>
            <span className="eyebrow">
              <Receipt className="h-3.5 w-3.5" /> Bill · {locationLabel(group)}
            </span>
            <h2 className="font-display text-2xl text-masala-900 mt-1">
              Settle the table
            </h2>
            {group.orders.find((o) => o.contact?.phone) && (
              <a
                href={`tel:+91${group.orders.find((o) => o.contact?.phone).contact.phone}`}
                className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-saffron-700 dark:text-saffron-300 hover:underline"
                title="Call the guest"
              >
                <Phone className="h-3.5 w-3.5" /> {formatMobile(group.orders.find((o) => o.contact?.phone).contact.phone)}
              </a>
            )}
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-saffron-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-masala-600 dark:text-saffron-200/80">
            <Printer className="h-3.5 w-3.5" /> {profile.name} · {PRINT_METHODS.find((m) => m.value === device.method)?.label}
          </span>
          <button onClick={() => setPrinterOpen(true)} className="rounded-full border border-saffron-200 dark:border-masala-600 px-3 py-1 font-semibold text-saffron-700 dark:text-saffron-300 hover:bg-saffron-100 dark:hover:bg-masala-700">
            Printer settings
          </button>
        </div>
        <PrinterSettingsDialog open={printerOpen} onClose={() => setPrinterOpen(false)} />

        {group.orders.map((o) => (
          <div key={o.id} className="mt-5 rounded-2xl border border-saffron-200 bg-white p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs text-masala-600">
                {orderLabel(o)} · {new Date(o.createdAt).toLocaleTimeString()}
              </div>
              <div className="flex items-center gap-2">
                {o.payment?.payLater && o.payment?.status !== 'paid' && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                    <Clock className="h-3 w-3" /> Pay later
                  </span>
                )}
                <PaymentMethodBadge method={o.payment?.method} />
                <div className="text-xs font-bold uppercase tracking-widest text-saffron-700">
                  {o.status}
                </div>
              </div>
            </div>
            <ul className="mt-3 space-y-1 text-sm">
              {o.items.map((it, i) => (
                <li key={i} className="flex justify-between">
                  <span>
                    {it.qty} × {it.name}
                    {it.instructions && (
                      <span className="ml-2 text-[10px] text-chilli-700">
                        ✎ {it.instructions}
                      </span>
                    )}
                  </span>
                  <span className="text-masala-700">₹{it.qty * it.price}</span>
                </li>
              ))}
            </ul>
            <div className="mt-3 pt-3 border-t border-saffron-100 text-sm space-y-1">
              <div className="flex justify-between text-masala-700">
                <span>Subtotal</span>
                <span>₹{o.amounts?.subtotal}</span>
              </div>
              <GstRow order={o} busy={taxBusy === o.id} onToggle={() => toggleTax(o)} />
              <div className="flex justify-between font-semibold text-masala-900">
                <span>Order total</span>
                <span>₹{o.amounts?.total}</span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => doSplit(2, o.id)} className="btn-secondary !py-1.5 !px-3 text-xs">
                <Split className="h-3.5 w-3.5" /> Split / 2
              </button>
              <button onClick={() => doSplit(3, o.id)} className="btn-secondary !py-1.5 !px-3 text-xs">
                <Split className="h-3.5 w-3.5" /> Split / 3
              </button>
              <button onClick={() => doSplit(4, o.id)} className="btn-secondary !py-1.5 !px-3 text-xs">
                <Split className="h-3.5 w-3.5" /> Split / 4
              </button>
            </div>

            {splits?.orderId === o.id && (
              <div className="mt-3 rounded-2xl bg-saffron-50 border border-saffron-200 px-3 py-2 text-sm">
                Each person pays{' '}
                <span className="font-display text-lg text-saffron-800">
                  ₹{splits.perPersonTotal}
                </span>{' '}
                ({splits.parts} ways)
              </div>
            )}

            {o.payment?.status === 'paid' ? (
              o.payment?.amountPaid != null && (
                <div className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Received ₹{o.payment.amountPaid}
                  {o.payment.change > 0 && <> · change given ₹{o.payment.change}</>}
                  {o.amounts?.discount > 0 && <> · discount ₹{o.amounts.discount}</>}
                </div>
              )
            ) : (
              <AmountReceived
                orderId={o.id}
                state={cashState(o)}
                value={received[o.id] ?? ''}
                onChange={(v) => setReceived((m) => ({ ...m, [o.id]: v }))}
                accepted={Boolean(acceptShort[o.id])}
                onAccept={(v) => setAcceptShort((m) => ({ ...m, [o.id]: v }))}
              />
            )}

            {o.payment?.claimedAt && o.payment?.status !== 'paid' && (
              <div className="mt-3 rounded-2xl border border-indigo-300 bg-indigo-50 px-3 py-2.5 flex items-center gap-2 text-sm text-indigo-800">
                <QrCode className="h-4 w-4 shrink-0" />
                <span>
                  Customer reported a <b>QR payment</b> at{' '}
                  {new Date(o.payment.claimedAt).toLocaleTimeString()}. Verify it landed,
                  then confirm with <b>Mark QR paid</b>.
                </span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {rzpReady && (
                <PayBtn icon={<Zap className="h-4 w-4" />} onClick={() => chargeOnline(o.id)}>
                  Charge via Razorpay
                </PayBtn>
              )}
              <button
                onClick={() => pay(o.id, 'qr')}
                className={clsx(
                  'btn-primary !py-2 !px-3 text-xs',
                  o.payment?.claimedAt && o.payment?.status !== 'paid' && 'ring-2 ring-indigo-400 ring-offset-1',
                )}
              >
                <QrCode className="h-4 w-4" />
                Mark QR paid
              </button>
              <PayBtn icon={<BadgeIndianRupee className="h-4 w-4" />} onClick={() => pay(o.id, 'upi')}>
                Mark UPI paid
              </PayBtn>
              <PayBtn icon={<CreditCard className="h-4 w-4" />} onClick={() => pay(o.id, 'card')}>
                Mark card paid
              </PayBtn>
              <PayBtn icon={<Wallet className="h-4 w-4" />} onClick={() => pay(o.id, 'counter')}>
                Mark cash paid
              </PayBtn>
              <button
                onClick={() => !o.payment?.payLater && sendToKitchen(o.id)}
                disabled={o.payment?.payLater}
                title={
                  o.payment?.payLater
                    ? 'Already sent to the kitchen — bill stays open until paid'
                    : 'Send to the kitchen now, settle the bill later'
                }
                className={clsx(
                  'inline-flex items-center gap-1.5 rounded-full border border-amber-300 !py-2 !px-3 text-xs font-semibold transition',
                  o.payment?.payLater
                    ? 'bg-amber-100 text-amber-700 cursor-default'
                    : 'bg-amber-50 text-amber-700 hover:bg-amber-100',
                )}
              >
                <Clock className="h-4 w-4" /> {o.payment?.payLater ? 'Sent to kitchen' : 'Pay Later'}
              </button>
              <button
                onClick={() => print(billBlocks(o), `Bill ${orderLabel(o)}`)}
                className="btn-ghost !py-2 !px-3"
              >
                <Printer className="h-4 w-4" /> Print
              </button>
              <button
                onClick={() => print(buildKot(o), `KOT ${orderLabel(o)}`)}
                className="btn-ghost !py-2 !px-3"
              >
                <Printer className="h-4 w-4" /> Print KOT
              </button>
            </div>
          </div>
        ))}

        <div className="mt-6 rounded-2xl border border-saffron-200 dark:border-masala-700 p-4 bg-saffron-50/60 dark:bg-masala-800/40">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-saffron-600" />
            Loyalty (optional)
          </div>
          <div className="mt-2 flex gap-2">
            <div
              className="flex items-center gap-2 flex-1 rounded-full border px-3 py-1.5"
              style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)' }}
            >
              <Phone className="h-4 w-4 opacity-60" />
              <input
                value={loyaltyPhone}
                onChange={(e) => setLoyaltyPhone(e.target.value)}
                placeholder="Mobile number"
                inputMode="numeric"
                maxLength={15}
                className="flex-1 bg-transparent outline-none text-sm py-1"
                style={{ color: 'var(--text)' }}
              />
            </div>
            <button onClick={lookup} className="btn-secondary !py-1.5 !px-3 text-xs">
              Check
            </button>
          </div>
          {loyaltyMember && (
            <div className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              {loyaltyMember.exists
                ? `${loyaltyMember.name || 'Member'} · ${loyaltyMember.points} points`
                : 'New member — points start accruing after this payment.'}
            </div>
          )}
        </div>

        <div className="mt-3 rounded-2xl border border-saffron-200 dark:border-masala-700 p-4 bg-cream/60 dark:bg-masala-800/40">
          <label className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold">Tip (optional)</span>
            <div className="inline-flex items-center gap-1">
              <span className="text-masala-700">₹</span>
              <input
                type="number"
                min="0"
                value={tip}
                onChange={(e) => setTip(Math.max(0, Number(e.target.value) || 0))}
                className="w-24 bg-white border border-saffron-200 rounded-xl px-2 py-1 outline-none text-right"
              />
            </div>
          </label>
          <div className="mt-3 flex items-center justify-between font-display text-xl text-masala-900">
            <span>Grand total</span>
            <span>₹{grandTotal.toLocaleString()}</span>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}

// The method the customer picked in the post-order popup (QR vs cash) so the
// cashier knows what to expect before confirming. Razorpay/UPI/card orders are
// settled inline, so we only surface the two self-service intents prominently.
function PaymentMethodBadge({ method }) {
  const map = {
    qr: { label: 'QR', icon: QrCode, cls: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
    counter: { label: 'Cash', icon: Banknote, cls: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    upi: { label: 'UPI', icon: BadgeIndianRupee, cls: 'bg-saffron-100 text-saffron-700 border-saffron-200' },
    card: { label: 'Card', icon: CreditCard, cls: 'bg-saffron-100 text-saffron-700 border-saffron-200' },
    razorpay: { label: 'Online', icon: Zap, cls: 'bg-saffron-100 text-saffron-700 border-saffron-200' },
  }
  const m = map[method]
  if (!m) return null
  const Icon = m.icon
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', m.cls)}>
      <Icon className="h-3 w-3" /> {m.label}
    </span>
  )
}

// Cash tendered: type it in or tap a note, see the change to hand back. A
// short payment must be ticked as accepted; it is recorded as a discount.
function AmountReceived({ orderId, state, value, onChange, accepted, onAccept }) {
  const { due, entered, change, short } = state
  const id = `recv-${orderId}`
  // Exact amount plus the next few round notes above it.
  const quick = [due]
  for (const step of [10, 50, 100, 500, 2000]) {
    const v = Math.ceil(due / step) * step
    if (v > due && !quick.includes(v)) quick.push(v)
    if (quick.length >= 4) break
  }
  return (
    <div className="mt-3 rounded-2xl border border-saffron-200 dark:border-masala-700 bg-saffron-50/50 dark:bg-masala-800/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-sm font-semibold mr-auto">Amount received</label>
        <div className="inline-flex items-center gap-1">
          <span className="text-masala-700 dark:text-saffron-200">₹</span>
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            placeholder={String(due)}
            value={value}
            onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))}
            aria-describedby={`${id}-result`}
            className="w-28 rounded-xl border px-2 py-1.5 outline-none text-right font-semibold"
            style={{ background: 'var(--input-bg)', borderColor: 'var(--input-border)', color: 'var(--text)' }}
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {quick.map((v, i) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(String(v))}
            className={clsx(
              'rounded-full border px-2.5 py-1 text-xs font-semibold transition',
              entered && Number(value) === v
                ? 'bg-saffron-500 border-saffron-500 text-white'
                : 'border-saffron-200 dark:border-masala-600 text-saffron-800 dark:text-saffron-200 hover:bg-saffron-100 dark:hover:bg-masala-700',
            )}
          >
            {i === 0 ? `Exact ₹${v}` : `₹${v}`}
          </button>
        ))}
        {entered && (
          <button type="button" onClick={() => onChange('')} className="text-xs underline px-1" style={{ color: 'var(--text-muted)' }}>
            Clear
          </button>
        )}
      </div>
      <div id={`${id}-result`} aria-live="polite" className="mt-2 text-sm">
        {!entered ? (
          <span style={{ color: 'var(--text-muted)' }}>Leave blank if the customer paid the exact amount.</span>
        ) : change > 0 ? (
          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
            Give back ₹{change} change <span className="font-normal opacity-80">(cash only)</span>
          </span>
        ) : short > 0 ? (
          <div className="space-y-1.5">
            <div className="font-semibold text-chilli-700 dark:text-chilli-300">Short by ₹{short}</div>
            <label className="flex items-start gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={accepted} onChange={(e) => onAccept(e.target.checked)} className="mt-0.5" />
              <span>Accept ₹{short} short. It is recorded as a discount on this bill.</span>
            </label>
          </div>
        ) : (
          <span className="font-semibold text-emerald-700 dark:text-emerald-300">Exact amount. No change due.</span>
        )}
      </div>
    </div>
  )
}

// GST line with an on/off switch, so the cashier can bill without GST.
function GstRow({ order, busy, onToggle }) {
  const a = order.amounts || {}
  const waived = Boolean(a.taxWaived)
  const paid = order.payment?.status === 'paid'
  const nothing = !waived && !(a.tax > 0)
  const disabled = busy || paid || nothing
  const label = useAuthStore((s) => s.user?.organization?.taxLabel) || 'GST'
  const title = paid ? 'This bill is paid, so GST can no longer change' : nothing ? `No ${label} on this bill` : waived ? `Add ${label} back` : `Remove ${label} from this bill`
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-masala-700 dark:text-saffron-200/80">
        <label className={clsx('inline-flex items-center gap-2', disabled ? 'cursor-not-allowed' : 'cursor-pointer')} title={title}>
          <span>{label}</span>
          <button
            type="button"
            role="switch"
            aria-checked={!waived}
            aria-label={`Include ${label}`}
            disabled={disabled}
            onClick={onToggle}
            className={clsx(
              'relative h-5 w-9 rounded-full transition disabled:opacity-40',
              waived ? 'bg-masala-300 dark:bg-masala-600' : 'bg-saffron-500',
            )}
          >
            <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', waived ? 'left-0.5' : 'left-[18px]')} />
          </button>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        </label>
        <span className={clsx(waived && 'line-through opacity-60')}>₹{waived ? a.waivedTax : a.tax}</span>
      </div>
      {waived && (
        <div className="mt-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">{label} removed from this bill</div>
      )}
    </div>
  )
}

function PayBtn({ icon, onClick, children }) {
  return (
    <button onClick={onClick} className="btn-primary !py-2 !px-3 text-xs">
      {icon}
      {children}
    </button>
  )
}
