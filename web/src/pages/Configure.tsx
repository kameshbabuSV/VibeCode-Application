import { ArrowLeft, ArrowRight, Check, Globe, LogOut, Pencil, Plus, Trash2, User, UserPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Badge, Button, Card, Field, Input, MoneyInput, Select, cx } from '../components/ui'
import { AvatarPicker, AvatarPreview } from '../components/AvatarPicker'
import { MemberForm, emptyMember, toInput, type ProfileDraft } from '../components/MemberForm'
import { avatarColors, currencies, currencyInfo, guessCurrency, timezoneForCurrency } from '../lib/locale'
import { useStore } from '../store/AppStore'
import { useAuth } from '../store/Auth'
import type { CurrencyCode } from '../types'

// First-login setup. One email login holds several profiles: the account owner
// (who signs in) plus any members they add here, e.g. a spouse.

type Step = 'you' | 'members' | 'review'
const steps: { key: Step; label: string; icon: typeof User }[] = [
  { key: 'you', label: 'Your profile', icon: User },
  { key: 'members', label: 'Members', icon: Users },
  { key: 'review', label: 'Review', icon: Check },
]

// ---------------------------------------------------------------- Page

export function Configure() {
  const { raw, completeSetup } = useStore()
  const { session, logout } = useAuth()
  const navigate = useNavigate()

  const [step, setStep] = useState<Step>('you')
  const [currency, setCurrency] = useState<CurrencyCode>(guessCurrency)
  const [timezone, setTimezone] = useState(() => timezoneForCurrency(currency))
  const [me, setMe] = useState<ProfileDraft>({ name: session?.username ?? '', color: avatarColors[0], salary: '' })
  const [members, setMembers] = useState<ProfileDraft[]>([])
  const [householdName, setHouseholdName] = useState('Our household')
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [error, setError] = useState('')

  if (raw.account.configured) return <Navigate to="/" replace />

  const info = currencyInfo(currency)
  const stepIndex = steps.findIndex((s) => s.key === step)

  const changeCurrency = (code: CurrencyCode) => {
    setCurrency(code)
    // Time zone follows the currency; the user can still pick another zone in that region.
    setTimezone(timezoneForCurrency(code))
  }

  const next = () => {
    setError('')
    if (step === 'you') {
      if (!me.name.trim()) return setError('Enter the name you want to be called.')
      setStep('members')
    } else if (step === 'members') {
      if (editing !== null) return setError('Save or cancel the member you’re editing first.')
      setStep('review')
    }
  }

  const back = () => {
    setError('')
    setStep(steps[Math.max(stepIndex - 1, 0)].key)
  }

  const finish = () => {
    completeSetup({ profile: toInput(me), currency, timezone, householdName: householdName.trim(), members: members.map(toInput) })
    navigate('/', { replace: true })
  }

  const fmt = (n: number | '') =>
    n === '' ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n)

  return (
    <div className="min-h-full bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <span className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-navy-950">
              <svg viewBox="0 0 32 32" className="size-5">
                <path d="M8 16.5l5 5L24 10.5" fill="none" stroke="#7cc4ff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="font-semibold text-navy-900">Life Maintenance</span>
          </span>
          <Button variant="ghost" size="sm" icon={LogOut} onClick={logout}>
            Sign out
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Set up your account</h1>
        <p className="mt-1 text-sm text-slate-500">
          Signed in as <span className="font-medium text-slate-700">{raw.account.email}</span>. One login can hold profiles for everyone in your home.
        </p>

        {/* Stepper */}
        <ol className="mt-6 flex items-center gap-2">
          {steps.map((s, i) => (
            <li key={s.key} className="flex flex-1 items-center gap-2">
              <span
                className={cx(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  i < stepIndex ? 'bg-brand-600 text-white' : i === stepIndex ? 'bg-brand-50 text-brand-700 ring-2 ring-brand-500' : 'bg-slate-200 text-slate-500',
                )}
              >
                {i < stepIndex ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={cx('hidden text-sm font-medium sm:block', i === stepIndex ? 'text-slate-900' : 'text-slate-500')}>{s.label}</span>
              {i < steps.length - 1 && <span className={cx('h-px flex-1', i < stepIndex ? 'bg-brand-500' : 'bg-slate-200')} />}
            </li>
          ))}
        </ol>

        <Card className="mt-6">
          {step === 'you' && (
            <div className="space-y-6 p-5 sm:p-6">
              <section>
                <h2 className="font-semibold text-slate-900">About you</h2>
                <p className="mt-0.5 text-sm text-slate-500">This is the account owner’s profile — the one that signs in.</p>
                <div className="mt-4 space-y-4">
                  <AvatarPicker draft={me} onChange={(p) => setMe((d) => ({ ...d, ...p }))} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field label="Username" hint="How you’ll appear across the app.">
                      <Input value={me.name} onChange={(e) => setMe((d) => ({ ...d, name: e.target.value }))} autoFocus placeholder="e.g. Kamesh" />
                    </Field>
                    <Field label="Monthly salary" hint="Optional. Take-home, used for budgeting later.">
                      <MoneyInput symbol={info.symbol} value={me.salary} onChange={(v) => setMe((d) => ({ ...d, salary: v }))} placeholder="0" />
                    </Field>
                  </div>
                </div>
              </section>

              <section className="border-t border-slate-100 pt-6">
                <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                  <Globe className="size-4 text-slate-400" /> Currency & time zone
                </h2>
                <p className="mt-0.5 text-sm text-slate-500">We set your time zone from your currency. Reminders are scheduled in it.</p>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Currency">
                    <Select value={currency} onChange={(e) => changeCurrency(e.target.value as CurrencyCode)}>
                      {currencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.symbol})
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Time zone" hint={info.timezones.length > 1 ? `${info.code} spans several zones — pick yours.` : 'Set from your currency.'}>
                    <Select value={timezone} onChange={(e) => setTimezone(e.target.value)} disabled={info.timezones.length === 1}>
                      {info.timezones.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              </section>
            </div>
          )}

          {step === 'members' && (
            <div className="space-y-5 p-5 sm:p-6">
              <div>
                <h2 className="font-semibold text-slate-900">Who else is in your home?</h2>
                <p className="mt-0.5 text-sm text-slate-500">
                  Add profiles for a partner or family member. They share your login — switch between profiles from the sidebar. You can skip this and add people later.
                </p>
              </div>

              <ul className="space-y-2">
                <li className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
                  <AvatarPreview draft={me} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">{me.name}</span>
                    <span className="block text-xs text-slate-500">Salary {fmt(me.salary)}</span>
                  </span>
                  <Badge tone="blue">Owner · you</Badge>
                </li>
                {members.map((m, i) =>
                  editing === i ? (
                    <li key={i}>
                      <MemberForm
                        initial={m}
                        symbol={info.symbol}
                        onCancel={() => setEditing(null)}
                        onSave={(d) => {
                          setMembers((ms) => ms.map((x, j) => (j === i ? d : x)))
                          setEditing(null)
                        }}
                      />
                    </li>
                  ) : (
                    <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
                      <AvatarPreview draft={m} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-slate-900">{m.name}</span>
                        <span className="block text-xs text-slate-500">
                          {m.relationship} · Salary {fmt(m.salary)}
                          {m.email ? ` · ${m.email}` : ''}
                        </span>
                      </span>
                      <Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${m.name}`} onClick={() => setEditing(i)} disabled={editing !== null} />
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Trash2}
                        aria-label={`Remove ${m.name}`}
                        className="hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => setMembers((ms) => ms.filter((_, j) => j !== i))}
                        disabled={editing !== null}
                      />
                    </li>
                  ),
                )}
                {editing === 'new' && (
                  <li>
                    <MemberForm
                      initial={emptyMember(members.length)}
                      symbol={info.symbol}
                      onCancel={() => setEditing(null)}
                      onSave={(d) => {
                        setMembers((ms) => [...ms, d])
                        setEditing(null)
                      }}
                    />
                  </li>
                )}
              </ul>

              {editing === null && (
                <Button variant="secondary" icon={UserPlus} onClick={() => setEditing('new')}>
                  Add a member
                </Button>
              )}

              {members.length > 0 && (
                <Field label="Household name" hint="Shown when you share bills with members." className="max-w-sm">
                  <Input value={householdName} onChange={(e) => setHouseholdName(e.target.value)} />
                </Field>
              )}
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-5 p-5 sm:p-6">
              <div>
                <h2 className="font-semibold text-slate-900">Everything look right?</h2>
                <p className="mt-0.5 text-sm text-slate-500">You can change these later in Settings and Household.</p>
              </div>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Login</dt>
                  <dd className="font-medium text-slate-900">{raw.account.email}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Currency</dt>
                  <dd className="font-medium text-slate-900">
                    {info.name} ({info.symbol})
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Time zone</dt>
                  <dd className="font-medium text-slate-900">{info.timezones.find((t) => t.id === timezone)?.label ?? timezone}</dd>
                </div>
                {members.length > 0 && (
                  <div>
                    <dt className="text-slate-500">Household</dt>
                    <dd className="font-medium text-slate-900">{householdName || 'Our household'}</dd>
                  </div>
                )}
              </dl>
              <div>
                <h3 className="text-sm font-medium text-slate-700">
                  {members.length + 1} profile{members.length ? 's' : ''} on this login
                </h3>
                <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[{ ...me, relationship: 'Owner' }, ...members].map((p, i) => (
                    <li key={i} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-2.5">
                      <AvatarPreview draft={p} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-900">{p.name}</span>
                        <span className="block text-xs text-slate-500">
                          {p.relationship} · {fmt(p.salary)}/mo
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {error && (
            <p className="mx-5 mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:mx-6" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 sm:px-6">
            {stepIndex > 0 ? (
              <Button variant="secondary" icon={ArrowLeft} onClick={back}>
                Back
              </Button>
            ) : (
              <span />
            )}
            {step === 'review' ? (
              <Button icon={Check} onClick={finish}>
                Finish setup
              </Button>
            ) : (
              <Button onClick={next}>
                {step === 'members' && members.length === 0 ? 'Skip for now' : 'Continue'}
                <ArrowRight className="size-4" />
              </Button>
            )}
          </div>
        </Card>

        {step === 'members' && members.length === 0 && editing === null && (
          <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-500">
            <Plus className="size-3.5" /> Everyone on this login sees the whole household; each item says who’s responsible.
          </p>
        )}
      </main>
    </div>
  )
}
