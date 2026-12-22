import { LogIn } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordFields'
import { Button, Field, Input } from '../components/ui'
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
          <Input type={mock ? 'text' : 'email'} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete={mock ? 'username' : 'email'} autoFocus={!state?.email} />
        </Field>
        <div>
          <Field label="Password">
            <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" autoFocus={!!state?.email} />
          </Field>
          {!mock && (
            <div className="mt-1.5 text-right">
              <Link to="/forgot-password" state={{ email }} className="text-sm font-medium text-brand-600 hover:text-brand-700">
                Forgot password?
              </Link>
            </div>
          )}
        </div>
        <FormError>{error}</FormError>
        <Button type="submit" icon={LogIn} className="w-full" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      {mock ? (
        <p className="mt-6 rounded-lg bg-slate-100 px-3 py-2 text-center text-xs text-slate-500">
          Offline mock sign-in (Supabase not configured) · <code className="font-semibold text-slate-700">admin</code> / <code className="font-semibold text-slate-700">admin</code> for
          the demo, <code className="font-semibold text-slate-700">new</code> / <code className="font-semibold text-slate-700">new</code> for first-time setup
        </p>
      ) : (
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
