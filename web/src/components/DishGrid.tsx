import { useMemo } from 'react'
import type { Dish } from '../api/api'
import { formatCurrency } from '../lib/format'
import { CATEGORY_OPTIONS } from '../lib/categories'
import { IconMinus, IconPlus, IconSearch } from './icons'

function categoryOrder(c: string) {
  const i = CATEGORY_OPTIONS.indexOf(c)
  return i === -1 ? CATEGORY_OPTIONS.length : i
}

// Shared between Billing (walk-in orders) and TableOrder (dine-in) -- both
// need the same sticky Find Dish + category chips, category-grouped list
// sorted by the fixed CATEGORY_OPTIONS order, and qty steppers.
export default function DishGrid({
  dishes,
  cart,
  onAdjustQty,
  loading,
  search,
  onSearchChange,
  categoryFilter,
  onCategoryFilterChange,
}: {
  dishes: Dish[]
  cart: Record<string, number>
  onAdjustQty: (dishId: string, delta: number) => void
  loading: boolean
  search: string
  onSearchChange: (value: string) => void
  categoryFilter: string
  onCategoryFilterChange: (value: string) => void
}) {
  // Only categories that actually have dishes get a chip.
  const presentCategories = useMemo(
    () => Array.from(new Set(dishes.map((d) => d.Category))).sort((a, b) => categoryOrder(a) - categoryOrder(b)),
    [dishes],
  )

  const categories = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = dishes.filter((d) => {
      if (categoryFilter && d.Category !== categoryFilter) return false
      if (q && !d.Name.toLowerCase().includes(q)) return false
      return true
    })
    const groups = new Map<string, Dish[]>()
    filtered.forEach((d) => {
      const list = groups.get(d.Category) ?? []
      list.push(d)
      groups.set(d.Category, list)
    })
    return Array.from(groups.entries()).sort((a, b) => categoryOrder(a[0]) - categoryOrder(b[0]))
  }, [dishes, search, categoryFilter])

  return (
    <>
      <div className="sticky-bar -mt-4 flex flex-col gap-3">
        <div className="relative">
          <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Find Dish"
            disabled={loading}
            className="field pl-10"
          />
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none]">
          <button
            onClick={() => onCategoryFilterChange('')}
            disabled={loading}
            className={`chip ${categoryFilter === '' ? 'chip-active' : ''}`}
          >
            All
          </button>
          {presentCategories.map((c) => (
            <button
              key={c}
              onClick={() => onCategoryFilterChange(categoryFilter === c ? '' : c)}
              disabled={loading}
              className={`chip ${categoryFilter === c ? 'chip-active' : ''}`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-[68px]" />
          ))}
        </div>
      )}

      {!loading &&
        categories.map(([category, items]) => (
          <section key={category} className="flex flex-col gap-2">
            <h2 className="eyebrow">{category}</h2>
            {items.map((dish) => {
              const qty = cart[dish.Id] ?? 0
              return (
                <div
                  key={dish.Id}
                  className={`rounded-xl flex items-center justify-between gap-3 border px-4 py-3 transition ${
                    qty > 0
                      ? 'border-brand-500/45 bg-brand-500/[0.08] shadow-[0_0_24px_-12px_rgb(var(--accent-500)/calc(0.8*var(--glow-k)))]'
                      : 'border-white/[0.07] bg-white/[0.03]'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-slate-100">{dish.Name}</p>
                    <p className="num text-sm text-slate-400">{formatCurrency(Number(dish.Price))}</p>
                  </div>
                  {qty === 0 ? (
                    <button
                      onClick={() => onAdjustQty(dish.Id, 1)}
                      aria-label={`Add ${dish.Name}`}
                      className="btn h-10 min-h-10 shrink-0 border border-brand-500/40 bg-brand-500/10 px-4 text-brand-300"
                    >
                      <IconPlus className="h-4 w-4" /> Add
                    </button>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-ink-900/80 p-1">
                      <button
                        onClick={() => onAdjustQty(dish.Id, -1)}
                        aria-label={`One less ${dish.Name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 active:bg-white/10"
                      >
                        <IconMinus className="h-4 w-4" />
                      </button>
                      <span className="num w-7 text-center text-base font-bold text-white">{qty}</span>
                      <button
                        onClick={() => onAdjustQty(dish.Id, 1)}
                        aria-label={`One more ${dish.Name}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-linear-to-br from-brand-600 to-brand-400 text-[rgb(var(--accent-ink))] shadow-[0_4px_14px_-4px_rgb(var(--accent-500)/calc(0.8*var(--glow-k)))]"
                      >
                        <IconPlus className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </section>
        ))}

      {!loading && categories.length === 0 && (
        <p className="py-10 text-center text-sm text-slate-500">No dishes match. Add some in Menu.</p>
      )}
    </>
  )
}
