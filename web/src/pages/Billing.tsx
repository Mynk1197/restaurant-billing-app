import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/api'
import { db } from '../db/db'
import { notifyQueueChanged } from '../db/sync'
import { useDishesAndSettings } from '../hooks/useDishesAndSettings'
import Banner from '../components/Banner'
import DishGrid from '../components/DishGrid'
import { CartBar, CheckoutSheet } from '../components/Checkout'
import LoadError from '../components/LoadError'

export default function Billing() {
  const navigate = useNavigate()
  const { dishes, settings, loading, error: loadError, reload } = useDishesAndSettings()
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [cart, setCart] = useState<Record<string, number>>({})
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [discount, setDiscount] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Cash')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCheckout, setShowCheckout] = useState(false)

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

  function adjustQty(dishId: string, delta: number) {
    setCart((prev) => {
      const next = Math.max((prev[dishId] ?? 0) + delta, 0)
      return { ...prev, [dishId]: next }
    })
  }

  async function handleCreateBill() {
    if (!lineItems.length) {
      setError('Add at least one dish to the bill.')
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
    setSubmitting(true)
    setError(null)
    const payload = { customerName, customerPhone, items: lineItems, discount: discountNum, paymentMethod }
    try {
      const bill = await api.createBill(payload)
      resetCart()
      navigate(`/bill/${bill.billNo}`, { state: { bill, returnTo: '/' } })
    } catch (err) {
      if (!navigator.onLine) {
        await db.billQueue.add({ ...payload, createdAt: new Date().toISOString() })
        notifyQueueChanged()
        resetCart()
        setShowCheckout(false)
        setError('Offline: bill saved locally and will sync automatically once you\'re back online.')
      } else {
        setError(err instanceof Error ? err.message : 'Failed to create bill')
      }
    } finally {
      setSubmitting(false)
    }
  }

  function resetCart() {
    setCart({})
    setCustomerName('')
    setCustomerPhone('')
    setDiscount('')
    setPaymentMethod('Cash')
  }

  const itemCount = lineItems.reduce((sum, it) => sum + it.qty, 0)

  return (
    <div className={`flex flex-col gap-4 px-4 py-4 ${lineItems.length > 0 ? 'pb-28' : ''}`}>
      {error && !showCheckout && <Banner tone="error">{error}</Banner>}
      {loadError && <LoadError message={loadError} onRetry={reload} />}

      <DishGrid
        dishes={dishes}
        cart={cart}
        onAdjustQty={adjustQty}
        loading={loading}
        search={search}
        onSearchChange={setSearch}
        categoryFilter={categoryFilter}
        onCategoryFilterChange={setCategoryFilter}
      />

      {lineItems.length > 0 && !showCheckout && (
        <CartBar
          itemCount={itemCount}
          total={total}
          label="Review & Create Bill"
          onClick={() => {
            setError(null)
            setShowCheckout(true)
          }}
        />
      )}

      {showCheckout && (
        <CheckoutSheet
          title="Review Bill"
          error={error}
          busy={submitting}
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
          discardLabel="Discard Bill"
          onDiscard={() => {
            resetCart()
            setError(null)
            setShowCheckout(false)
          }}
          submitLabel="Create Bill"
          submittingLabel="Creating…"
          onSubmit={handleCreateBill}
          submitDisabled={submitting || !lineItems.length}
        />
      )}
    </div>
  )
}
