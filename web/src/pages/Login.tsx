import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { LogoMark } from '../components/icons'

function useOnlineStatus() {
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const goOnline = () => setOnline(true)
    const goOffline = () => setOnline(false)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [])
  return online
}

const FEATURES = ['GST bills', 'Table orders', 'WhatsApp receipts', 'Works offline']

export default function Login() {
  const { renderSignInButton, loginError, signingIn } = useAuth()
  const online = useOnlineStatus()

  return (
    // fixed + inset-0 anchors directly to the viewport's actual edges --
    // neither 100dvh nor a JS-measured window.innerHeight reliably covered
    // the full screen in this app's installed-on-iOS-home-screen mode,
    // leaving a gap at the bottom. See the same fix in App.tsx's Shell.
    // overflow-y-auto keeps the card reachable on short screens (or with
    // the keyboard up) instead of clipping it.
    <div className="app-backdrop fixed inset-0 overflow-y-auto">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-500/30 blur-[90px]" />
        <div className="absolute -bottom-32 -right-20 h-72 w-72 rounded-full bg-glow/10 blur-[90px]" />
      </div>

      <div className="relative mx-auto flex min-h-full w-full max-w-sm flex-col px-6 text-center">
        <div className="flex flex-1 flex-col items-center justify-center gap-7 py-10">
          <div className="flex flex-col items-center gap-4">
            <div className="relative">
              <div className="absolute inset-0 rounded-3xl bg-brand-500/50 blur-2xl" />
              <LogoMark className="relative h-20 w-20" />
            </div>
            <div>
              <h1 className="font-display text-4xl font-extrabold tracking-tight text-white">
                Quick<span className="text-gradient">Tab</span>
              </h1>
              <p className="mt-2 text-sm text-slate-400">Bills, tables, WhatsApp — sorted.</p>
            </div>
          </div>

          <div className="card w-full bg-ink-850/70 p-6 text-left shadow-[0_30px_80px_-30px_rgb(0_0_0/0.9)]">
            <p className="eyebrow">Staff sign-in</p>
            <p className="mt-2 text-sm text-slate-300">Use the Google account your manager added to the staff list.</p>

            {!online && (
              <p className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs font-medium text-amber-200">
                You're offline. Connect to the internet to sign in.
              </p>
            )}

            <div className="mt-5 flex min-h-11 items-center justify-center">
              {signingIn && (
                <div className="flex items-center gap-3 py-1">
                  <span className="spinner h-6 w-6" />
                  <p className="text-sm font-medium text-slate-300">Signing you in…</p>
                </div>
              )}
              {/* Google's button iframe is a light-scheme page; inside this
                  dark-scheme app the browser paints such an iframe on an
                  opaque white box. Matching its scheme keeps it transparent. */}
              <div
                className={signingIn ? 'hidden' : ''}
                style={{ colorScheme: 'light' }}
                ref={(el) => {
                  if (el) renderSignInButton(el)
                }}
              />
            </div>
            {loginError && (
              <p className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200">
                {loginError}
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {FEATURES.map((f) => (
              <span key={f} className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-slate-400">
                {f}
              </span>
            ))}
          </div>
        </div>

        <div className="pb-[max(env(safe-area-inset-bottom),1rem)] pt-2">
          <p className="leading-tight text-slate-400" style={{ fontFamily: "'Caveat', cursive" }}>
            <span className="block text-lg">Designed and Developed By</span>
            <span className="block text-2xl font-bold text-white">Mayank Kushwah</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-600">&copy; 2026</p>
        </div>
      </div>
    </div>
  )
}
