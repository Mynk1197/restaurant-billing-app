import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { LogoMark } from './icons'
import { pendingCount, QUEUE_CHANGED_EVENT } from '../db/sync'

// The screen's name next to the logo, so it's always clear where you are.
function titleFor(pathname: string): string {
  if (pathname === '/') return 'New Bill'
  if (pathname.startsWith('/tables/')) return `Table ${pathname.split('/')[2]}`
  if (pathname.startsWith('/tables')) return 'Tables'
  if (pathname.startsWith('/bill/')) return `Bill #${pathname.split('/')[2]}`
  if (pathname.startsWith('/menu')) return 'Menu'
  if (pathname.startsWith('/history')) return 'History'
  if (pathname.startsWith('/reports')) return 'Reports'
  if (pathname.startsWith('/settings')) return 'Settings'
  return 'QuickTab'
}

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  return online
}

export default function TopBar() {
  const { staff, signOut } = useAuth()
  const { pathname } = useLocation()
  const online = useOnline()
  const [menuOpen, setMenuOpen] = useState(false)
  const [pending, setPending] = useState(0)

  const initial = staff?.name?.trim()?.[0]?.toUpperCase() ?? '?'

  useEffect(() => {
    const refresh = () => {
      pendingCount().then(setPending)
    }
    refresh()
    // The queue only ever changes from a bill getting queued offline or
    // syncing back out -- QUEUE_CHANGED_EVENT covers both instantly. The
    // poll is just a safety net in case that event is ever missed.
    window.addEventListener(QUEUE_CHANGED_EVENT, refresh)
    window.addEventListener('online', refresh)
    const interval = setInterval(refresh, 5000)
    return () => {
      window.removeEventListener(QUEUE_CHANGED_EVENT, refresh)
      window.removeEventListener('online', refresh)
      clearInterval(interval)
    }
  }, [])

  return (
    // No safe-area-inset-top padding needed here -- the status bar style
    // isn't translucent, so iOS already reserves that space itself.
    <header className="relative z-20 flex items-center justify-between px-4 pt-3 pb-2">
      <div className="flex min-w-0 items-center gap-3">
        <LogoMark className="h-9 w-9 shrink-0 drop-shadow-[0_0_14px_rgb(var(--accent-500)/calc(0.55*var(--glow-k)))]" />
        <div className="min-w-0 leading-tight">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-500">QuickTab</p>
          <h1 className="font-display truncate text-lg font-bold text-white">{titleFor(pathname)}</h1>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {pending > 0 && (
          <span
            className="flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300"
            title={`${pending} bill${pending === 1 ? '' : 's'} saved offline, waiting to sync`}
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
            {pending} pending
          </span>
        )}
        <span
          className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-semibold ${
            online ? 'text-emerald-300' : 'border border-rose-400/30 bg-rose-400/10 text-rose-300'
          }`}
          title={online ? 'Online' : 'Offline -- bills are saved on this device and sync later'}
        >
          <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-400 shadow-[0_0_8px_rgb(52_211_153/0.9)]' : 'bg-rose-400'}`} />
          {online ? '' : 'Offline'}
        </span>
        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Account"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-linear-to-br from-brand-500 to-glow p-[2px]"
          >
            <span className="font-display flex h-full w-full items-center justify-center rounded-full bg-ink-900 text-sm font-bold text-brand-300">
              {initial}
            </span>
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
              <div className="card absolute right-0 z-20 mt-2 w-56 overflow-hidden bg-ink-850/95 shadow-2xl">
                <div className="border-b border-white/5 px-4 py-3">
                  <p className="truncate text-sm font-semibold text-white">{staff?.name}</p>
                  <p className="truncate text-xs text-slate-400">{staff?.email}</p>
                </div>
                <button
                  onClick={signOut}
                  className="flex w-full items-center gap-1 px-4 py-3 text-left text-sm font-semibold text-rose-300 hover:bg-rose-500/10"
                >
                  Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  )
}
