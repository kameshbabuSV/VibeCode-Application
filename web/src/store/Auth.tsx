import type { Session as SupabaseSession, User as SupabaseUser } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { authMessage, supabase } from '../lib/supabase'
import { setProfileToken } from '../lib/api'
import type { Id } from '../types'

// Authentication. With Supabase configured (web/.env.local) sign-up, email codes,
// password resets and password changes all go through Supabase Auth; the C# API only
// checks the access token. Without it, a mock sign-in keeps the UI usable offline.

export interface Session {
  accountId: Id
  username: string
  email: string
  /** Starting data for a brand-new local store: the demo (mock sign-in only) or empty. */
  seed: 'demo' | 'empty'
  signedInAt: string
}

/** null = success; otherwise a message for the form. */
type Result = Promise<string | null>

interface Auth {
  mode: 'supabase' | 'mock'
  /** False until the saved Supabase session has been read on start-up. */
  ready: boolean
  session: Session | null
  /** Signed in with a verified email but no password yet (sign-up was interrupted). */
  needsPassword: boolean
  signIn(email: string, password: string): Result
  logout(): Promise<void>
  /** Sign-up step 1: email a code. */
  sendSignupCode(email: string): Result
  /** Sign-up step 2: check the code (signs the user in). */
  verifySignupCode(email: string, code: string): Result
  /** Sign-up step 3: create the password. */
  createPassword(password: string): Result
  /** Forgot password step 1. */
  sendResetCode(email: string): Result
  /** Forgot password step 2: check the code. */
  verifyResetCode(email: string, code: string): Result
  /** Forgot password step 3: set the new password, then sign out so the user signs in with it. */
  resetPassword(password: string): Result
  /** Settings: change password while signed in (current password re-checked, no email code). */
  changePassword(current: string, next: string): Result
  /** Re-checks the account password (e.g. before resetting a forgotten profile PIN). */
  confirmPassword(password: string): Result
}

const AuthContext = createContext<Auth | null>(null)

// ---- Mock accounts (offline UI work only) ----

const SESSION_KEY = 'life-maintenance:session'
const MOCK_ACCOUNTS = [
  { accountId: 'a_kamesh', username: 'admin', password: 'admin', email: 'kamesh@example.com', seed: 'demo' as const },
  { accountId: 'a_new', username: 'new', password: 'new', email: 'new.user@example.com', seed: 'empty' as const },
]

function readMockSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const parsed = raw ? (JSON.parse(raw) as Partial<Session>) : null
    return parsed?.accountId ? (parsed as Session) : null
  } catch {
    return null
  }
}

const noSupabase = async () => 'Sign-up and password reset need Supabase. Add its URL and key to web/.env.local.'

function toSession(s: SupabaseSession): Session {
  const email = s.user.email ?? ''
  return { accountId: s.user.id, username: email.split('@')[0], email, seed: 'empty', signedInAt: s.user.last_sign_in_at ?? new Date().toISOString() }
}

const hasPassword = (u: SupabaseUser | undefined) => !!u?.user_metadata?.password_set

/** Signing out closes the open profile too, so the next sign-in starts at the profile picker. */
function forgetOpenProfiles() {
  setProfileToken(null)
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const key = sessionStorage.key(i)
    if (key?.startsWith('life-maintenance:profile:')) sessionStorage.removeItem(key)
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const sb = supabase
  const [sbSession, setSbSession] = useState<SupabaseSession | null>(null)
  const [ready, setReady] = useState(!sb)
  const [mockSession, setMockSession] = useState<Session | null>(() => (sb ? null : readMockSession()))

  useEffect(() => {
    if (!sb) return
    sb.auth.getSession().then(({ data }) => {
      setSbSession(data.session)
      setReady(true)
    })
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') forgetOpenProfiles() // also when the session ends on its own
      setSbSession(session)
    })
    return () => data.subscription.unsubscribe()
  }, [sb])

  const signIn = useCallback(
    async (email: string, password: string): Result => {
      if (!sb) {
        const a = MOCK_ACCOUNTS.find((m) => m.username === email.trim().toLowerCase() && m.password === password)
        if (!a) return 'Username or password is incorrect.'
        const next: Session = { accountId: a.accountId, username: a.username, email: a.email, seed: a.seed, signedInAt: new Date().toISOString() }
        localStorage.setItem(SESSION_KEY, JSON.stringify(next))
        setMockSession(next)
        return null
      }
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password })
      return error ? authMessage(error) : null
    },
    [sb],
  )

  const logout = useCallback(async () => {
    forgetOpenProfiles()
    if (!sb) {
      localStorage.removeItem(SESSION_KEY)
      setMockSession(null)
      return
    }
    await sb.auth.signOut()
  }, [sb])

  const value = useMemo<Auth>(() => {
    if (!sb)
      return {
        mode: 'mock',
        ready,
        session: mockSession,
        needsPassword: false,
        signIn,
        logout,
        sendSignupCode: noSupabase,
        verifySignupCode: noSupabase,
        createPassword: noSupabase,
        sendResetCode: noSupabase,
        verifyResetCode: noSupabase,
        resetPassword: noSupabase,
        changePassword: noSupabase,
        async confirmPassword(password) {
          const a = MOCK_ACCOUNTS.find((m) => m.accountId === mockSession?.accountId)
          return a && a.password === password ? null : 'That password is incorrect.'
        },
      }
    return {
      mode: 'supabase',
      ready,
      session: sbSession ? toSession(sbSession) : null,
      needsPassword: !!sbSession && !hasPassword(sbSession.user),
      signIn,
      logout,
      async sendSignupCode(email) {
        const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true } })
        return error ? authMessage(error) : null
      },
      async verifySignupCode(email, code) {
        const { data, error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' })
        if (error) return authMessage(error)
        if (hasPassword(data.user ?? undefined)) {
          // The email already has a finished account: send them to sign in instead.
          await sb.auth.signOut()
          return 'This email already has an account. Sign in, or use "Forgot password".'
        }
        return null
      },
      async createPassword(password) {
        const { error } = await sb.auth.updateUser({ password, data: { password_set: true } })
        return error ? authMessage(error) : null
      },
      async sendResetCode(email) {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim())
        return error ? authMessage(error) : null
      },
      async verifyResetCode(email, code) {
        const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'recovery' })
        return error ? authMessage(error) : null
      },
      async resetPassword(password) {
        const { error } = await sb.auth.updateUser({ password, data: { password_set: true } })
        if (error) return authMessage(error)
        await sb.auth.signOut()
        return null
      },
      async changePassword(current, next) {
        const email = sbSession?.user.email
        if (!email) return 'You are signed out. Sign in again.'
        // Re-check the current password so an unlocked phone isn't enough to take over the account.
        const check = await sb.auth.signInWithPassword({ email, password: current })
        if (check.error) return check.error.code === 'invalid_credentials' ? 'Your current password is incorrect.' : authMessage(check.error)
        const { error } = await sb.auth.updateUser({ password: next, data: { password_set: true } })
        return error ? authMessage(error) : null
      },
      async confirmPassword(password) {
        const email = sbSession?.user.email
        if (!email) return 'You are signed out. Sign in again.'
        // Signing in again gives a token that says "password entered just now", which the API asks for.
        const { error } = await sb.auth.signInWithPassword({ email, password })
        if (error) return error.code === 'invalid_credentials' ? 'That password is incorrect.' : authMessage(error)
        return null
      },
    }
  }, [sb, ready, mockSession, sbSession, signIn, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

/** Sends signed-out visitors to /login, and half-finished sign-ups back to password creation. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { ready, session, needsPassword } = useAuth()
  if (!ready) return null
  if (!session) return <Navigate to="/login" replace />
  if (needsPassword) return <Navigate to="/signup" replace />
  return children
}
