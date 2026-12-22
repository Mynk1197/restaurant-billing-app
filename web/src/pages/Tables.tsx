import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type Order } from '../api/api'
import { errorMessage, formatCurrency } from '../lib/format'
import LoadError from '../components/LoadError'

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

  return (
    <div className="px-4 py-4">
      {error && <LoadError message={error} onRetry={retry} />}

      {!grid && refreshing && (
        <div className="flex justify-center py-8">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-orange-200 border-t-orange-600" />
        </div>
      )}

      {grid && tableCount === 0 && (
        <p className="py-8 text-center text-sm text-gray-400">
          No tables configured yet. Set "Number of tables" in GST Settings.
        </p>
      )}

      {grid && tableCount > 0 && (
        <>
          {refreshing && <p className="mb-2 text-center text-[11px] text-gray-400">Updating…</p>}
          <div className="grid grid-cols-3 gap-3">
            {tableNumbers.map((tableNumber) => {
              const order = orderByTable.get(tableNumber)
              const occupied = !!order
              // Order.items (an in-progress draft) don't carry a computed
              // lineTotal the way a finalized Bill's items do -- only
              // price/qty are stored, so the running total is computed here.
              const total = order ? order.items.reduce((sum, it) => sum + it.price * it.qty, 0) : 0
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
                  className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-5 shadow-sm ${
                    occupied ? 'bg-orange-600 text-white' : 'bg-white text-gray-800'
                  }`}
                >
                  <span className="text-lg font-extrabold">Table {tableNumber}</span>
                  <span className={`text-[11px] font-semibold ${occupied ? 'text-orange-100' : 'text-gray-400'}`}>
                    {occupied ? 'Occupied' : 'Free'}
                  </span>
                  {occupied && <span className="text-xs font-bold">{formatCurrency(total)}</span>}
                </button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
