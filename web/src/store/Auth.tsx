import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import type { Id } from '../types'

// Mock authentication. Will be replaced by ASP.NET Core Identity
// (POST /api/auth/login) — never ship hard-coded credentials.

const SESSION_KEY = 'life-maintenance:session'

// One login (email) per account; the account can hold several profiles.
// `seed` picks the starting data: the filled demo, or an empty account that
// must go through the Configure flow on first sign-in.
interface MockAccount {
  accountId: Id
  username: string
  password: string
  email: string
  seed: 'demo' | 'empty'
}

const MOCK_ACCOUNTS: MockAccount[] = [
  { accountId: 'a_kamesh', username: 'admin', password: 'admin', email: 'kamesh@example.com', seed: 'demo' },
  { accountId: 'a_new', username: 'new', password: 'new', email: 'new.user@example.com', seed: 'empty' },
]

export interface Session {
  accountId: Id
  username: string
  email: string
  seed: 'demo' | 'empty'
  signedInAt: string
}

interface Auth {
  session: Session | null
  login(username: string, password: string): boolean
  logout(): void
}

const AuthContext = createContext<Auth | null>(null)

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? (JSON.parse(raw) as Partial<Session>) : null
    // Sessions from before accounts existed have no accountId: sign in again.
    return parsed?.accountId ? (parsed as Session) : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(readSession)

  const login = useCallback(
    (username: string, password: string) => {
      const account = MOCK_ACCOUNTS.find((a) => a.username === username.trim().toLowerCase() && a.password === password)
      if (!account) return false
      const next: Session = {
        accountId: account.accountId,
        username: account.username,
        email: account.email,
        seed: account.seed,
        signedInAt: new Date().toISOString(),
      }
      localStorage.setItem(SESSION_KEY, JSON.stringify(next))
      setSession(next)
      return true
    },
    [],
  )

  const logout = useCallback(() => {
    localStorage.removeItem(SESSION_KEY)
    setSession(null)
  }, [])

  return <AuthContext.Provider value={{ session, login, logout }}>{children}</AuthContext.Provider>
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Sends signed-out visitors to /login, remembering where they were going. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const location = useLocation()
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return children
}
