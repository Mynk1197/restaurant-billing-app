import { NavLink } from 'react-router-dom'
import { IconBilling, IconMenuBook, IconGst, IconHistory, IconReports, IconTable } from './icons'

const tabs = [
  { to: '/', label: 'Billing', Icon: IconBilling },
  { to: '/tables', label: 'Tables', Icon: IconTable },
  { to: '/menu', label: 'Menu', Icon: IconMenuBook },
  { to: '/history', label: 'History', Icon: IconHistory },
  { to: '/reports', label: 'Reports', Icon: IconReports },
  { to: '/settings', label: 'Settings', Icon: IconGst },
]

// Keep in step with NAV_OFFSET in lib/layout.ts.
export default function BottomNav() {
  return (
    <nav className="relative z-20 px-3 pt-2 pb-[max(env(safe-area-inset-bottom),0.5rem)]">
      <div className="card flex h-16 items-stretch gap-0.5 bg-ink-850/80 p-1.5 shadow-[0_10px_40px_-10px_rgb(0_0_0/0.9)]">
        {tabs.map(({ to, label, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `relative flex flex-1 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold tracking-wide transition ${
                isActive ? 'bg-brand-500/12 text-brand-300' : 'text-slate-500 active:text-slate-300'
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <span className="absolute top-0 h-0.5 w-6 rounded-full bg-linear-to-r from-brand-500 to-glow shadow-[0_0_10px_rgb(var(--accent-500)/calc(0.9*var(--glow-k)))]" />
                )}
                <Icon className={`h-5 w-5 ${isActive ? 'drop-shadow-[0_0_6px_rgb(var(--accent-500)/calc(0.7*var(--glow-k)))]' : ''}`} />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
