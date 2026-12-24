import {
  AlertTriangle,
  Bell,
  CalendarDays,
  FolderLock,
  Car,
  Cloud,
  CloudOff,
  LoaderCircle,
  ChevronsUpDown,
  History,
  House,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Wallet,
  Receipt,
  Repeat,
  Search,
  Settings as SettingsIcon,
  Smartphone,
  Users,
  X,
  HandCoins,
  type LucideIcon,
} from 'lucide-react'
import { SearchPalette } from './SearchPalette'
import { PageErrorBoundary } from './PageErrorBoundary'
import { useFollowAppearance } from '../store/appearance'
import { BrandMark, Wordmark } from './Brand'
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { dueItems, reminderItems } from '../lib/selectors'
import { newForMe, owingLines, readSettleSeen } from '../lib/settle'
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
  { to: '/settle-up', label: 'Settle up', icon: HandCoins },
  { to: '/vehicles', label: 'Vehicle Companion', icon: Car },
  { to: '/savings', label: 'Savings Commitments', icon: PiggyBank },
  { to: '/income', label: 'Income', icon: Wallet },
  { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  { to: '/documents', label: 'Documents', icon: FolderLock },
  { to: '/reminders', label: 'Reminders', icon: Bell },
  { to: '/activity', label: 'Activity', icon: History },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
]

function useAttentionCount() {
  const { data, today } = useStore()
  return useMemo(() => {
    const items = reminderItems(dueItems(data, today), data.reminderResolutions, today)
    return items.filter((i) => i.view === 'today' || i.view === 'overdue').length
  }, [data, today])
}

/** Settle up entries others recorded for this profile since it last opened the page. */
function useSettleNewCount() {
  const { raw } = useStore()
  const [seenAt, setSeenAt] = useState(() => readSettleSeen(raw.currentUserId))
  useEffect(() => {
    const update = () => setSeenAt(readSettleSeen(raw.currentUserId))
    update()
    window.addEventListener('settle-seen', update)
    window.addEventListener('storage', update)
    return () => {
      window.removeEventListener('settle-seen', update)
      window.removeEventListener('storage', update)
    }
  }, [raw.currentUserId])
  return useMemo(() => newForMe(owingLines(raw), raw.currentUserId, seenAt).length, [raw, seenAt])
}

/** Settle up needs someone to owe: hidden for a one-profile account. */
function useNav() {
  const { raw } = useStore()
  const members = raw.household?.members.filter((m) => m.status === 'active').length ?? 1
  return members > 1 ? nav : nav.filter((n) => n.to !== '/settle-up')
}

function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2.5 px-2">
      <BrandMark className="size-9 ring-1 ring-(--side-line)" />
      <span className="leading-tight">
        <span className="block text-base font-bold tracking-tight text-(--side-strong)">
          Klean<span className="text-(--side-accent)">Aspect</span>
        </span>
        <span className="block text-[11px] text-(--side-muted)">Responsibilities, sorted</span>
      </span>
    </Link>
  )
}

function UserSwitcher() {
  const { switchProfile, isAdmin } = useStore()
  const { logout } = useAuth()
  const user = useCurrentUser()
  const [open, setOpen] = useState(false)
  return (
    <div className="relative" data-tour="profile">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-(--side-hover)"
      >
        <Avatar userId={user.id} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-(--side-strong)">{user.name}</span>
          <span className="block truncate text-xs text-(--side-muted)">{isAdmin ? 'Admin' : 'Member'}</span>
        </span>
        <ChevronsUpDown className="size-4 text-(--side-muted)" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-full rounded-lg bg-white p-1 shadow-lg ring-1 ring-slate-200">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              switchProfile()
            }}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
          >
            <Users className="size-4 text-slate-400" />
            Switch profile
          </button>
          <p className="px-2 pb-1.5 pt-0.5 text-[11px] leading-snug text-slate-400">Locks this profile. Each person opens theirs with their own PIN.</p>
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

function Sidebar({ onNavigate, onSearch }: { onNavigate?: () => void; onSearch: () => void }) {
  const attention = useAttentionCount()
  const settleNew = useSettleNewCount()
  const items = useNav()
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <div className="keep-colors flex min-h-full flex-col border-r border-(--side-line) bg-(--side-bg) px-3 py-4">
      <Logo />
      <button
        type="button"
        data-tour="search"
        onClick={onSearch}
        className="mt-6 flex w-full items-center gap-2 rounded-lg bg-(--side-hover) px-2.5 py-2 text-left text-sm text-(--side-muted) ring-1 ring-inset ring-(--side-line) hover:bg-(--side-active) hover:text-(--side-text)"
      >
        <Search className="size-4" />
        <span className="flex-1">Search…</span>
        <kbd className="rounded border border-(--side-line) px-1.5 text-[10px]">{mac ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <nav data-tour="nav" className="mt-4 flex-1 space-y-0.5">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onNavigate}
            data-tour={item.to === '/reminders' ? 'reminders' : undefined}
            className={({ isActive }) =>
              cx(
                'group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                isActive ? 'bg-(--side-active) text-(--side-active-text) shadow-xs' : 'text-(--side-text) hover:bg-(--side-hover) hover:text-(--side-strong)',
              )
            }
          >
            <item.icon className="size-4.5 shrink-0 opacity-80" />
            <span className="flex-1">{item.label}</span>
            {item.to === '/reminders' && attention > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[11px] font-semibold text-white">{attention}</span>
            )}
            {item.to === '/settle-up' && settleNew > 0 && (
              <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold text-white" title="New entries for you">
                {settleNew}
              </span>
            )}
            {item.release && <span className="text-[10px] font-medium text-(--side-muted)" title={`Planned for release ${item.release.slice(1)}`}>{item.release}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-(--side-line) pt-3">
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
    synced: { icon: Cloud, text: 'All changes saved', tone: 'text-(--side-muted)' },
    saving: { icon: LoaderCircle, text: 'Saving…', tone: 'text-(--side-muted)' },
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
    <button type="button" onClick={sync.retry} title={sync.message ? `${sync.message} — tap to retry` : 'Sync now'} className={cx('mb-2 flex w-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-(--side-hover)', view.tone)}>
      <Icon className={cx('mt-px size-3.5 shrink-0', sync.status === 'saving' && 'animate-spin')} />
      <span>{view.text}</span>
    </button>
  )
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  useFollowAppearance()

  // Ctrl/⌘ K, or "/" outside a text box, opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
        e.preventDefault()
        setSearching(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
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
        <Sidebar onSearch={() => setSearching(true)} />
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 overscroll-none lg:hidden">
          <div className="absolute inset-0 touch-none bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto overscroll-contain shadow-xl">
            <button type="button" onClick={() => setMobileOpen(false)} className="absolute right-3 top-4 z-10 rounded-md p-1 text-(--side-text) hover:bg-(--side-hover)" aria-label="Close menu">
              <X className="size-5" />
            </button>
            <Sidebar onNavigate={() => setMobileOpen(false)} onSearch={() => (setMobileOpen(false), setSearching(true))} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <button type="button" data-tour="nav" onClick={() => setMobileOpen(true)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <span className="flex items-center gap-2 text-sm">
            <BrandMark className="size-6" />
            <Wordmark className="text-base" />
            <SyncBadge compact />
          </span>
          <span className="flex items-center">
            <button type="button" data-tour="search" onClick={() => setSearching(true)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Search">
              <Search className="size-5" />
            </button>
            <Link to="/reminders" data-tour="reminders" className="relative rounded-md p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Reminders">
              <Bell className="size-5" />
              {attention > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-rose-500" />}
            </Link>
          </span>
        </header>

        <main key={location.pathname} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <PageErrorBoundary key={location.pathname}>
            <Outlet />
          </PageErrorBoundary>
        </main>
        <SearchPalette open={searching} onClose={() => setSearching(false)} pages={nav} />
      </div>
    </div>
  )
}
