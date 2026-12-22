import { useEffect, useMemo, useState } from 'react'
import { api, type Dish } from '../api/api'
import { errorMessage, formatCurrency } from '../lib/format'
import { cacheActiveDishes } from '../hooks/useDishesAndSettings'
import LoadError from '../components/LoadError'
import { IconPlus, IconEdit, IconSearch } from '../components/icons'
import Banner from '../components/Banner'
import { CATEGORY_OPTIONS } from '../lib/categories'

const emptyForm = { Id: '', Name: '', Category: '', Price: '', Active: 'Y' as 'Y' | 'N' }

export default function Menu() {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(emptyForm)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)
  // Errors from the inline Active toggle (the form has its own banner).
  const [listError, setListError] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setLoadError(null)
    try {
      const all = await api.getDishes(false)
      setDishes(all)
      cacheActiveDishes(all)
    } catch (err) {
      setLoadError(errorMessage(err, "Couldn't load the menu."))
    } finally {
      setLoading(false)
    }
  }

  // Puts the dish the server just saved into the list (and into the
  // Billing screen's offline copy) instead of re-fetching every dish --
  // one round trip per save instead of two.
  // (The list can't change underneath this: every control is disabled
  // while a save is in flight.)
  function applySaved(saved: Dish) {
    const next = dishes.some((d) => d.Id === saved.Id) ? dishes.map((d) => (d.Id === saved.Id ? saved : d)) : [...dishes, saved]
    setDishes(next)
    cacheActiveDishes(next)
  }

  useEffect(() => {
    load()
  }, [])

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
    // Sort by each category's position in the fixed CATEGORY_OPTIONS list
    // instead of Map insertion order, which otherwise followed whatever
    // order dishes happen to sit in on the sheet -- any category not in
    // that list (e.g. leftover free-text from before the dropdown) sorts
    // after all the known ones instead of disappearing.
    return Array.from(groups.entries()).sort((a, b) => {
      const ai = CATEGORY_OPTIONS.indexOf(a[0])
      const bi = CATEGORY_OPTIONS.indexOf(b[0])
      return (ai === -1 ? CATEGORY_OPTIONS.length : ai) - (bi === -1 ? CATEGORY_OPTIONS.length : bi)
    })
  }, [dishes, search, categoryFilter])

  function openEdit(dish: Dish) {
    setForm({ Id: dish.Id, Name: dish.Name, Category: dish.Category, Price: String(dish.Price), Active: dish.Active })
    setError(null)
    setShowForm(true)
  }

  function openNew() {
    setForm(emptyForm)
    setError(null)
    setShowForm(true)
  }

  async function handleSave() {
    if (!form.Name.trim() || !form.Category || !form.Price.trim()) {
      setError('Dish name, category, and price are all required.')
      return
    }
    const duplicate = dishes.some(
      (d) => d.Id !== form.Id && d.Name.trim().toLowerCase() === form.Name.trim().toLowerCase(),
    )
    if (duplicate) {
      setError('A dish with this name already exists.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      const result = await api.saveDish({
        Id: form.Id || undefined,
        Name: form.Name.trim(),
        Category: form.Category,
        Price: Number(form.Price),
        Active: form.Active,
      })
      applySaved(result.dish)
      setShowForm(false)
    } catch (err) {
      setError(errorMessage(err, "Couldn't save the dish."))
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(dish: Dish) {
    setSaving(true)
    setListError(null)
    try {
      const result = await api.saveDish({ Id: dish.Id, Active: dish.Active === 'Y' ? 'N' : 'Y' })
      applySaved(result.dish)
    } catch (err) {
      setListError(errorMessage(err, "Couldn't update the dish."))
    } finally {
      setSaving(false)
    }
  }

  const activeCount = dishes.filter((d) => d.Active === 'Y').length
  const presentCategories = CATEGORY_OPTIONS.filter((c) => dishes.some((d) => d.Category === c))

  return (
    <div className="px-4 py-4">
      {/* <main> is its own scroll region, fully separate from TopBar, so
          this only needs to clear its own top edge (top-0). */}
      <div className="sticky-bar -mt-4 mb-4 flex flex-col gap-3">
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find Dish"
              disabled={loading || saving}
              className="field pl-10"
            />
          </div>
          <button onClick={openNew} disabled={loading || saving} className="btn-primary shrink-0">
            <IconPlus className="h-4 w-4" /> Add Dish
          </button>
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">
          <button
            onClick={() => setCategoryFilter('')}
            disabled={loading || saving}
            className={`chip ${categoryFilter === '' ? 'chip-active' : ''}`}
          >
            All
          </button>
          {presentCategories.map((c) => (
            <button
              key={c}
              onClick={() => setCategoryFilter(categoryFilter === c ? '' : c)}
              disabled={loading || saving}
              className={`chip ${categoryFilter === c ? 'chip-active' : ''}`}
            >
              {c}
            </button>
          ))}
        </div>
        {!loading && dishes.length > 0 && (
          <p className="text-xs text-slate-500">
            <span className="num text-slate-300">{dishes.length}</span> dishes ·{' '}
            <span className="num text-emerald-300">{activeCount}</span> on the menu ·{' '}
            <span className="num text-slate-400">{dishes.length - activeCount}</span> hidden
          </p>
        )}
      </div>

      {loading && (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-16" />
          ))}
        </div>
      )}
      {loadError && <LoadError message={loadError} onRetry={load} />}
      {listError && (
        <div className="mb-3">
          <Banner tone="error">{listError}</Banner>
        </div>
      )}
      {!loading && !loadError && categories.length === 0 && <p className="py-8 text-center text-sm text-slate-500">No dishes match.</p>}

      <div className="flex flex-col gap-5">
        {categories.map(([category, items]) => (
          <section key={category} className="flex flex-col gap-2">
            <h2 className="eyebrow">{category}</h2>
            {items.map((dish) => {
              const active = dish.Active === 'Y'
              return (
                <div
                  key={dish.Id}
                  className={`rounded-xl flex items-center justify-between gap-3 border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 ${active ? '' : 'opacity-60'}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <button
                      onClick={() => openEdit(dish)}
                      disabled={saving}
                      aria-label={`Edit ${dish.Name}`}
                      className="btn-icon h-10 w-10 shrink-0"
                    >
                      <IconEdit className="h-4 w-4" />
                    </button>
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-slate-100">{dish.Name}</p>
                      <p className="num text-sm text-slate-400">
                        {formatCurrency(Number(dish.Price))}
                        {!active && <span className="ml-2 font-sans text-[11px] font-semibold text-slate-500">Hidden</span>}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => toggleActive(dish)}
                    disabled={saving}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40 ${
                      active ? 'border-emerald-300/40 bg-emerald-500/70 shadow-[0_0_14px_-2px_rgb(16_185_129/0.7)]' : 'border-white/10 bg-white/10'
                    }`}
                    aria-label={active ? 'Active — tap to deactivate' : 'Inactive — tap to activate'}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                        active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              )
            })}
          </section>
        ))}
      </div>

      {showForm && (
        <div className="sheet-backdrop" onClick={() => !saving && setShowForm(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display mb-4 text-lg font-bold text-white">{form.Id ? 'Edit Dish' : 'New Dish'}</h3>
            {error && (
              <div className="mb-3">
                <Banner tone="error">{error}</Banner>
              </div>
            )}
            <div className="flex flex-col gap-3">
              <label className="field-label">
                <span>
                  Dish name <span className="text-rose-400">*</span>
                </span>
                <input
                  value={form.Name}
                  onChange={(e) => setForm({ ...form, Name: e.target.value })}
                  disabled={saving}
                  className="field"
                />
              </label>
              <div className="grid grid-cols-[1fr_8rem] gap-3">
                <label className="field-label">
                  <span>
                    Category <span className="text-rose-400">*</span>
                  </span>
                  <select
                    value={form.Category}
                    onChange={(e) => setForm({ ...form, Category: e.target.value })}
                    disabled={saving}
                    className="field"
                  >
                    <option value="" disabled>
                      Select a category
                    </option>
                    {CATEGORY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  <span>
                    Price (₹) <span className="text-rose-400">*</span>
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={form.Price}
                    onChange={(e) => setForm({ ...form, Price: e.target.value })}
                    disabled={saving}
                    className="field num"
                  />
                </label>
              </div>
            </div>
            <div className="mt-5 flex gap-2">
              <button onClick={() => setShowForm(false)} disabled={saving} className="btn-ghost flex-1">
                Cancel
              </button>
              <button onClick={handleSave} disabled={saving} className="btn-primary flex-1">
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
