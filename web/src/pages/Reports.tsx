import { useEffect, useState } from 'react'
import { api, type Reports as ReportsData } from '../api/api'
import { addDays, errorMessage, formatCurrency, todayStr } from '../lib/format'
import Banner from '../components/Banner'
import LoadError from '../components/LoadError'

export default function Reports() {
  const [dateFrom, setDateFrom] = useState(todayStr())
  const [dateTo, setDateTo] = useState(todayStr())
  const [data, setData] = useState<ReportsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [showAllItems, setShowAllItems] = useState(false)

  const rangeError = dateFrom > dateTo ? "'From' date must be before 'To' date." : null

  useEffect(() => {
    if (rangeError) {
      setData(null)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    api
      .getReports(dateFrom, dateTo)
      .then((res) => {
        if (!cancelled) setData(res)
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null)
          setLoadError(errorMessage(err, "Couldn't load reports."))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [dateFrom, dateTo, rangeError, attempt])

  const today = todayStr()
  const quickRanges = [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { label: 'Last 7 days', from: addDays(today, -6), to: today },
    { label: 'This month', from: today.slice(0, 8) + '01', to: today },
  ]

  const methods = data ? Object.entries(data.byPaymentMethod).sort((a, b) => b[1] - a[1]) : []
  const methodMax = Math.max(1, ...methods.map(([, v]) => v))
  const items = data ? (showAllItems ? data.byItem : data.byItem.slice(0, 8)) : []
  const itemMax = Math.max(1, ...(data?.byItem ?? []).map((i) => i.amount))
  const avgBill = data && data.billCount > 0 ? data.totalSales / data.billCount : 0

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <div className="flex gap-2 overflow-x-auto [scrollbar-width:none]">
        {quickRanges.map((r) => (
          <button
            key={r.label}
            onClick={() => {
              setDateFrom(r.from)
              setDateTo(r.to)
            }}
            disabled={loading}
            className={`chip ${dateFrom === r.from && dateTo === r.to ? 'chip-active' : ''}`}
          >
            {r.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          disabled={loading}
          aria-label="From date"
          className="field flex-1"
        />
        <span className="text-xs text-slate-500">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          disabled={loading}
          aria-label="To date"
          className="field flex-1"
        />
      </div>

      {rangeError && <Banner tone="error">{rangeError}</Banner>}
      {loadError && (
        <LoadError
          message={loadError}
          onRetry={() => {
            setLoadError(null)
            setAttempt((n) => n + 1)
          }}
        />
      )}

      {!rangeError && loading && !data && (
        <div className="flex flex-col gap-3">
          <div className="skeleton h-32" />
          <div className="grid grid-cols-3 gap-3">
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
            <div className="skeleton h-20" />
          </div>
          <div className="skeleton h-40" />
        </div>
      )}

      {data && (
        <div className={`flex flex-col gap-4 transition ${loading ? 'opacity-50' : ''}`}>
          <div className="card relative overflow-hidden p-5">
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-brand-500/25 blur-3xl" />
            <p className="eyebrow">Total Sales</p>
            <p className="num text-gradient mt-2 text-4xl font-extrabold tracking-tight">{formatCurrency(data.totalSales)}</p>
            <p className="mt-1 text-xs text-slate-500">Voided bills are excluded.</p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Stat label="Bills" value={String(data.billCount)} />
            <Stat label="Avg bill" value={formatCurrency(avgBill)} />
            <Stat label="GST Collected" value={formatCurrency(data.gstCollected)} />
          </div>

          <div className="card-pad">
            <h2 className="eyebrow mb-3">Payment Method</h2>
            {methods.length === 0 && <p className="text-sm text-slate-500">No sales in range.</p>}
            <div className="flex flex-col gap-3">
              {methods.map(([method, amount]) => (
                <div key={method}>
                  <div className="mb-1.5 flex justify-between text-sm">
                    <span className="font-medium text-slate-300">{method}</span>
                    <span className="num font-semibold text-white">
                      {formatCurrency(amount)}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        {data.totalSales > 0 ? Math.round((amount / data.totalSales) * 100) : 0}%
                      </span>
                    </span>
                  </div>
                  <Bar fraction={amount / methodMax} />
                </div>
              ))}
            </div>
          </div>

          <div className="card-pad">
            <h2 className="eyebrow mb-3">Item-wise Sales</h2>
            {data.byItem.length === 0 && <p className="text-sm text-slate-500">No sales in range.</p>}
            <div className="flex flex-col gap-3">
              {items.map((item, i) => (
                <div key={item.name}>
                  <div className="mb-1.5 flex justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate text-slate-300">
                      <span className="num mr-2 text-xs text-slate-500">{i + 1}</span>
                      {item.name} × {item.qty}
                    </span>
                    <span className="num shrink-0 font-semibold text-white">{formatCurrency(item.amount)}</span>
                  </div>
                  <Bar fraction={item.amount / itemMax} subtle />
                </div>
              ))}
            </div>
            {data.byItem.length > 8 && (
              <button onClick={() => setShowAllItems((v) => !v)} className="btn-ghost mt-4 w-full text-xs">
                {showAllItems ? 'Show top 8' : `Show all ${data.byItem.length} items`}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-3 py-3">
      <p className="num truncate text-base font-bold text-white">{value}</p>
      <p className="mt-0.5 text-[11px] text-slate-500">{label}</p>
    </div>
  )
}

function Bar({ fraction, subtle }: { fraction: number; subtle?: boolean }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
      <div
        className={`h-full rounded-full ${subtle ? 'bg-linear-to-r from-brand-600/70 to-brand-400/70' : 'bg-linear-to-r from-brand-600 to-glow shadow-[0_0_10px_rgb(var(--accent-500)/calc(0.6*var(--glow-k)))]'}`}
        style={{ width: `${Math.max(2, Math.round(fraction * 100))}%` }}
      />
    </div>
  )
}
