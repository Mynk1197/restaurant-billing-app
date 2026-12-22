import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Order } from '../api/api'
import { errorMessage, formatCurrency } from '../lib/format'
import LoadError from '../components/LoadError'
import { IconRefresh } from '../components/icons'

// The grid from the last visit, kept at module scope so coming back to
// Tables (e.g. after finalizing one) shows it instantly while a fresh copy
// loads, instead of a blank spinner for a full round trip every time.
let lastGrid: { tableCount: number; orders: Order[] } | null = null

export default function Tables() {
  const navigate = useNavigate()
  const [grid, setGrid] = useState(lastGrid)
  const [refreshing, setRefreshing] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    api
      .getTables()
      .then((fresh) => {
        if (cancelled) return
        lastGrid = fresh
        setGrid(fresh)
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, "Couldn't load tables."))
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false)
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = () => {
    setError(null)
    setRefreshing(true)
    setAttempt((n) => n + 1)
  }

  const tableCount = grid?.tableCount ?? 0
  const orderByTable = new Map((grid?.orders ?? []).map((o) => [String(o.tableNumber), o]))
  const tableNumbers = Array.from({ length: tableCount }, (_, i) => String(i + 1))
  // Order.items (an in-progress draft) don't carry a computed lineTotal the
  // way a finalized Bill's items do -- only price/qty are stored, so running
  // totals are computed here (before tax).
  const orderTotal = (o: Order) => o.items.reduce((sum, it) => sum + it.price * it.qty, 0)
  const occupiedCount = tableNumbers.filter((n) => orderByTable.has(n)).length
  const runningTotal = tableNumbers.reduce((sum, n) => sum + (orderByTable.has(n) ? orderTotal(orderByTable.get(n)!) : 0), 0)

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      {error && <LoadError message={error} onRetry={retry} />}

      {!grid && refreshing && (
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="skeleton h-28" />
          ))}
        </div>
      )}

      {grid && tableCount === 0 && (
        <p className="py-8 text-center text-sm text-slate-500">
          No tables configured yet. Set "Number of tables" in Settings.
        </p>
      )}

      {grid && tableCount > 0 && (
        <>
          <div className="card-pad flex items-center justify-between">
            <div>
              <p className="eyebrow">Floor</p>
              <p className="mt-1 text-sm text-slate-300">
                <span className="num text-xl font-bold text-white">{occupiedCount}</span>
                <span className="text-slate-500"> / {tableCount}</span> tables in use
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-500">Running (before tax)</p>
              <p className="num text-gradient text-xl font-bold">{formatCurrency(runningTotal)}</p>
            </div>
            <button onClick={retry} disabled={refreshing} aria-label="Refresh tables" className="btn-icon ml-3 h-9 w-9">
              <IconRefresh className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-3">
            {tableNumbers.map((tableNumber) => {
              const order = orderByTable.get(tableNumber)
              const occupied = !!order
              const itemCount = order ? order.items.reduce((sum, it) => sum + it.qty, 0) : 0
              return (
                <button
                  key={tableNumber}
                  // Hands the table's order (or "no order") to the order
                  // screen only when this grid is freshly loaded, so it can
                  // open straight away instead of fetching the same order
                  // again. A grid still refreshing from a previous visit
                  // could be stale, so the order screen fetches for itself.
                  onClick={() =>
                    navigate(`/tables/${tableNumber}`, { state: refreshing ? undefined : { order: order ?? null } })
                  }
                  className={`relative flex h-28 flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border transition active:scale-[0.97] ${
                    occupied
                      ? 'border-brand-500/60 bg-linear-to-br from-brand-600/35 via-brand-500/15 to-transparent shadow-[0_0_30px_-10px_rgb(var(--accent-500)/calc(0.9*var(--glow-k)))]'
                      : 'border-white/[0.07] bg-white/[0.03]'
                  }`}
                >
                  <span
                    className={`absolute right-2.5 top-2.5 h-2 w-2 rounded-full ${
                      occupied ? 'bg-brand-400 shadow-[0_0_8px_rgb(var(--accent-400)/var(--glow-k))]' : 'bg-emerald-400/70'
                    }`}
                  />
                  <span aria-hidden className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">Table</span>
                  <span className="sr-only">Table {tableNumber}</span>
                  <span aria-hidden className="num -mt-1 text-3xl font-extrabold text-white">
                    {tableNumber}
                  </span>
                  {occupied ? (
                    <>
                      <span className="sr-only">Occupied</span>
                      <span className="num text-xs font-bold text-brand-200">{formatCurrency(orderTotal(order))}</span>
                      <span className="text-[10px] text-slate-400">
                        {itemCount} item{itemCount === 1 ? '' : 's'}
                        {order.updatedAt ? ` · ${minutesAgo(order.updatedAt)}` : ''}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] font-medium text-emerald-300/80">Free</span>
                  )}
                </button>
              )
            })}
          </div>
          {refreshing && <p className="text-center text-[11px] text-slate-500">Updating…</p>}
        </>
      )}
    </div>
  )
}

function minutesAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}
