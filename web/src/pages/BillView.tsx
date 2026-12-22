import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, type Bill } from '../api/api'
import { errorMessage, formatCurrency, formatDateTime } from '../lib/format'
import { openWhatsAppChat, downloadBillPdf } from '../lib/receipt'
import { IconWhatsApp, IconDownload, IconCheck, IconArrowLeft } from '../components/icons'
import Banner from '../components/Banner'
import LoadError from '../components/LoadError'

export default function BillView() {
  const { billNo } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [bill, setBill] = useState<Bill | null>((location.state as { bill?: Bill } | null)?.bill ?? null)
  const [loading, setLoading] = useState(!bill)
  const [error, setError] = useState<string | null>(null)
  const [pdfSaved, setPdfSaved] = useState(false)
  const [chatOpened, setChatOpened] = useState(false)
  const [showVoidModal, setShowVoidModal] = useState(false)
  const [voidReason, setVoidReason] = useState('')
  const [voiding, setVoiding] = useState(false)
  // Editable independently of the stored bill -- staff may have skipped the
  // number at checkout, or need to fix a typo, without redoing the whole
  // bill. Only affects where this WhatsApp chat opens, not the saved record.
  const [phone, setPhone] = useState(bill?.customerPhone ? String(bill.customerPhone) : '')

  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  // Only when opened without the bill in hand (a reload, or a link) --
  // fetched directly by number.
  useEffect(() => {
    if (bill || !billNo) return
    let cancelled = false
    ;(async () => {
      try {
        const found = await api.getBill(billNo)
        if (cancelled) return
        setBill(found)
        setPhone(found?.customerPhone ? String(found.customerPhone) : '')
        setLoadError(null)
        setLoading(false)
      } catch (err) {
        if (!cancelled) setLoadError(errorMessage(err, "Couldn't load this bill."))
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billNo, loadAttempt])

  // Whoever navigated here can say where "done" should lead (Billing after
  // a walk-in bill, Tables after finalizing a table order) via this state --
  // that context is otherwise lost, since navigate(-1) after finalizing a
  // table order would go back to that specific table's now-deleted order
  // screen instead of the Tables grid. Falls back to plain browser-back
  // (e.g. opened from History) when nothing set it.
  const returnTo = (location.state as { returnTo?: string } | null)?.returnTo
  const returnLabel = returnTo === '/' ? 'Back to Billing' : returnTo === '/tables' ? 'Back to Tables' : 'Back'
  const goBack = () => (returnTo ? navigate(returnTo) : navigate(-1))

  const backButton = (
    <button onClick={goBack} className="btn-ghost mb-4 h-9 min-h-9 px-3 text-xs">
      <IconArrowLeft className="h-4 w-4" /> {returnLabel}
    </button>
  )

  if (loading) {
    return (
      <div className="px-4 py-4">
        {backButton}
        {loadError ? (
          <LoadError
            message={loadError}
            onRetry={() => {
              setLoadError(null)
              setLoadAttempt((n) => n + 1)
            }}
          />
        ) : (
          <div className="skeleton h-96" />
        )}
      </div>
    )
  }
  if (!bill) {
    return (
      <div className="px-4 py-4">
        {backButton}
        <p className="py-8 text-center text-sm text-slate-500">Bill not found.</p>
      </div>
    )
  }

  function handleDownload() {
    if (!bill) return
    setError(null)
    try {
      downloadBillPdf(bill)
      setPdfSaved(true)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? `Couldn't download: ${err.message}` : "Couldn't download the PDF.")
    }
  }

  async function handleVoidConfirm() {
    if (!bill || !voidReason.trim()) return
    setVoiding(true)
    setError(null)
    try {
      const result = await api.voidBill(bill.billNo, voidReason.trim())
      setBill({ ...bill, status: 'Voided', voidReason: result.voidReason, voidedAt: result.voidedAt })
      setShowVoidModal(false)
    } catch (err) {
      setError(err instanceof Error ? `Couldn't void: ${err.message}` : "Couldn't void the bill.")
    } finally {
      setVoiding(false)
    }
  }

  function handleOpenChat() {
    if (!bill) return
    setError(null)
    try {
      openWhatsAppChat({ ...bill, customerPhone: phone })
      setChatOpened(true)
    } catch (err) {
      console.error(err)
      setError(err instanceof Error ? `Couldn't open WhatsApp: ${err.message}` : "Couldn't open WhatsApp.")
    }
  }

  // Opening WhatsApp is a fire-and-forget window.open -- there's no way to
  // know whether the customer actually got the message, only that this app's
  // part of the job (opening the right chat) is done. Replacing the receipt
  // with this confirmation once that's happened, instead of just leaving the
  // same page showing when staff switch back from WhatsApp, gives them a
  // clear "done, next customer" action.
  if (chatOpened && bill) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-16 text-center animate-rise">
        <div className="relative mb-6">
          <div className="absolute inset-0 rounded-full bg-emerald-400/40 blur-2xl" />
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-emerald-300/40 bg-emerald-400/15 text-emerald-300">
            <IconCheck className="h-10 w-10" />
          </div>
        </div>
        <h2 className="font-display text-xl font-bold text-white">WhatsApp opened for Bill #{bill.billNo}</h2>
        <p className="mt-2 max-w-xs text-sm text-slate-400">
          Attach the downloaded PDF in that chat and send it, if you haven't already.
        </p>
        <button onClick={goBack} className="btn-primary mt-8 w-full max-w-xs text-base">
          {returnTo ? `Close · ${returnLabel}` : 'Close'}
        </button>
        <button onClick={() => setChatOpened(false)} className="mt-4 text-xs font-medium text-slate-500">
          View receipt again
        </button>
      </div>
    )
  }

  const isVoided = bill.status === 'Voided'
  const phoneReady = phone.length === 10

  return (
    <div className="px-4 py-4">
      {backButton}

      {isVoided && (
        <div className="mb-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <p className="font-display font-bold tracking-wide">VOIDED</p>
          <p className="mt-0.5 text-xs">Reason: {bill.voidReason}</p>
          {bill.voidedAt && <p className="text-xs text-rose-300/70">{formatDateTime(bill.voidedAt)}</p>}
        </div>
      )}

      {/* The receipt itself stays light, like the paper slip the customer
          gets -- easy to read out and to show across the counter. */}
      <div className={`relative ${isVoided ? 'opacity-50 grayscale' : ''}`}>
        <div className="rounded-t-2xl bg-[#fbfaf7] px-5 pt-6 pb-8 text-slate-700 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.9)]">
          <div className="text-center">
            <p className="font-display text-lg font-extrabold text-slate-900">{bill.restaurantName}</p>
            {bill.address && <p className="text-xs text-slate-500">{bill.address}</p>}
            {bill.phone && <p className="text-xs text-slate-500">{bill.phone}</p>}
          </div>

          <div className="my-4 flex justify-between border-t border-dashed border-slate-300 pt-3 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">
              Bill #{bill.billNo}
              {bill.tableNumber && ` · Table ${bill.tableNumber}`}
            </span>
            <span>{formatDateTime(bill.dateTime)}</span>
          </div>
          {bill.customerName && <p className="mb-2 text-xs text-slate-500">Customer: {bill.customerName}</p>}

          <div className="space-y-2 border-t border-dashed border-slate-300 py-3">
            {bill.items.map((item, i) => (
              <div key={i} className="flex justify-between gap-3 text-sm">
                <span className="text-slate-700">
                  {item.name} × {item.qty}
                </span>
                <span className="num text-slate-800">{formatCurrency(item.lineTotal)}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 border-t border-dashed border-slate-300 pt-3 text-sm text-slate-500">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="num">{formatCurrency(bill.subtotal)}</span>
            </div>
            {bill.discount > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span className="num">-{formatCurrency(bill.discount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>SGST</span>
              <span className="num">{formatCurrency(bill.sgst)}</span>
            </div>
            <div className="flex justify-between">
              <span>CGST</span>
              <span className="num">{formatCurrency(bill.cgst)}</span>
            </div>
            <div className="flex items-baseline justify-between border-t border-slate-300 pt-2.5">
              <span className="font-semibold text-slate-800">Total</span>
              <span className="num text-2xl font-extrabold text-slate-900">{formatCurrency(bill.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>Payment</span>
              <span className="font-semibold text-slate-700">{bill.paymentMethod}</span>
            </div>
          </div>
        </div>
        {/* torn-paper bottom edge */}
        <div
          className="h-3 w-full bg-[#fbfaf7]"
          style={{ maskImage: 'radial-gradient(circle at 8px 12px, transparent 6px, #000 6.5px)', maskSize: '16px 12px', WebkitMaskImage: 'radial-gradient(circle at 8px 12px, transparent 6px, #000 6.5px)', WebkitMaskSize: '16px 12px' }}
        />
      </div>

      {error && (
        <div className="mt-4">
          <Banner tone="error">{error}</Banner>
        </div>
      )}

      {!isVoided && (
        <>
          <div className="card-pad mt-5">
            <p className="eyebrow">Send to customer</p>
            <label className="field-label mt-3">
              WhatsApp number
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit number"
                className="field num"
              />
            </label>

            <div className="mt-4 flex flex-col gap-2">
              <button onClick={handleDownload} className={pdfSaved ? 'btn-ghost w-full' : 'btn-primary w-full'}>
                <StepDot n={1} done={pdfSaved} />
                <IconDownload className="h-4 w-4" />
                {pdfSaved ? 'PDF downloaded — tap again to re-download' : '1. Download Bill PDF'}
              </button>
              <button onClick={handleOpenChat} disabled={!phoneReady || !pdfSaved} className="btn-success w-full">
                <StepDot n={2} done={false} />
                <IconWhatsApp className="h-4 w-4" />
                2. Open WhatsApp Chat
              </button>
            </div>
            <p className="mt-3 text-center text-xs text-slate-500">
              {!phoneReady
                ? 'Enter a 10-digit WhatsApp number to enable sending.'
                : !pdfSaved
                  ? "Download the PDF first, then open the chat and attach it — WhatsApp can't auto-attach a file to a specific contact without its paid Business API."
                  : 'Now open the chat and attach the downloaded PDF from your Downloads.'}
            </p>
          </div>

          <button
            onClick={() => {
              setVoidReason('')
              setShowVoidModal(true)
            }}
            className="btn-danger mt-4 w-full"
          >
            Void Bill
          </button>
        </>
      )}

      {showVoidModal && (
        <div className="sheet-backdrop" onClick={() => !voiding && setShowVoidModal(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-bold text-white">Void Bill #{bill.billNo}</h3>
            <p className="mt-1 mb-4 text-sm text-slate-400">
              This keeps the bill for record-keeping but excludes it from Reports and History totals. This can't be undone.
            </p>
            <label className="field-label">
              <span>
                Reason <span className="text-rose-400">*</span>
              </span>
              <input
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                disabled={voiding}
                placeholder="e.g. wrong items, customer walked out"
                className="field"
              />
            </label>
            <div className="mt-5 flex gap-2">
              <button onClick={() => setShowVoidModal(false)} disabled={voiding} className="btn-ghost flex-1">
                Cancel
              </button>
              <button
                onClick={handleVoidConfirm}
                disabled={voiding || !voidReason.trim()}
                className="btn flex-1 bg-rose-600 text-white shadow-[0_8px_24px_-8px_rgb(225_29_72/0.7)]"
              >
                {voiding ? 'Voiding…' : 'Confirm Void'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function StepDot({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      aria-hidden
      className={`num flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
        done ? 'bg-emerald-400 text-ink-950' : 'bg-black/25 text-white'
      }`}
    >
      {done ? '✓' : n}
    </span>
  )
}
