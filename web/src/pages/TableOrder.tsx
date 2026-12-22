import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, type Order, type OrderPayload } from '../api/api'
import { useDishesAndSettings } from '../hooks/useDishesAndSettings'
import { errorMessage } from '../lib/format'
import { IconArrowLeft } from '../components/icons'
import Banner from '../components/Banner'
import DishGrid from '../components/DishGrid'
import { CartBar, CheckoutSheet } from '../components/Checkout'
import LoadError from '../components/LoadError'

const AUTOSAVE_DELAY_MS = 1200

function cartFromOrder(order: Order | null | undefined): Record<string, number> {
  const cart: Record<string, number> = {}
  order?.items.forEach((it) => {
    cart[it.dishId] = it.qty
  })
  return cart
}

// What the server already has for this table, in a comparable form --
// autosave skips a save when nothing differs from it (e.g. right after an
// existing order was restored onto the screen).
function snapshotKey(fields: { customerName: string; customerPhone: string; paymentMethod: string; discount: number; cart: Record<string, number> }) {
  const items = Object.entries(fields.cart)
    .filter(([, qty]) => qty > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
  return JSON.stringify([fields.customerName, fields.customerPhone, fields.paymentMethod, fields.discount, items])
}

function orderSnapshotKey(order: Order | null | undefined) {
  if (!order) return null
  return snapshotKey({
    customerName: order.customerName ?? '',
    customerPhone: order.customerPhone ? String(order.customerPhone) : '',
    paymentMethod: order.paymentMethod || 'Cash',
    discount: Number(order.discount) || 0,
    cart: cartFromOrder(order),
  })
}

export default function TableOrder() {
  const { tableNumber } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { dishes, settings, loading, error: menuError, reload: reloadMenu } = useDishesAndSettings()

  // The Tables grid passes this table's order along (null = free table)
  // when its own copy is fresh, so the screen opens instantly instead of
  // waiting a full round trip to fetch the same order again. undefined =
  // opened some other way (reload, link), so it's fetched below.
  // Captured once: the history entry's copy is cleared right after (below),
  // so it isn't reused if this screen is reached again with browser Back
  // after the order was finalized -- that would show a stale order.
  const [passedOrder] = useState(() => (location.state as { order?: Order | null } | null)?.order)
  const hasPassedOrder = passedOrder !== undefined

  useEffect(() => {
    if (hasPassedOrder) navigate(location.pathname, { replace: true, state: null })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [cart, setCart] = useState<Record<string, number>>(() => cartFromOrder(passedOrder))
  const [customerName, setCustomerName] = useState(passedOrder?.customerName ?? '')
  const [customerPhone, setCustomerPhone] = useState(passedOrder?.customerPhone ? String(passedOrder.customerPhone) : '')
  const [discount, setDiscount] = useState(passedOrder?.discount ? String(passedOrder.discount) : '')
  const [paymentMethod, setPaymentMethod] = useState(passedOrder?.paymentMethod || 'Cash')
  const [orderId, setOrderId] = useState<string | undefined>(passedOrder?.orderId)
  const [showCheckout, setShowCheckout] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savingLabel, setSavingLabel] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  // Guards against tapping Back multiple times while the flush save is
  // still in flight -- without this, each tap awaits its own
  // settleSaves() and then calls navigate(-1), so several navigate(-1)
  // calls end up queued and fire one after another once each resolves,
  // walking back through history further than the single tap intended.
  const leavingRef = useRef(false)

  // orderRestored gates both the dish grid (a tap made before an existing
  // order's items arrive would be overwritten when they do) and the
  // autosave effect (restoring an order shouldn't re-save it to itself).
  const [orderRestored, setOrderRestored] = useState(hasPassedOrder)
  const lastSavedKeyRef = useRef<string | null>(orderSnapshotKey(passedOrder))
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [restoreAttempt, setRestoreAttempt] = useState(0)

  useEffect(() => {
    if (!tableNumber || hasPassedOrder) return
    let cancelled = false
    ;(async () => {
      try {
        const existing = await api.getOrder({ tableNumber })
        if (cancelled) return
        lastSavedKeyRef.current = orderSnapshotKey(existing)
        if (existing) {
          setOrderId(existing.orderId)
          setCustomerName(existing.customerName)
          setCustomerPhone(existing.customerPhone ? String(existing.customerPhone) : '')
          setPaymentMethod(existing.paymentMethod || 'Cash')
          setDiscount(existing.discount ? String(existing.discount) : '')
          setCart(cartFromOrder(existing))
        }
        setRestoreError(null)
        setOrderRestored(true)
      } catch (err) {
        if (!cancelled) setRestoreError(errorMessage(err, "Couldn't load this table's order."))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [tableNumber, hasPassedOrder, restoreAttempt])

  const lineItems = useMemo(
    () =>
      dishes
        .filter((d) => cart[d.Id] > 0)
        .map((d) => ({ dishId: d.Id, name: d.Name, category: d.Category, price: Number(d.Price), qty: cart[d.Id] })),
    [dishes, cart],
  )

  const discountNum = Number(discount) || 0
  const subtotal = lineItems.reduce((sum, it) => sum + it.price * it.qty, 0)
  const sgstRate = Number(settings?.SGSTRate ?? 0)
  const cgstRate = Number(settings?.CGSTRate ?? 0)
  const taxable = Math.max(subtotal - discountNum, 0)
  const sgst = Math.round(((taxable * sgstRate) / 100) * 100) / 100
  const cgst = Math.round(((taxable * cgstRate) / 100) * 100) / 100
  const total = Math.round((taxable + sgst + cgst) * 100) / 100
  const itemCount = lineItems.reduce((sum, it) => sum + it.qty, 0)

  function adjustQty(dishId: string, delta: number) {
    setCart((prev) => {
      const next = Math.max((prev[dishId] ?? 0) + delta, 0)
      return { ...prev, [dishId]: next }
    })
  }

  function currentPayload(): OrderPayload {
    return {
      orderId,
      tableNumber: tableNumber!,
      customerName,
      customerPhone,
      paymentMethod,
      discount: discountNum,
      items: lineItems,
    }
  }

  // Auto-saves the draft as it changes, so another device sees a table's
  // current order and nothing is lost if staff navigate away mid-edit --
  // debounced so every single tap doesn't fire its own request. Only saves
  // once there's at least one item (or an order already exists), so just
  // opening a free table's screen doesn't create an empty ghost order.
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingSaveRef = useRef<null | (() => Promise<void>)>(null)
  const inFlightRef = useRef<Promise<void> | null>(null)

  useEffect(() => {
    if (loading || !orderRestored || !tableNumber) return
    if (!lineItems.length && !orderId) return
    const key = snapshotKey({ customerName, customerPhone, paymentMethod, discount: discountNum, cart })
    if (key === lastSavedKeyRef.current) return

    const payload = currentPayload()
    const doSave = async () => {
      pendingSaveRef.current = null
      setSavingLabel('saving')
      const run = (async () => {
        try {
          const result = await api.saveOrder(payload)
          lastSavedKeyRef.current = key
          setOrderId(result.orderId)
          setSavingLabel('saved')
        } catch {
          setSavingLabel('failed')
        }
      })()
      inFlightRef.current = run
      await run
      if (inFlightRef.current === run) inFlightRef.current = null
    }
    pendingSaveRef.current = doSave

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    saveTimeoutRef.current = setTimeout(doSave, AUTOSAVE_DELAY_MS)
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineItems, customerName, customerPhone, paymentMethod, discount, loading, orderRestored])

  // Stops a scheduled autosave and waits out one already on its way, so
  // nothing lands after this point -- e.g. a save arriving after finalize
  // or cancel would re-create the order row and show the table occupied.
  async function settleSaves({ runPending }: { runPending: boolean }) {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
      saveTimeoutRef.current = null
    }
    const pending = pendingSaveRef.current
    pendingSaveRef.current = null
    if (inFlightRef.current) await inFlightRef.current
    if (runPending && pending) await pending()
  }

  async function handleFinalize() {
    if (!lineItems.length) {
      setError('Add at least one dish before finalizing.')
      return
    }
    if (!customerName.trim()) {
      setError('Customer name is required.')
      return
    }
    if (customerPhone && customerPhone.length !== 10) {
      setError('WhatsApp number must be exactly 10 digits.')
      return
    }
    setFinalizing(true)
    setError(null)
    try {
      // finalizeOrder bills exactly what's on screen, so a pending edit
      // doesn't need saving first -- just make sure none lands afterwards.
      await settleSaves({ runPending: false })
      const bill = await api.finalizeOrder(currentPayload())
      navigate(`/bill/${bill.billNo}`, { state: { bill, returnTo: '/tables' } })
    } catch (err) {
      setError(errorMessage(err, 'Failed to finalize bill.'))
    } finally {
      setFinalizing(false)
    }
  }

  async function handleCancelOrder() {
    setCancelling(true)
    setError(null)
    try {
      await settleSaves({ runPending: false })
      if (orderId) await api.cancelOrder(orderId)
      navigate('/tables')
    } catch (err) {
      setError(errorMessage(err, 'Failed to cancel order.'))
    } finally {
      setCancelling(false)
    }
  }

  const statusChip =
    savingLabel === 'saving' ? (
      <span className="flex items-center gap-1.5 text-xs text-slate-400">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400" /> Saving…
      </span>
    ) : savingLabel === 'saved' ? (
      <span className="flex items-center gap-1.5 text-xs text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Saved
      </span>
    ) : savingLabel === 'failed' ? (
      <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Not saved
      </span>
    ) : null

  return (
    <div className={`flex flex-col gap-4 px-4 py-4 ${lineItems.length > 0 ? 'pb-28' : ''}`}>
      <div className="-mt-1 flex items-center justify-between">
        <button
          onClick={async () => {
            if (leavingRef.current) return
            leavingRef.current = true
            // Saves only if there's an edit not yet sent -- no extra round
            // trip when everything's already saved.
            await settleSaves({ runPending: true })
            navigate(-1)
          }}
          className="btn-ghost h-9 min-h-9 px-3 text-xs"
        >
          <IconArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="flex items-center gap-3">
          {statusChip}
          <span className="rounded-full border border-brand-500/40 bg-brand-500/10 px-3 py-1 text-xs font-bold text-brand-300">
            Table {tableNumber}
          </span>
        </div>
      </div>

      {error && !showCheckout && <Banner tone="error">{error}</Banner>}
      {menuError && <LoadError message={menuError} onRetry={reloadMenu} />}
      {restoreError && (
        <LoadError
          message={restoreError}
          onRetry={() => {
            setRestoreError(null)
            setRestoreAttempt((n) => n + 1)
          }}
        />
      )}

      {/* Gated on orderRestored too, not just dishes/settings loading --
          otherwise the grid was interactive before the existing order's
          items arrived, and a tap made in that window got silently
          overwritten once restore's setCart() replaced the whole cart. */}
      <DishGrid
        dishes={dishes}
        cart={cart}
        onAdjustQty={adjustQty}
        loading={loading || !orderRestored}
        search={search}
        onSearchChange={setSearch}
        categoryFilter={categoryFilter}
        onCategoryFilterChange={setCategoryFilter}
      />

      {lineItems.length > 0 && !showCheckout && (
        <CartBar
          itemCount={itemCount}
          total={total}
          label="Review & Finalize"
          onClick={() => {
            setError(null)
            setShowCheckout(true)
          }}
        />
      )}

      {orderId && lineItems.length === 0 && !showCheckout && (
        <button onClick={handleCancelOrder} disabled={cancelling} className="btn-danger w-full">
          {cancelling ? 'Cancelling…' : 'Cancel Order & Free Table'}
        </button>
      )}

      {showCheckout && (
        <CheckoutSheet
          title={`Finalize Table ${tableNumber}`}
          error={error}
          busy={finalizing}
          customerName={customerName}
          onCustomerName={(v) => {
            setCustomerName(v)
            setError(null)
          }}
          customerPhone={customerPhone}
          onCustomerPhone={(v) => {
            setCustomerPhone(v)
            setError(null)
          }}
          paymentMethod={paymentMethod}
          onPaymentMethod={setPaymentMethod}
          discount={discount}
          onDiscount={setDiscount}
          totals={{ subtotal, discount: Math.min(discountNum, subtotal), sgstRate, cgstRate, sgst, cgst, total }}
          onClose={() => {
            setError(null)
            setShowCheckout(false)
          }}
          discardLabel={cancelling ? 'Discarding…' : 'Discard Order'}
          onDiscard={handleCancelOrder}
          discardDisabled={cancelling}
          submitLabel="Finalize Bill"
          submittingLabel="Finalizing…"
          onSubmit={handleFinalize}
          submitDisabled={finalizing || !lineItems.length}
        />
      )}
    </div>
  )
}
