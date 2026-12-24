import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { apiAvailable, setProfileToken } from '../lib/api'
import { todayISO } from '../lib/dates'
import { ProfileScreens } from '../pages/Profiles'
import type { Id, ProfileRole } from '../types'
import { useAuth } from './Auth'
import { localProfiles, remoteProfiles, type Opened, type ProfileBackend } from './profiles'

// After sign-in, each person opens their own profile with its PIN. The choice is kept for this
// browser tab only (so closing the app locks it) and is forgotten after 5 minutes without use.

/** How long the app may sit unused (or in the background) before it asks for the PIN again. */
export const LOCK_AFTER_MS = 5 * 60_000

interface SavedProfile {
  profileId: Id
  role: ProfileRole
  /** Real logins: sent to the API with every request. */
  token?: string
  /** Last time someone used the app. */
  at: number
}

const sessionKey = (accountId: Id) => `life-maintenance:profile:${accountId}`

function readSaved(accountId: Id): SavedProfile | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(sessionKey(accountId)) ?? 'null') as SavedProfile | null
    return saved && Date.now() - saved.at < LOCK_AFTER_MS ? saved : null
  } catch {
    return null
  }
}

interface ProfileSession {
  profileId: Id
  role: ProfileRole
  isAdmin: boolean
  /** Real logins (synced through the API) or the demo sign-in (this browser only). */
  remote: boolean
  backend: ProfileBackend
  /** Back to the profile picker ("Switch profile", or when the server no longer accepts this profile). */
  lock(): void
}

const ProfileContext = createContext<ProfileSession | null>(null)

export function ProfileGate({ children }: { children: ReactNode }) {
  const { session, mode } = useAuth()
  const accountId = session!.accountId
  const remote = mode === 'supabase' && apiAvailable
  const backend = useMemo(
    () => (remote ? remoteProfiles : localProfiles({ accountId, email: session!.email, seed: session!.seed, today: todayISO() })),
    [remote, accountId, session],
  )

  const [open, setOpen] = useState<SavedProfile | null>(() => {
    const saved = readSaved(accountId)
    setProfileToken(saved?.token ?? null) // before the data store's first request
    return saved
  })

  const lock = useCallback(() => {
    sessionStorage.removeItem(sessionKey(accountId))
    setProfileToken(null)
    setOpen(null)
  }, [accountId])

  // The profile open before the picker showed (switching, or locked after 5 minutes).
  const last = useRef<string | null>(open?.profileId ?? null)
  useEffect(() => {
    if (open) last.current = open.profileId
  }, [open])
  const navigate = useNavigate()

  const opened = useCallback(
    (o: Opened, created?: boolean) => {
      // A new profile, or someone else's, starts on the dashboard. The same person coming back after the lock
      // (or opening from a notification) stays on the page they were on.
      if (created || (last.current && last.current !== o.profile.id)) navigate('/', { replace: true })
      const saved: SavedProfile = { profileId: o.profile.id, role: o.profile.role, token: o.token, at: Date.now() }
      sessionStorage.setItem(sessionKey(accountId), JSON.stringify(saved))
      setProfileToken(o.token ?? null)
      setOpen(saved)
    },
    [accountId, navigate],
  )

  // Lock after LOCK_AFTER_MS without use, or on coming back to the app after that long away.
  useEffect(() => {
    if (!open) return
    let last = Date.now()
    const save = () => sessionStorage.setItem(sessionKey(accountId), JSON.stringify({ ...open, at: last }))
    const touch = () => {
      const now = Date.now()
      if (now - last >= LOCK_AFTER_MS) return lock()
      if (now - last > 10_000) {
        last = now
        save()
      } else last = now
    }
    const check = () => {
      if (Date.now() - last >= LOCK_AFTER_MS) lock()
    }
    const onVisibility = () => (document.visibilityState === 'visible' ? check() : save())
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    const tick = window.setInterval(check, 15_000)
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch))
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(tick)
    }
  }, [open, accountId, lock])

  const value = useMemo<ProfileSession | null>(
    () => (open ? { profileId: open.profileId, role: open.role, isAdmin: open.role === 'admin', remote, backend, lock } : null),
    [open, remote, backend, lock],
  )

  if (!value) return <ProfileScreens backend={backend} remote={remote} onOpened={opened} />
  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}

export function useProfileSession(): ProfileSession {
  const ctx = useContext(ProfileContext)
  if (!ctx) throw new Error('useProfileSession must be used inside <ProfileGate>')
  return ctx
}
