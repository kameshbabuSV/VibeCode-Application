import { Bell, Receipt, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { Field, Input } from '../../components/ui'

const highlights = [
  { icon: Receipt, title: 'Every bill and renewal in one place', text: "See what's due, what's overdue and what's already paid." },
  { icon: Bell, title: 'Reminders before things slip', text: 'Bills, subscriptions, vehicle documents and savings goals.' },
  { icon: Users, title: 'Run the home together', text: 'One login for the couple, a profile each, and a clear owner for every bill.' },
]

/** Brand panel + form column shared by sign in, sign up and forgot password. */
export function AuthShell({ title, subtitle, step, children }: { title: string; subtitle?: ReactNode; step?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-full">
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

      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <span className="text-lg font-semibold text-navy-900">Life Maintenance</span>
          </div>
          {step && <p className="mb-2 text-xs font-medium uppercase tracking-wide text-brand-600">{step}</p>}
          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  )
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
      {children}
    </p>
  )
}

export function FormNotice({ children }: { children: ReactNode }) {
  if (!children) return null
  return <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{children}</p>
}

/** The emailed one-time code (6 digits by default in Supabase; up to 8 if configured). */
export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Verification code">
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 8))}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus
        placeholder="••••••"
        className="text-center text-lg tracking-[0.5em]"
      />
    </Field>
  )
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim())
