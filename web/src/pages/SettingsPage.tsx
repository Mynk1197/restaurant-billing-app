import { useEffect, useState } from 'react'
import { api, type Settings } from '../api/api'
import Banner from '../components/Banner'
import LoadError from '../components/LoadError'
import { cacheSettings } from '../hooks/useDishesAndSettings'
import { errorMessage } from '../lib/format'
import { IconMinus, IconPlus } from '../components/icons'

export default function SettingsPage() {
  const [form, setForm] = useState<Settings | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    api
      .getSettings()
      .then((s) => {
        if (!cancelled) setForm(s)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err, "Couldn't load settings."))
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  function update(fields: Partial<Settings>) {
    setForm((prev) => (prev ? { ...prev, ...fields } : prev))
    setSaved(false)
    setError(null)
  }

  async function handleSave() {
    if (!form) return
    if (!form.RestaurantName.trim() || !form.Address.trim() || !form.Phone.trim()) {
      setError('Restaurant name, address, and phone are all required.')
      return
    }
    if (form.Phone.length !== 10) {
      setError('Phone number must be exactly 10 digits.')
      return
    }
    if (form.SGSTRate.trim() === '' || form.CGSTRate.trim() === '') {
      setError('SGST and CGST rates are required (0 is fine, but they can’t be blank).')
      return
    }
    if (!form.TableCount.trim() || Number(form.TableCount) < 1) {
      setError('Number of tables must be at least 1.')
      return
    }
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      // Everything but NextBillNumber: this form was loaded a while ago, and
      // sending its copy of the bill counter back would rewind it.
      const { NextBillNumber: _ignored, ...editable } = form
      void _ignored
      const updated = await api.saveSettings(editable)
      setForm(updated)
      cacheSettings(updated)
      setSaved(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.')
    } finally {
      setSaving(false)
    }
  }

  if (!form) {
    return loadError ? (
      <div className="px-4 py-4">
        <LoadError
          message={loadError}
          onRetry={() => {
            setLoadError(null)
            setAttempt((n) => n + 1)
          }}
        />
      </div>
    ) : (
      <div className="flex flex-col gap-3 px-4 py-4">
        <div className="skeleton h-56" />
        <div className="skeleton h-32" />
        <div className="skeleton h-24" />
      </div>
    )
  }

  const sgst = Number(form.SGSTRate) || 0
  const cgst = Number(form.CGSTRate) || 0
  const tables = Number(form.TableCount) || 0

  return (
    <div className="flex flex-col gap-4 px-4 pt-4">
      {saved && <Banner tone="success">✓ Settings saved — your changes are live for the next bill.</Banner>}
      {error && <Banner tone="error">{error}</Banner>}

      <section className="card-pad">
        <h2 className="eyebrow mb-4">Restaurant details</h2>
        <p className="-mt-2 mb-4 text-xs text-slate-500">Printed at the top of every receipt.</p>
        <div className="flex flex-col gap-3">
          <label className="field-label">
            <span>
              Restaurant name <span className="text-rose-400">*</span>
            </span>
            <input value={form.RestaurantName} onChange={(e) => update({ RestaurantName: e.target.value })} disabled={saving} className="field" />
          </label>
          <label className="field-label">
            <span>
              Address <span className="text-rose-400">*</span>
            </span>
            <input value={form.Address} onChange={(e) => update({ Address: e.target.value })} disabled={saving} className="field" />
          </label>
          <label className="field-label">
            <span>
              Phone (10 digits) <span className="text-rose-400">*</span>
            </span>
            <input
              value={form.Phone}
              onChange={(e) => update({ Phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
              inputMode="numeric"
              maxLength={10}
              disabled={saving}
              className="field num"
            />
          </label>
        </div>
      </section>

      <section className="card-pad">
        <h2 className="eyebrow mb-4">GST rates</h2>
        <div className="grid grid-cols-2 gap-3">
          <label className="field-label">
            <span>
              SGST % <span className="text-rose-400">*</span>
            </span>
            <input type="number" inputMode="decimal" value={form.SGSTRate} onChange={(e) => update({ SGSTRate: e.target.value })} disabled={saving} className="field num" />
          </label>
          <label className="field-label">
            <span>
              CGST % <span className="text-rose-400">*</span>
            </span>
            <input type="number" inputMode="decimal" value={form.CGSTRate} onChange={(e) => update({ CGSTRate: e.target.value })} disabled={saving} className="field num" />
          </label>
        </div>
        <p className="mt-3 rounded-xl border border-white/[0.06] bg-ink-950/60 px-3 py-2 text-xs text-slate-400">
          A <span className="num text-slate-200">₹1,000</span> bill becomes{' '}
          <span className="num font-semibold text-brand-300">₹{(1000 * (1 + (sgst + cgst) / 100)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</span>{' '}
          with <span className="num">{sgst + cgst}%</span> GST.
        </p>
      </section>

      <section className="card-pad">
        <h2 className="eyebrow mb-4">Dine-in</h2>
        <label htmlFor="table-count" className="text-xs font-medium text-slate-400">
          Number of tables <span className="text-rose-400">*</span>
        </label>
        <div className="mt-1.5 flex items-center gap-2">
          <button
            onClick={() => update({ TableCount: String(Math.max(1, tables - 1)) })}
            disabled={saving || tables <= 1}
            aria-label="One table fewer"
            className="btn-icon"
          >
            <IconMinus className="h-4 w-4" />
          </button>
          <input
            id="table-count"
            type="number"
            inputMode="numeric"
            min={1}
            value={form.TableCount}
            onChange={(e) => update({ TableCount: e.target.value })}
            disabled={saving}
            className="field num w-24 text-center text-lg font-bold"
          />
          <button onClick={() => update({ TableCount: String(tables + 1) })} disabled={saving} aria-label="One more table" className="btn-icon">
            <IconPlus className="h-4 w-4" />
          </button>
        </div>
      </section>

      <div className="sticky bottom-0 -mx-4 bg-linear-to-t from-ink-950 via-ink-950/90 to-transparent px-4 pt-6 pb-2">
        <button onClick={handleSave} disabled={saving} className="btn-primary w-full text-base">
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </div>
    </div>
  )
}
