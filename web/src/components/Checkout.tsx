import type { ReactNode } from 'react'
import { formatCurrency } from '../lib/format'
import { NAV_OFFSET } from '../lib/layout'
import Banner from './Banner'

const PAYMENT_METHODS = ['Cash', 'Card', 'UPI']

// The floating bar above the nav once something's in the cart -- shared by
// Billing (walk-in) and TableOrder (dine-in). Pinned at NAV_OFFSET rather
// than position:sticky, which only "stuck" once scrolled that far, so with
// a short list it floated mid-screen instead of above the nav.
export function CartBar({ itemCount, total, label, onClick }: { itemCount: number; total: number; label: string; onClick: () => void }) {
  return (
    <div className="fixed inset-x-0 z-10 mx-auto max-w-md px-4 animate-rise" style={{ bottom: NAV_OFFSET }}>
      <button
        onClick={onClick}
        className="flex w-full items-center justify-between gap-3 rounded-2xl bg-linear-to-r from-brand-600 via-brand-500 to-brand-400 px-4 py-3.5 text-[rgb(var(--accent-ink))] shadow-[0_12px_40px_-10px_rgb(var(--accent-500)/calc(0.8*var(--glow-k)))] active:scale-[0.99]"
      >
        <span className="flex items-center gap-2 text-sm font-semibold">
          <span className="num flex h-7 min-w-7 items-center justify-center rounded-lg bg-black/20 px-1.5 text-sm font-bold">{itemCount}</span>
          item{itemCount === 1 ? '' : 's'}
        </span>
        <span className="text-sm font-bold">
          {label} · <span className="num">{formatCurrency(total)}</span>
        </span>
      </button>
    </div>
  )
}

export interface CheckoutTotals {
  subtotal: number
  discount: number
  sgstRate: number
  cgstRate: number
  sgst: number
  cgst: number
  total: number
}

// Customer details, payment method, discount and the GST breakdown, as a
// bottom sheet. Owns no state: the screen using it keeps the cart and
// customer fields (TableOrder autosaves them).
export function CheckoutSheet(props: {
  title: string
  error: string | null
  busy: boolean
  customerName: string
  onCustomerName: (v: string) => void
  customerPhone: string
  onCustomerPhone: (v: string) => void
  paymentMethod: string
  onPaymentMethod: (v: string) => void
  discount: string
  onDiscount: (v: string) => void
  totals: CheckoutTotals
  onClose: () => void
  discardLabel: string
  onDiscard: () => void
  discardDisabled?: boolean
  submitLabel: string
  submittingLabel: string
  onSubmit: () => void
  submitDisabled: boolean
  footer?: ReactNode
}) {
  const t = props.totals
  return (
    <div className="sheet-backdrop" onClick={() => !props.busy && props.onClose()}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white">{props.title}</h3>
          <button
            onClick={props.onDiscard}
            disabled={props.busy || props.discardDisabled}
            className="rounded-full border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 disabled:opacity-40"
          >
            {props.discardLabel}
          </button>
        </div>
        {props.error && (
          <div className="mb-3">
            <Banner tone="error">{props.error}</Banner>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="field-label">
            <span>
              Customer name <span className="text-rose-400">*</span>
            </span>
            <input
              value={props.customerName}
              onChange={(e) => props.onCustomerName(e.target.value)}
              disabled={props.busy}
              autoComplete="off"
              className="field"
            />
          </label>
          <label className="field-label">
            WhatsApp number
            <input
              value={props.customerPhone}
              onChange={(e) => props.onCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              inputMode="numeric"
              maxLength={10}
              placeholder="10 digits"
              disabled={props.busy}
              className="field num"
            />
          </label>
        </div>

        <p className="field-label mt-4 mb-1.5">Payment</p>
        <div className="grid grid-cols-3 gap-2">
          {PAYMENT_METHODS.map((method) => (
            <button
              key={method}
              onClick={() => props.onPaymentMethod(method)}
              disabled={props.busy}
              className={`chip h-11 justify-center text-sm ${props.paymentMethod === method ? 'chip-active' : ''}`}
            >
              {method}
            </button>
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <label htmlFor="checkout-discount" className="text-sm font-medium text-slate-400">
            Discount (₹)
          </label>
          <input
            id="checkout-discount"
            type="number"
            inputMode="decimal"
            min={0}
            value={props.discount}
            onChange={(e) => props.onDiscount(e.target.value)}
            placeholder="0"
            disabled={props.busy}
            className="field num w-28 text-right"
          />
        </div>

        <div className="mt-4 space-y-1.5 rounded-2xl border border-white/[0.06] bg-ink-950/60 p-4 text-sm text-slate-400">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="num text-slate-200">{formatCurrency(t.subtotal)}</span>
          </div>
          {t.discount > 0 && (
            <div className="flex justify-between">
              <span>Discount</span>
              <span className="num text-emerald-300">−{formatCurrency(t.discount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>SGST ({t.sgstRate}%)</span>
            <span className="num text-slate-200">{formatCurrency(t.sgst)}</span>
          </div>
          <div className="flex justify-between">
            <span>CGST ({t.cgstRate}%)</span>
            <span className="num text-slate-200">{formatCurrency(t.cgst)}</span>
          </div>
          <div className="mt-2 flex items-baseline justify-between border-t border-dashed border-white/10 pt-3">
            <span className="font-semibold text-slate-200">Total</span>
            <span className="num text-gradient text-2xl font-extrabold">{formatCurrency(t.total)}</span>
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <button onClick={props.onClose} disabled={props.busy} className="btn-ghost flex-1">
            Back
          </button>
          <button onClick={props.onSubmit} disabled={props.submitDisabled} className="btn-primary flex-[2] text-base">
            {props.busy ? props.submittingLabel : `${props.submitLabel} · ${formatCurrency(t.total)}`}
          </button>
        </div>
        {props.footer}
      </div>
    </div>
  )
}
