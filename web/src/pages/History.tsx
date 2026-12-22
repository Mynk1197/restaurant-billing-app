import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useNavigationType } from 'react-router-dom'
import { api, type Bill } from '../api/api'
import { addDays, errorMessage, formatCurrency, formatDateTime, todayStr } from '../lib/format'
import { IconSearch } from '../components/icons'
import Banner from '../components/Banner'
import LoadError from '../components/LoadError'

const MAX_RANGE_DAYS = 7

function daysBetween(from: string, to: string): number {
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((new Date(to + 'T00:00:00').getTime() - new Date(from + 'T00:00:00').getTime()) / msPerDay)
}

// Lives outside the component (module scope) rather than in state, so it can
// survive History unmounting when you navigate to a bill and remounting
// when you come back -- React Router doesn't keep this page's state across
// that on its own.
const savedFilters = {
  search: '',
  dateFrom: todayStr(),
  dateTo: todayStr(),
  showVoided: false,
}

export default function History() {
  const navigate = useNavigate()
  // useNavigationType tells us HOW this mount was reached: 'POP' is a
  // browser-back (e.g. the bill page's Back button, via navigate(-1)) --
  // that's the "coming back from viewing a bill" case filters should
  // survive. Anything else (a fresh 'PUSH', like tapping the History tab
  // in BottomNav from a different section) starts over at today, same as
  // an actual page reload.
  const navigationType = useNavigationType()
  const isReturningToPage = navigationType === 'POP'
  const [search, setSearch] = useState(isReturningToPage ? savedFilters.search : '')
  const [dateFrom, setDateFrom] = useState(isReturningToPage ? savedFilters.dateFrom : todayStr())
  const [dateTo, setDateTo] = useState(isReturningToPage ? savedFilters.dateTo : todayStr())
  const [bills, setBills] = useState<Bill[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [showVoided, setShowVoided] = useState(isReturningToPage ? savedFilters.showVoided : false)

  const rangeDays = daysBetween(dateFrom, dateTo)
  const rangeError =
    rangeDays < 0
      ? "'From' date must be before 'To' date."
      : rangeDays > MAX_RANGE_DAYS - 1
        ? `Date range can't be more than ${MAX_RANGE_DAYS} days.`
        : null

  useEffect(() => {
    savedFilters.search = search
    savedFilters.dateFrom = dateFrom
    savedFilters.dateTo = dateTo
    savedFilters.showVoided = showVoided
  }, [search, dateFrom, dateTo, showVoided])

  // Fetches only when the date range or the voided toggle changes. Search
  // filters the bills already loaded for that range, so typing is instant
  // instead of a ~2s round trip per keystroke.
  useEffect(() => {
    if (rangeError) {
      setBills([])
      setLoading(false)
      return
    }
    let cancelled = false
    const timeout = setTimeout(async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const results = await api.getBills(dateFrom, dateTo, showVoided)
        if (!cancelled) setBills(results)
      } catch (err) {
        if (!cancelled) {
          setBills([])
          setLoadError(errorMessage(err, "Couldn't load bills."))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timeout)
    }
  }, [dateFrom, dateTo, rangeError, showVoided, attempt])

  const visibleBills = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return bills
    return bills.filter((b) =>
      `${b.customerName} ${b.customerPhone} ${b.billNo}`.toLowerCase().includes(q),
    )
  }, [bills, search])

  const today = todayStr()
  const quickRanges = [
    { label: 'Today', from: today, to: today },
    { label: 'Yesterday', from: addDays(today, -1), to: addDays(today, -1) },
    { label: 'Last 7 days', from: addDays(today, -(MAX_RANGE_DAYS - 1)), to: today },
  ]
  const activeTotal = visibleBills.filter((b) => b.status !== 'Voided').reduce((sum, b) => sum + b.total, 0)

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      {/* Defaults to today so this doesn't load every bill ever created --
          widen the range to look further back, e.g. when searching for a
          customer whose last visit wasn't today. */}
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

      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, phone or bill #"
          className="field pl-10"
        />
      </div>

      <label className="flex items-center gap-2.5 text-sm font-medium text-slate-400">
        <input
          type="checkbox"
          checked={showVoided}
          onChange={(e) => setShowVoided(e.target.checked)}
          disabled={loading}
          className="h-5 w-5 rounded accent-brand-500"
        />
        Include voided bills
      </label>

      {loadError && (
        <LoadError
          message={loadError}
          onRetry={() => {
            setLoadError(null)
            setLoading(true)
            setAttempt((n) => n + 1)
          }}
        />
      )}

      {!rangeError && !loadError && (
        <div className="card-pad flex items-center justify-between">
          <div>
            <p className="eyebrow">Bills</p>
            <p className="mt-1 text-sm font-semibold text-slate-300">
              {loading ? 'Loading…' : `${visibleBills.length} bill${visibleBills.length === 1 ? '' : 's'}`}
            </p>
          </div>
          {!loading && visibleBills.length > 0 && (
            <p className="text-right">
              <span className="block text-[11px] text-slate-500">Total</span>
              <span className="num text-gradient text-xl font-bold">{formatCurrency(activeTotal)}</span>
            </p>
          )}
        </div>
      )}

      {loading && !rangeError && !loadError && (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
      )}

      {!loading && !rangeError && !loadError && visibleBills.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">No bills found.</p>
      )}

      {!loading && (
        <div className="flex flex-col gap-2">
          {visibleBills.map((bill) => {
            const voided = bill.status === 'Voided'
            return (
              <button
                key={bill.billNo}
                onClick={() => navigate(`/bill/${bill.billNo}`, { state: { bill } })}
                className={`card flex items-center gap-3 px-3.5 py-3 text-left transition active:scale-[0.99] ${voided ? 'opacity-60' : ''}`}
              >
                <span className="num flex h-11 min-w-11 items-center justify-center rounded-xl border border-white/10 bg-ink-900 px-2 text-sm font-bold text-brand-300">
                  #{bill.billNo}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-100">
                    {bill.customerName || 'Walk-in'}
                    {voided && (
                      <span className="ml-2 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">VOIDED</span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDateTime(bill.dateTime)}
                    {bill.tableNumber && ` · Table ${bill.tableNumber}`} · {bill.paymentMethod}
                  </p>
                </div>
                <p className={`num text-base font-bold ${voided ? 'text-slate-500 line-through' : 'text-white'}`}>
                  {formatCurrency(bill.total)}
                </p>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
