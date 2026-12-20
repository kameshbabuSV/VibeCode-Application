import { Bell, Eye, EyeOff, LogIn, Receipt, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button, Field, Input } from '../components/ui'
import { useAuth } from '../store/Auth'

const highlights = [
  { icon: Receipt, title: 'Every bill and renewal in one place', text: "See what's due, what's overdue and what's already paid." },
  { icon: Bell, title: 'Reminders before things slip', text: 'Bills, subscriptions, vehicle documents and savings goals.' },
  { icon: Users, title: 'Run the home together', text: 'One login for the couple, a profile each, and a clear owner for every bill.' },
]

export function Login() {
  const { session, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/'
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')

  if (session) return <Navigate to={from} replace />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return setError('Enter your username and password.')
    if (!login(username, password)) return setError('Incorrect username or password.')
    navigate(from, { replace: true })
  }

  return (
    <div className="flex min-h-full">
      {/* Brand panel */}
      <div className="relative hidden w-[44%] flex-col justify-between overflow-hidden bg-navy-950 p-12 text-white lg:flex">
        <div className="absolute -right-24 -top-24 size-96 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="absolute -bottom-32 -left-16 size-96 rounded-full bg-sky-500/10 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-brand-500/20 ring-1 ring-brand-400/30">
            <svg viewBox="0 0 32 32" className="size-5">
              <path d="M8 16.5l5 5L24 10.5" fill="none" stroke="#7cc4ff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span className="font-semibold">Life Maintenance</span>
        </div>
        <div className="relative">
          <h1 className="max-w-md text-3xl font-semibold leading-tight tracking-tight">Stay on top of everything your home depends on.</h1>
          <ul className="mt-10 space-y-6">
            {highlights.map((h) => (
              <li key={h.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <h.icon className="size-5 text-sky-300" />
                </span>
                <span>
                  <span className="block font-medium">{h.title}</span>
                  <span className="block text-sm text-slate-400">{h.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Personal and household responsibility manager</p>
      </div>

      {/* Form */}
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="text-lg font-semibold text-navy-900">Life Maintenance</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Welcome back. Sign in to see what needs attention.</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <Field label="Username">
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus />
            </Field>
            <Field label="Password">
              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            {error && (
              <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" icon={LogIn} className="w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-6 rounded-lg bg-slate-100 px-3 py-2 text-center text-xs text-slate-500">
            Mock sign-in · <code className="font-semibold text-slate-700">admin</code> / <code className="font-semibold text-slate-700">admin</code> for the demo account,{' '}
            <code className="font-semibold text-slate-700">new</code> / <code className="font-semibold text-slate-700">new</code> to try first-time setup
          </p>
        </div>
      </div>
    </div>
  )
}
