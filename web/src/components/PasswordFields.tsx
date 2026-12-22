import { Check, Copy, Eye, EyeOff, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { Field, Input, cx } from './ui'

export const passwordRules = [
  { label: 'At least 12 characters', test: (p: string) => p.length >= 12 },
  { label: 'Upper and lower case letters', test: (p: string) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { label: 'At least one number', test: (p: string) => /\d/.test(p) },
  { label: 'At least one symbol', test: (p: string) => /[^A-Za-z0-9]/.test(p) },
]

export const isStrongPassword = (p: string) => passwordRules.every((r) => r.test(p))

/** A random 16-character password with every character class, from the browser's secure RNG. */
export function suggestPassword(): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%^&*-_=+?']
  const all = sets.join('')
  const rand = (n: number) => {
    const buf = new Uint32Array(1)
    crypto.getRandomValues(buf)
    return buf[0] % n
  }
  const chars = sets.map((s) => s[rand(s.length)])
  while (chars.length < 16) chars.push(all[rand(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = rand(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

export function PasswordInput({ value, onChange, autoComplete, autoFocus, id }: { value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean; id?: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={autoComplete} autoFocus={autoFocus} className="pr-10" />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600"
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

/** New password + confirmation, with a strength checklist and a one-tap strong suggestion. */
export function NewPasswordFields({
  password,
  confirm,
  onPassword,
  onConfirm,
  label = 'New password',
}: {
  password: string
  confirm: string
  onPassword: (v: string) => void
  onConfirm: (v: string) => void
  label?: string
}) {
  const [copied, setCopied] = useState(false)
  const passed = passwordRules.filter((r) => r.test(password)).length
  const strength = password ? ['Weak', 'Weak', 'Fair', 'Good', 'Strong'][passed] : ''
  const tone = passed >= 4 ? 'bg-emerald-500' : passed === 3 ? 'bg-amber-400' : 'bg-rose-500'

  const useSuggestion = async () => {
    const p = suggestPassword()
    onPassword(p)
    onConfirm(p)
    try {
      await navigator.clipboard.writeText(p)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="space-y-4">
      <Field label={label}>
        <PasswordInput value={password} onChange={onPassword} autoComplete="new-password" autoFocus />
      </Field>

      <div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex h-1.5 flex-1 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cx('flex-1 rounded-full', i < passed && password ? tone : 'bg-slate-200')} />
            ))}
          </div>
          <span className="w-12 text-right text-xs font-medium text-slate-500">{strength}</span>
        </div>
        <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
          {passwordRules.map((r) => {
            const ok = r.test(password)
            return (
              <li key={r.label} className={cx('flex items-center gap-1.5 text-xs', ok ? 'text-emerald-700' : 'text-slate-500')}>
                {ok ? <Check className="size-3.5" /> : <X className="size-3.5 text-slate-300" />}
                {r.label}
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={useSuggestion} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700">
          {copied ? <Copy className="size-4" /> : <Sparkles className="size-4" />}
          {copied ? 'Strong password filled in and copied — save it somewhere safe' : 'Suggest a strong password'}
        </button>
      </div>

      <Field label="Confirm password">
        <PasswordInput value={confirm} onChange={onConfirm} autoComplete="new-password" />
      </Field>
      {confirm && confirm !== password && <p className="-mt-2 text-xs text-rose-600">Passwords do not match.</p>}
    </div>
  )
}

/** Error text for the new-password step, or null when it's fine to submit. */
export function newPasswordError(password: string, confirm: string): string | null {
  if (!isStrongPassword(password)) return 'Choose a stronger password — meet all four rules, or use the suggestion.'
  if (password !== confirm) return 'Password and Confirm password do not match. Please enter the same password in both fields.'
  return null
}
