import { KeyRound, LogIn, UserPlus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordFields'
import { Button, Field, Input } from '../components/ui'
import { WRONG_SIGN_IN } from '../lib/supabase'
import { useAuth } from '../store/Auth'
import { AuthShell, FormError, FormNotice, isEmail } from './auth/AuthShell'

export function Login() {
  const { mode, ready, session, needsPassword, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { notice?: string; email?: string } | null
  const [email, setEmail] = useState(state?.email ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const mock = mode === 'mock'

  if (!ready) return null
  if (session && needsPassword) return <Navigate to="/signup" replace />
  // Signing in always opens the dashboard (not the page that was open before).
  if (session) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return setError(mock ? 'Enter your username and password.' : 'Enter your email and password.')
    if (!mock && !isEmail(email)) return setError('Enter a valid email address.')
    setBusy(true)
    const err = await signIn(email, password)
    setBusy(false)
    if (err) return setError(err)
    navigate('/', { replace: true })
  }

  return (
    <AuthShell title="Sign in" subtitle="Welcome back. Sign in to see what needs attention.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <FormNotice>{state?.notice}</FormNotice>
        <Field label={mock ? 'Username' : 'Email'}>
          <Input type={mock ? 'text' : 'email'} value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} autoComplete={mock ? 'username' : 'email'} autoFocus={!state?.email} />
        </Field>
        <div>
          <Field label="Password">
            <PasswordInput value={password} onChange={(v) => { setPassword(v); setError('') }} autoComplete="current-password" autoFocus={!!state?.email} />
          </Field>
          {!mock && (
            <div className="mt-1.5 text-right">
              <Link to="/forgot-password" state={{ email }} className="text-sm font-medium text-brand-600 hover:text-brand-700">
                Forgot password?
              </Link>
            </div>
          )}
        </div>
        {error === WRONG_SIGN_IN ? <WrongSignIn email={email} /> : <FormError>{error}</FormError>}
        <Button type="submit" icon={LogIn} className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      {mock ? (
        <p className="mt-6 rounded-lg bg-slate-100 px-3 py-2 text-center text-xs text-slate-500">
          Offline mock sign-in (Supabase not configured) · <code className="font-semibold text-slate-700">admin</code> / <code className="font-semibold text-slate-700">admin</code> for
          the demo, <code className="font-semibold text-slate-700">new</code> / <code className="font-semibold text-slate-700">new</code> for first-time setup
        </p>
      ) : error === WRONG_SIGN_IN ? null : (
        <p className="mt-6 text-center text-sm text-slate-500">
          New here?{' '}
          <Link to="/signup" className="font-medium text-brand-600 hover:text-brand-700">
            Create an account
          </Link>
        </p>
      )}
    </AuthShell>
  )
}

/** The email/password pair didn't match. One message for both "no such account" and "wrong password"
 *  (so nobody can test which emails use KleanAspect), with a way forward for each. */
function WrongSignIn({ email }: { email: string }) {
  return (
    <div className="rounded-lg bg-rose-50 px-3 py-3 text-sm text-rose-700" role="alert">
      <p className="font-semibold">{WRONG_SIGN_IN}</p>
      <p className="mt-1 text-rose-700/90">Check for typos, then pick what fits:</p>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        <Link
          to="/forgot-password"
          state={{ email }}
          className="flex items-center gap-2 rounded-md bg-white px-3 py-2 font-medium text-slate-700 ring-1 ring-rose-200 hover:bg-rose-100/60"
        >
          <KeyRound className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
          <span>
            Forgot your password?
            <span className="block text-xs font-normal text-slate-500">Get a reset code by email</span>
          </span>
        </Link>
        <Link
          to="/signup"
          state={{ email }}
          className="flex items-center gap-2 rounded-md bg-white px-3 py-2 font-medium text-slate-700 ring-1 ring-rose-200 hover:bg-rose-100/60"
        >
          <UserPlus className="h-4 w-4 shrink-0 text-rose-600" aria-hidden />
          <span>
            New to KleanAspect?
            <span className="block text-xs font-normal text-slate-500">Create an account, or finish signing up</span>
          </span>
        </Link>
      </div>
    </div>
  )
}
