import { Check } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { avatarColors, relationships } from '../lib/locale'
import type { ProfileInput } from '../store/AppStore'
import { AvatarPicker } from './AvatarPicker'
import { Button, Field, Input, MoneyInput, Select, cx } from './ui'

// A member profile form, used by the first-login wizard and the Household page.

export interface ProfileDraft {
  name: string
  avatar?: string
  color: string
  salary: number | ''
  relationship?: string
  email?: string
}

export const emptyMember = (index: number): ProfileDraft => ({
  name: '',
  color: avatarColors[(index + 1) % avatarColors.length],
  salary: '',
  relationship: 'Spouse',
})

export const toInput = (d: ProfileDraft): ProfileInput => ({
  name: d.name.trim(),
  avatar: d.avatar,
  color: d.color,
  salary: d.salary === '' ? undefined : d.salary,
  relationship: d.relationship,
  email: d.email?.trim() || undefined,
})

// ---------------------------------------------------------------- Pieces

export function MemberForm({
  initial,
  symbol,
  onSave,
  onCancel,
  saveLabel = 'Save member',
  bare,
}: {
  initial: ProfileDraft
  symbol: string
  onSave: (d: ProfileDraft) => void
  onCancel: () => void
  saveLabel?: string
  /** Drop the highlighted box, e.g. when shown inside a modal. */
  bare?: boolean
}) {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState('')
  const patch = (p: Partial<ProfileDraft>) => setDraft((d) => ({ ...d, ...p }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim()) return setError('Enter a name for this member.')
    if (draft.email && !/^\S+@\S+\.\S+$/.test(draft.email.trim())) return setError('That email doesn’t look right.')
    onSave(draft)
  }

  return (
    <form onSubmit={submit} className={cx('space-y-4', !bare && 'rounded-xl border border-brand-200 bg-brand-50/30 p-4')} noValidate>
      <AvatarPicker draft={draft} onChange={patch} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input value={draft.name} onChange={(e) => patch({ name: e.target.value })} autoFocus placeholder="e.g. Lekhaa" />
        </Field>
        <Field label="Relationship">
          <Select value={draft.relationship} onChange={(e) => patch({ relationship: e.target.value })}>
            {relationships.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label="Monthly salary" hint="Optional. Used for budgeting later.">
          <MoneyInput symbol={symbol} value={draft.salary} onChange={(v) => patch({ salary: v })} placeholder="0" />
        </Field>
        <Field label="Email" hint="Optional. For reminders only — they won’t get a login.">
          <Input type="email" value={draft.email ?? ''} onChange={(e) => patch({ email: e.target.value })} placeholder="name@example.com" />
        </Field>
      </div>
      {error && (
        <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" icon={Check}>
          {saveLabel}
        </Button>
      </div>
    </form>
  )
}
