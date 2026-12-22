import { useCallback, useEffect, useState } from 'react'
import { api, type Dish, type Settings } from '../api/api'
import { db } from '../db/db'
import { errorMessage } from '../lib/format'

// Replaces the local copy wholesale. bulkPut alone only ever added or
// updated rows, so a dish deactivated (or removed) on the sheet stayed in
// the cache as active and kept showing up in Billing until the next fresh
// fetch replaced the list on screen.
export async function cacheActiveDishes(dishes: Dish[]) {
  await db.transaction('rw', db.dishes, async () => {
    await db.dishes.clear()
    await db.dishes.bulkPut(dishes.filter((d) => d.Active === 'Y'))
  })
}

export async function cacheSettings(settings: Settings) {
  await db.settings.put({ key: 'settings', value: settings })
}

// Dishes and GST settings change rarely, so the cached copy from the last
// visit shows immediately and a fresh one is fetched (in one request) in
// the background. Only the very first load on a device waits on the
// network; if that fails, `error` says why and `reload` retries.
export function useDishesAndSettings() {
  const [dishes, setDishes] = useState<Dish[]>([])
  const [settings, setSettings] = useState<Settings | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false

    ;(async () => {
      const [cachedDishes, cachedSettings] = await Promise.all([
        db.dishes.where('Active').equals('Y').toArray(),
        db.settings.get('settings'),
      ])
      if (cancelled) return
      const hadCache = cachedDishes.length > 0 && !!cachedSettings
      if (hadCache) {
        setDishes(cachedDishes)
        setSettings(cachedSettings!.value)
        setLoading(false)
      }

      try {
        const fresh = await api.getMenuAndSettings()
        if (cancelled) return
        setDishes(fresh.dishes)
        setSettings(fresh.settings)
        setError(null)
        await Promise.all([cacheActiveDishes(fresh.dishes), cacheSettings(fresh.settings)])
      } catch (err) {
        // With a cached copy on screen, a failed refresh is fine to ignore
        // (e.g. offline); without one there's nothing to bill from.
        if (!cancelled && !hadCache) setError(errorMessage(err, "Couldn't load the menu."))
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [attempt])

  const reload = useCallback(() => {
    setError(null)
    setLoading(true)
    setAttempt((n) => n + 1)
  }, [])

  return { dishes, settings, loading, error, reload }
}
