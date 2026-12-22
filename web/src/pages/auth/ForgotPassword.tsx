import { ArrowRight, KeyRound, Mail } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { NewPasswordFields, newPasswordError } from '../../components/PasswordFields'
import { Button, Field, Input } from '../../components/ui'
import { useAuth } from '../../store/Auth'
import { AuthShell, CodeField, FormError, FormNotice, isEmail } from './AuthShell'

/** Forgot password: email → emailed code → new password → back to sign in with it. */
export function ForgotPassword() {
  const auth = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email')
  const [email, setEmail] = useState((location.state as { email?: string } | null)?.email ?? '')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  if (auth.mode === 'mock') return <Navigate to="/login" replace />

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
      () => auth.sendResetCode(email),
      () => {
        setStep('code')
        setCode('')
        setNotice(`If ${email.trim()} has an account, a code is on its way. It can take a minute — check spam too.`)
      },
    )
  }

  const verify = (e: FormEvent) => {
    e.preventDefault()
    if (code.length < 6) return setError('Enter the code from the email.')
    run(() => auth.verifyResetCode(email, code), () => setStep('password'))
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    const err = newPasswordError(password, confirm)
    if (err) return setError(err)
    run(
      () => auth.resetPassword(password),
      () => navigate('/login', { replace: true, state: { email: email.trim(), notice: 'Password changed. Sign in with your new password.' } }),
    )
  }

  if (step === 'password')
    return (
      <AuthShell step="Step 3 of 3" title="Choose a new password">
        <form onSubmit={save} className="space-y-4" noValidate>
          <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
          <FormError>{error}</FormError>
          <Button type="submit" icon={KeyRound} className="w-full" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </Button>
        </form>
      </AuthShell>
    )

  if (step === 'code')
    return (
      <AuthShell step="Step 2 of 3" title="Check your email" subtitle="Enter the code we emailed you.">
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
    <AuthShell step="Step 1 of 3" title="Forgot your password?" subtitle="Enter your account email and we'll send you a code to reset it.">
      <form onSubmit={sendCode} className="space-y-4" noValidate>
        <Field label="Email">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" icon={Mail} className="w-full" disabled={busy}>
          {busy ? 'Sending…' : 'Send reset code'}
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  )
}
