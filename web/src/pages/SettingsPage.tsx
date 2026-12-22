import { useEffect, useState } from 'react'
import { api, type Settings } from '../api/api'
import Banner from '../components/Banner'
import LoadError from '../components/LoadError'
import { cacheSettings } from '../hooks/useDishesAndSettings'
import { errorMessage } from '../lib/format'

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
      <p className="px-4 py-8 text-center text-sm text-gray-400">Loading…</p>
    )
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      {saved && <Banner tone="success">✓ Settings saved — your changes are live for the next bill.</Banner>}
      {error && <Banner tone="error">{error}</Banner>}

      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-400">Restaurant details</h2>
        <div className="flex flex-col gap-2">
          <label className="text-xs text-gray-500">
            Restaurant name <span className="text-rose-500">*</span>
            <input
              value={form.RestaurantName}
              onChange={(e) => update({ RestaurantName: e.target.value })}
              disabled={saving}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
            />
          </label>
          <label className="text-xs text-gray-500">
            Address <span className="text-rose-500">*</span>
            <input
              value={form.Address}
              onChange={(e) => update({ Address: e.target.value })}
              disabled={saving}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
            />
          </label>
          <label className="text-xs text-gray-500">
            Phone (10 digits) <span className="text-rose-500">*</span>
            <input
              value={form.Phone}
              onChange={(e) => update({ Phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
              inputMode="numeric"
              maxLength={10}
              disabled={saving}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
            />
          </label>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-400">GST rates</h2>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-gray-500">
            SGST % <span className="text-rose-500">*</span>
            <input
              type="number"
              value={form.SGSTRate}
              onChange={(e) => update({ SGSTRate: e.target.value })}
              disabled={saving}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
            />
          </label>
          <label className="text-xs text-gray-500">
            CGST % <span className="text-rose-500">*</span>
            <input
              type="number"
              value={form.CGSTRate}
              onChange={(e) => update({ CGSTRate: e.target.value })}
              disabled={saving}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
            />
          </label>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gray-400">Dine-in</h2>
        <label className="text-xs text-gray-500">
          Number of tables <span className="text-rose-500">*</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={form.TableCount}
            onChange={(e) => update({ TableCount: e.target.value })}
            disabled={saving}
            className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-800 disabled:bg-gray-50 disabled:text-gray-400"
          />
        </label>
      </div>

      <button
        onClick={handleSave}
        disabled={saving}
        className="w-full rounded-xl bg-orange-600 py-3 text-sm font-bold text-white disabled:opacity-40"
      >
        {saving ? 'Saving…' : 'Save Settings'}
      </button>
    </div>
  )
}
