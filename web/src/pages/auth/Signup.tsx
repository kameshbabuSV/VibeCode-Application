import { ArrowRight, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { NewPasswordFields, newPasswordError } from '../../components/PasswordFields'
import { Button, Field, Input } from '../../components/ui'
import { useAuth } from '../../store/Auth'
import { AuthShell, CodeField, FormError, FormNotice, isEmail } from './AuthShell'

/**
 * Sign up: email → emailed code → create password → profile setup (/configure).
 * A verified user who left before creating a password lands back on the password step.
 */
export function Signup() {
  const auth = useAuth()
  const [step, setStep] = useState<'email' | 'code'>('email')
  // Coming from a failed sign-in keeps the email that was typed there.
  const prefill = (useLocation().state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(prefill)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  if (!auth.ready) return null
  if (auth.mode === 'mock') return <Navigate to="/login" replace />
  // Finished accounts go into the app (which sends unconfigured ones to profile setup).
  if (auth.session && !auth.needsPassword && !busy) return <Navigate to="/" replace />

  const run = async (fn: () => Promise<string | null>, onOk: () => void) => {
    setError('')
    setBusy(true)
    const err = await fn()
    setBusy(false)
    if (err) setError(err)
    else onOk()
  }

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault()
    if (!isEmail(email)) return setError('Enter a valid email address.')
    run(
      () => auth.sendSignupCode(email),
      () => {
        setStep('code')
        setCode('')
        setNotice(`We sent a code to ${email.trim()}. It can take a minute to arrive — check spam too.`)
      },
    )
  }

  const verify = (e: FormEvent) => {
    e.preventDefault()
    if (code.length < 6) return setError('Enter the code from the email.')
    run(() => auth.verifySignupCode(email, code), () => setNotice(''))
  }

  const create = (e: FormEvent) => {
    e.preventDefault()
    const err = newPasswordError(password, confirm)
    if (err) return setError(err)
    run(() => auth.createPassword(password), () => undefined) // session updates → redirect to setup
  }

  if (auth.session && auth.needsPassword)
    return (
      <AuthShell step="Step 3 of 4 · Password" title="Create your password" subtitle={<>Signed in as <span className="font-medium text-slate-700">{auth.session.email}</span>. You'll use this password to sign in.</>}>
        <form onSubmit={create} className="space-y-4" noValidate>
          <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} label="Password" />
          <FormError>{error}</FormError>
          <Button type="submit" icon={ArrowRight} className="w-full" disabled={busy}>
            {busy ? 'Saving…' : 'Create password and continue'}
          </Button>
        </form>
        <button type="button" onClick={() => auth.logout()} className="mt-6 w-full text-center text-sm text-slate-500 hover:text-slate-700">
          Use a different email
        </button>
      </AuthShell>
    )

  if (step === 'code')
    return (
      <AuthShell step="Step 2 of 4 · Verify email" title="Check your email" subtitle="Enter the code we emailed you.">
        <form onSubmit={verify} className="space-y-4" noValidate>
          <FormNotice>{notice}</FormNotice>
          <CodeField value={code} onChange={setCode} />
          <FormError>{error}</FormError>
          <Button type="submit" icon={ArrowRight} className="w-full" disabled={busy}>
            {busy ? 'Checking…' : 'Verify'}
          </Button>
        </form>
        <div className="mt-6 flex justify-between text-sm">
          <button type="button" onClick={() => { setStep('email'); setError(''); setNotice('') }} className="text-slate-500 hover:text-slate-700">
            Change email
          </button>
          <button type="button" onClick={() => sendCode()} disabled={busy} className="font-medium text-brand-600 hover:text-brand-700">
            Send a new code
          </button>
        </div>
      </AuthShell>
    )

  return (
    <AuthShell step="Step 1 of 4 · Email" title="Create your account" subtitle="One login for your home. You can add your partner as a profile later.">
      <form onSubmit={sendCode} className="space-y-4" noValidate>
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" icon={Mail} className="w-full" disabled={busy}>
          {busy ? 'Sending…' : 'Send verification code'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
          Sign in
        </Link>
      </p>
    </AuthShell>
  )
}
