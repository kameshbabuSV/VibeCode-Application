import {
  AlertTriangle,
  Bell,
  Car,
  Cloud,
  CloudOff,
  LoaderCircle,
  ChevronsUpDown,
  House,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Receipt,
  Repeat,
  Settings as SettingsIcon,
  Smartphone,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { dueItems, reminderItems } from '../lib/selectors'
import { useCurrentUser, useStore } from '../store/AppStore'
import { useAuth } from '../store/Auth'
import { Avatar, cx } from './ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  release?: string
}

const nav: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/bills', label: 'Bills & Payments', icon: Receipt },
  { to: '/subscriptions', label: 'Subscription Tracker', icon: Repeat },
  { to: '/upi', label: 'UPI Payments', icon: Smartphone },
  { to: '/household', label: 'Household', icon: House },
  { to: '/vehicles', label: 'Vehicle Companion', icon: Car },
  { to: '/savings', label: 'Savings Commitments', icon: PiggyBank },
  { to: '/reminders', label: 'Reminders', icon: Bell },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

function useAttentionCount() {
  const { data, today } = useStore()
  return useMemo(() => {
    const items = reminderItems(dueItems(data, today), data.reminderResolutions, today)
    return items.filter((i) => i.view === 'today' || i.view === 'overdue').length
  }, [data, today])
}

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-2">
      <span className="flex size-8 items-center justify-center rounded-lg bg-brand-500/20 ring-1 ring-brand-400/30">
        <svg viewBox="0 0 32 32" className="size-5">
          <path d="M8 16.5l5 5L24 10.5" fill="none" stroke="#7cc4ff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold text-white">Life Maintenance</span>
        <span className="block text-[11px] text-slate-400">Responsibilities, sorted</span>
      </span>
    </Link>
  )
}

function UserSwitcher() {
  const { raw, switchUser } = useStore()
  const { logout } = useAuth()
  const user = useCurrentUser()
  const [open, setOpen] = useState(false)
  const candidates = raw.household
    ? raw.users.filter((u) => raw.household!.members.some((m) => m.userId === u.id && m.status === 'active'))
    : raw.users.filter((u) => u.id === user.id)
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-white/5"
      >
        <Avatar userId={user.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-white">{user.name}</span>
          <span className="block truncate text-xs text-slate-400">{user.email}</span>
        </span>
        <ChevronsUpDown className="size-4 text-slate-400" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-full rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200">
          <p className="px-2 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">Profiles on this login</p>
          {candidates.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => {
                switchUser(u.id)
                setOpen(false)
              }}
              className={cx('flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm', u.id === user.id ? 'bg-brand-50 text-brand-700' : 'text-slate-700 hover:bg-slate-50')}
            >
              <Avatar userId={u.id} size="sm" />
              {u.name}
            </button>
          ))}
          <p className="px-2 pb-1.5 pt-1 text-[11px] leading-snug text-slate-400">Switch profile to act as another member — e.g. when they record a payment.</p>
          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                logout()
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="size-4 text-slate-400" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const attention = useAttentionCount()
  return (
    <div className="flex min-h-full flex-col bg-navy-950 px-3 py-4">
      <Logo />
      <nav className="mt-8 flex-1 space-y-0.5">
        {nav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              cx(
                'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                isActive ? 'bg-white/10 text-white' : 'text-slate-300 hover:bg-white/5 hover:text-white',
              )
            }
          >
            <item.icon className="size-4.5 shrink-0 opacity-80" />
            <span className="flex-1">{item.label}</span>
            {item.to === '/reminders' && attention > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-semibold text-white">{attention}</span>
            )}
            {item.release && <span className="text-[10px] font-medium text-slate-500" title={`Planned for release ${item.release.slice(1)}`}>{item.release}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-white/10 pt-3">
        <SyncBadge />
        <UserSwitcher />
      </div>
    </div>
  )
}

/** Whether this device's changes have reached the server. Hidden for the demo sign-in (nothing syncs). */
function SyncBadge({ compact }: { compact?: boolean }) {
  const { sync } = useStore()
  if (sync.status === 'local' || (compact && sync.status === 'synced')) return null
  const view = {
    synced: { icon: Cloud, text: 'All changes saved', tone: 'text-slate-400' },
    saving: { icon: LoaderCircle, text: 'Saving…', tone: 'text-slate-400' },
    offline: { icon: CloudOff, text: 'Offline — changes will sync when you reconnect', tone: 'text-amber-400' },
    error: { icon: AlertTriangle, text: `Couldn't save: ${sync.message ?? 'unknown error'}. Tap to retry.`, tone: 'text-rose-400' },
  }[sync.status]
  const Icon = view.icon
  if (compact)
    return (
      <button type="button" onClick={sync.retry} title={view.text} aria-label={view.text} className={cx('rounded p-0.5', sync.status === 'error' ? 'text-rose-600' : sync.status === 'offline' ? 'text-amber-600' : 'text-slate-400')}>
        <Icon className={cx('size-4', sync.status === 'saving' && 'animate-spin')} />
      </button>
    )
  return (
    <button type="button" onClick={sync.retry} title="Sync now" className={cx('mb-2 flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-white/5', view.tone)}>
      <Icon className={cx('mt-px size-3.5 shrink-0', sync.status === 'saving' && 'animate-spin')} />
      <span>{view.text}</span>
    </button>
  )
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const attention = useAttentionCount()
  const location = useLocation()

  // While the mobile drawer is open, freeze the page behind it and let Escape close it.
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileOpen(false)
    document.addEventListener('keydown', onKey)
    const root = document.documentElement
    root.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      root.style.overflow = ''
      document.body.style.overflow = ''
    }
  }, [mobileOpen])

  return (
    <div className="min-h-full">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <Sidebar />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 overscroll-none lg:hidden">
          <div className="absolute inset-0 touch-none bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto overscroll-contain shadow-xl">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 z-10 rounded-md p-1 text-slate-300 hover:bg-white/10" aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button type="button" onClick={() => setMobileOpen(true)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <span className="flex items-center gap-2 text-sm font-semibold text-navy-900">
            Life Maintenance
            <SyncBadge compact />
          </span>
          <Link to="/reminders" className="relative rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Reminders">
            <Bell className="size-5" />
            {attention > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-rose-500" />}
          </Link>
        </header>

        <main key={location.pathname} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
