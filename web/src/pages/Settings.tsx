import { BiometricCard } from '../components/BiometricCard'
import { ExportMenu } from '../components/ExportMenu'
import { downloadFile, exportBills, exportFuelLogs, exportMaintenance, exportPayments, exportSavingsGoals, exportSavingsTransactions, exportSubscriptions, exportUpiTransactions, exportVehicles } from '../lib/export'
import { Bell, BellRing, Brush, Check, CheckCircle2, Compass, Database, Download, KeyRound, LayoutDashboard, Palette, RotateCcw, ShieldCheck, Trash2, User } from 'lucide-react'
import { palettes, type TextSize, type Theme } from '../lib/appearance'
import { useAppearance } from '../store/appearance'
import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { AvatarPicker, type AvatarDraft } from '../components/AvatarPicker'
import { NewPasswordFields, PasswordInput, newPasswordError } from '../components/PasswordFields'
import { Button, Card, CardHeader, Chips, Field, Input, Modal, MoneyInput, PageHeader, ReminderDaysPicker, Select, Toggle, cx } from '../components/ui'
import { addDays, formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { currencies, currencyInfo, relationships, timezoneForCurrency } from '../lib/locale'
import { isUpiId } from '../lib/upiPay'
import { useCurrentUser, useStore } from '../store/AppStore'
import { useAuth } from '../store/Auth'
import { ApiError, apiFetch } from '../lib/api'
import { disablePush, enablePush, isInstalled, isIos, pushEnabled, pushHidesAmounts, pushSupported, sendTestPush, setHideAmounts } from '../lib/push'
import { roleOf } from '../store/profiles'
import type { CurrencyCode } from '../types'

/** Edit the current profile. Time zone isn't shown: it follows the chosen currency. */
function ProfileCard() {
  const { data, updateProfile, isAdmin } = useStore()
  const user = useCurrentUser()
  const [draft, setDraft] = useState<AvatarDraft>({ name: user.name, avatar: user.avatar, color: user.color })
  const [salary, setSalary] = useState<number | ''>(user.salary ?? '')
  const [currency, setCurrency] = useState<CurrencyCode>(data.settings.currency)
  // Members (not the account owner) also have a relationship and an optional reminder email.
  // The owner's email is the login and isn't edited here.
  const isMember = data.household?.members.find((m) => m.userId === user.id)?.role === 'member'
  const [relationship, setRelationship] = useState(user.relationship ?? 'Spouse')
  const [email, setEmail] = useState(user.email)
  const [upiId, setUpiId] = useState(user.upiId ?? '')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const dirty =
    draft.name !== user.name ||
    draft.avatar !== user.avatar ||
    draft.color !== user.color ||
    salary !== (user.salary ?? '') ||
    currency !== data.settings.currency ||
    upiId.trim() !== (user.upiId ?? '') ||
    (isMember && (relationship !== (user.relationship ?? 'Spouse') || email.trim() !== user.email))

  const edit = (fn: () => void) => {
    fn()
    setSaved(false)
    setError('')
  }

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!draft.name.trim()) return setError('Enter a profile name.')
    if (salary !== '' && salary < 0) return setError('Salary can’t be negative.')
    if (isMember && email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('That email doesn’t look right.')
    if (upiId.trim() && !isUpiId(upiId)) return setError('Enter a UPI ID like name@okhdfcbank, or leave it empty.')
    updateProfile({
      profile: {
        name: draft.name.trim(),
        avatar: draft.avatar,
        color: draft.color,
        salary: salary === '' ? undefined : salary,
        upiId: upiId.trim() || undefined,
        ...(isMember ? { relationship, email: email.trim() } : {}),
      },
      currency,
    })
    setDraft((d) => ({ ...d, name: d.name.trim() }))
    setEmail((v) => v.trim())
    setSaved(true)
  }

  const reset = () =>
    edit(() => {
      setDraft({ name: user.name, avatar: user.avatar, color: user.color })
      setSalary(user.salary ?? '')
      setCurrency(data.settings.currency)
      setRelationship(user.relationship ?? 'Spouse')
      setEmail(user.email)
      setUpiId(user.upiId ?? '')
    })

  const info = currencyInfo(currency)
  const tzChanges = currency !== data.settings.currency && timezoneForCurrency(currency) !== data.settings.timezone

  return (
    <Card>
      <CardHeader title="Profile" icon={User} />
      <form onSubmit={save} noValidate>
        <div className="space-y-4 px-5 py-4">
          <AvatarPicker draft={draft} onChange={(p) => edit(() => setDraft((d) => ({ ...d, ...p })))} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Profile name">
              <Input value={draft.name} onChange={(e) => edit(() => setDraft((d) => ({ ...d, name: e.target.value })))} />
            </Field>
            <Field label="Monthly salary" hint="Take-home pay. Optional.">
              <MoneyInput symbol={info.symbol} value={salary} onChange={(v) => edit(() => setSalary(v))} placeholder="0" />
            </Field>
            {isMember && (
              <>
                <Field label="Relationship">
                  <Select value={relationship} onChange={(e) => edit(() => setRelationship(e.target.value))}>
                    {relationships.map((r) => (
                      <option key={r}>{r}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Email" hint="Optional. For reminders only — it isn’t a login.">
                  <Input type="email" value={email} onChange={(e) => edit(() => setEmail(e.target.value))} placeholder="name@example.com" />
                </Field>
              </>
            )}
            <Field label="Your UPI ID" hint="Optional. Lets other members pay you back from Settle up with one tap." className="sm:col-span-2">
              <Input value={upiId} onChange={(e) => edit(() => setUpiId(e.target.value))} placeholder="name@okhdfcbank" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </Field>
            <Field
              label="Currency"
              hint={!isAdmin ? 'For the whole household. Only the admin can change it.' : tzChanges ? 'Your time zone will change to match this currency.' : 'Reminders use the time zone for this currency.'}
              className="sm:col-span-2"
            >
              <Select value={currency} disabled={!isAdmin} onChange={(e) => edit(() => setCurrency(e.target.value as CurrencyCode))}>
                {currencies.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.symbol})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
              {error}
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          {saved && !dirty && (
            <span className="mr-auto flex items-center gap-1 text-sm text-emerald-600" role="status">
              <Check className="size-4" /> Saved
            </span>
          )}
          <Button variant="secondary" onClick={reset} disabled={!dirty}>
            Cancel
          </Button>
          <Button type="submit" disabled={!dirty}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  )
}

/** Change password while signed in: current password instead of an email code. */
function PasswordCard() {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardHeader title="Password" icon={KeyRound} subtitle={<>Signed in as {session?.email}</>} />
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-sm text-slate-600">The household's shared login password. Only you (the admin) can change it here.</p>
        <Button variant="secondary" icon={KeyRound} onClick={() => setOpen(true)}>
          Change password
        </Button>
      </div>
      {open && <ChangePasswordModal onClose={() => setOpen(false)} />}
    </Card>
  )
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const { changePassword } = useAuth()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!current) return setError('Enter your current password.')
    const invalid = newPasswordError(password, confirm)
    if (invalid) return setError(invalid)
    if (password === current) return setError('The new password must be different from the current one.')
    setBusy(true)
    const err = await changePassword(current, password)
    setBusy(false)
    if (err) return setError(err)
    setError('')
    setDone(true)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Change password"
      description={done ? undefined : 'Everyone in the household signs in with this password.'}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="change-password" disabled={busy}>
              {busy ? 'Saving…' : 'Change password'}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="flex items-center gap-2 text-sm text-emerald-700" role="status">
          <Check className="size-4" /> Password changed. Let the household know; it's needed next time anyone signs in.
        </p>
      ) : (
        <form id="change-password" onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <Field label="Current password">
            <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
          </Field>
          <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  )
}

/** Admin only: deletes the whole login — every profile, record and file — and the sign-in itself. */
function DeleteAccountCard({ onBackup }: { onBackup: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Card className="border-rose-200 lg:col-span-2">
      <CardHeader title="Delete account" icon={Trash2} />
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600">
          Permanently delete this KleanAspect account: every profile, bill, payment, document and uploaded file, and the login itself. This can't be undone.
        </p>
        <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)} className="shrink-0">
          Delete account…
        </Button>
      </div>
      {open && <DeleteAccountModal onClose={() => setOpen(false)} onBackup={onBackup} />}
    </Card>
  )
}

const CONFIRM_WORD = 'DELETE'

function DeleteAccountModal({ onClose, onBackup }: { onClose: () => void; onBackup: () => void }) {
  const { raw } = useStore()
  const { confirmPassword, logout } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const others = raw.users.filter((u) => u.id !== raw.currentUserId)
  const ready = !!password && typed.trim() === CONFIRM_WORD

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!password) return setError('Enter the account password.')
    if (typed.trim() !== CONFIRM_WORD) return setError(`Type ${CONFIRM_WORD} to confirm.`)
    setBusy(true)
    setError('')
    // A fresh password sign-in: the server only deletes with one from the last few minutes.
    const failed = await confirmPassword(password)
    if (failed) {
      setBusy(false)
      return setError(failed)
    }
    try {
      await apiFetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: CONFIRM_WORD }),
      })
    } catch (err) {
      setBusy(false)
      return setError(err instanceof ApiError ? err.message : "Couldn't delete the account. Nothing was deleted — try again.")
    }
    // Forget everything this device kept for the account.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith('life-maintenance:')) localStorage.removeItem(key)
    }
    await logout()
    navigate('/login', { replace: true, state: { notice: 'Your KleanAspect account and all its data have been deleted.' } })
  }

  return (
    <Modal
      open
      onClose={busy ? () => undefined : onClose}
      title="Delete this account?"
      description="This permanently deletes the account for everyone in the household. It can't be undone."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="delete-account" variant="danger" icon={Trash2} disabled={!ready || busy}>
            {busy ? 'Deleting…' : 'Delete account permanently'}
          </Button>
        </>
      }
    >
      <form id="delete-account" onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
        <div className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <p className="font-medium">What will be deleted</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>
              {raw.users.length} {raw.users.length === 1 ? 'profile' : 'profiles'}
              {others.length > 0 && <> — yours and {others.map((u) => u.name).join(', ')}</>}
            </li>
            <li>
              {raw.bills.length} {raw.bills.length === 1 ? 'bill' : 'bills'}, {raw.subscriptions.length} {raw.subscriptions.length === 1 ? 'subscription' : 'subscriptions'} and{' '}
              {raw.payments.length} {raw.payments.length === 1 ? 'payment' : 'payments'}
            </li>
            <li>UPI payments, vehicles, savings, documents, reminders and Settle up</li>
            <li>Every receipt and document file you uploaded</li>
            <li>The login itself — nobody can sign in with it again</li>
          </ul>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-4 py-3 text-sm text-slate-600">
          <span>Want a copy first?</span>
          <Button type="button" variant="secondary" size="sm" icon={Download} onClick={onBackup}>
            Download full backup
          </Button>
        </div>
        <Field label="Account password">
          <PasswordInput value={password} onChange={setPassword} autoComplete="current-password" />
        </Field>
        <Field label={`Type ${CONFIRM_WORD} to confirm`}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        </Field>
        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

/** How this person hears about what's due: phone notifications on this device (for the household), and email. */
function RemindersCard() {
  const { raw, updateReminderPrefs } = useStore()
  const { mode, session } = useAuth()
  const user = useCurrentUser()
  const live = mode === 'supabase'
  const [on, setOn] = useState<boolean | null>(null)
  const [hideAmounts, setHide] = useState(pushHidesAmounts)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const supported = live && pushSupported()
  const needsInstall = live && isIos() && !isInstalled()
  const s = raw.settings
  const digest = user.emailDigest ?? (s.channels.email ? s.emailDigest : 'off')
  const emailTo = user.email?.trim() || (user.role === 'admin' ? session?.email : undefined)

  useEffect(() => {
    if (supported) void pushEnabled().then(setOn)
  }, [supported])

  const run = async (action: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try {
      setMessage({ tone: 'ok', text: await action() })
    } catch (e) {
      setMessage({ tone: 'error', text: e instanceof Error ? e.message : 'Something went wrong. Try again.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Your reminders" icon={BellRing} subtitle="How you hear about what's due" />
      <div className="space-y-4 px-5 py-4">
        <div className="rounded-lg border border-slate-200 px-4 py-3">
          <p className="text-sm font-medium text-slate-800">Phone notifications on this device</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Everything due for the household, each item once, at {s.reminderTime ?? '09:00'} (or a bill's own time). Private items aren't sent to phones.
          </p>
          {!live ? (
            <p className="mt-1 text-sm text-slate-500">Available when you sign in with your KleanAspect account (not in demo mode).</p>
          ) : needsInstall ? (
            <p className="mt-1 text-sm text-slate-500">
              On iPhone, add KleanAspect to your Home Screen first (Share → <strong>Add to Home Screen</strong>), then open it from there and turn notifications on.
            </p>
          ) : !supported ? (
            <p className="mt-1 text-sm text-slate-500">This browser can't show notifications. Use the installed app, or Chrome or Edge.</p>
          ) : on ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
                <Check className="size-4" /> On
              </span>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => {
                const sent = await sendTestPush()
                return sent ? 'Test sent — it should appear in a few seconds.' : 'No device got it. Turn notifications off and on again.'
              })}>
                Send a test
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(async () => {
                await disablePush()
                setOn(false)
                return 'Notifications turned off for this device.'
              })}>
                Turn off
              </Button>
            </div>
          ) : (
            <div className="mt-2">
              <Button size="sm" icon={BellRing} disabled={busy || on === null} onClick={() => void run(async () => {
                await enablePush()
                setOn(true)
                return "Done. This phone gets the household's reminders."
              })}>
                Turn on for this device
              </Button>
            </div>
          )}
          {message && (
            <p className={message.tone === 'ok' ? 'mt-2 text-sm text-emerald-700' : 'mt-2 text-sm text-rose-700'} role={message.tone === 'error' ? 'alert' : 'status'}>
              {message.text}
            </p>
          )}
        </div>
        {supported && on && (
          <Toggle
            checked={!hideAmounts}
            onChange={(v) => void run(async () => {
              await setHideAmounts(!v)
              setHide(!v)
              return v ? 'Amounts will show on this phone.' : 'Amounts are hidden on this phone.'
            })}
            label="Show amounts on this phone"
            description="Notifications appear on the lock screen. Turn off to show only what's due, not how much."
          />
        )}
        <Field
          label="Email summary"
          hint={
            digest === 'off'
              ? undefined
              : emailTo
                ? `Sent to ${emailTo}.`
                : 'Add your email in Profile above to get it.'
          }
        >
          <Select value={digest} onChange={(e) => updateReminderPrefs({ emailDigest: e.target.value as 'off' | 'daily' | 'weekly' })}>
            <option value="off">Off</option>
            <option value="daily">Daily — what's due in the next few days</option>
            <option value="weekly">Weekly — every Monday</option>
          </Select>
        </Field>
        <p className="text-xs text-slate-500">
          Phones get the household's shared items. Your email summary also includes your private items.
        </p>
      </div>
    </Card>
  )
}

/** Your own PIN: a button that opens the change form in a popup. */
/** Theme and text size, for this device only. */
function AppearanceCard() {
  const [appearance, setAppearance] = useAppearance()
  return (
    <Card>
      <CardHeader title="Appearance" icon={Palette} subtitle="Yours alone, on every device you use. Others in the household keep their own." />
      <div className="space-y-4 px-5 py-4">
        <Field label="Theme">
          <Chips<Theme>
            value={appearance.theme}
            onChange={(theme) => setAppearance({ ...appearance, theme })}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'Same as device' },
            ]}
          />
        </Field>
        <Field label="Text size">
          <Chips<TextSize>
            value={appearance.textSize}
            onChange={(textSize) => setAppearance({ ...appearance, textSize })}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'large', label: 'Large' },
            ]}
          />
        </Field>
      </div>
    </Card>
  )
}

/** Colour themes, each shown as a small preview of the app in that theme. Per device, like Appearance. */
function ThemesCard() {
  const [appearance, setAppearance] = useAppearance()
  const groups = [
    { menu: 'dark' as const, title: 'Bold', hint: 'Dark menu' },
    { menu: 'light' as const, title: 'Light', hint: 'Pale menu' },
  ]
  return (
    <Card>
      <CardHeader title="Themes" icon={Brush} subtitle="Colours for buttons, links, the menu and the page. Yours alone, on every device." />
      <div role="radiogroup" aria-label="Colour theme" className="space-y-4 px-5 py-4">
        {groups.map((g) => (
          <div key={g.menu}>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              {g.title} <span className="font-normal normal-case tracking-normal text-slate-400">· {g.hint}</span>
            </p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {palettes
                .filter((p) => p.menu === g.menu)
                .map((p) => (
                  <ThemeOption key={p.id} palette={p} on={appearance.palette === p.id} onPick={() => setAppearance({ ...appearance, palette: p.id })} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** A tiny version of the app in one theme: menu, page, a highlighted row and a button. */
function ThemeOption({ palette: p, on, onPick }: { palette: (typeof palettes)[number]; on: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-label={p.name}
      data-palette={p.id}
      onClick={onPick}
      className={cx('overflow-hidden rounded-xl bg-white text-left ring-1 transition', on ? 'ring-2 ring-brand-600' : 'ring-slate-200 hover:ring-slate-300')}
    >
      <span className="flex h-20 bg-slate-50" aria-hidden>
        <span className="flex w-7 flex-col items-center gap-1.5 border-r border-(--side-line) bg-(--side-bg) pt-2">
          <span className="size-2 rounded-sm bg-(--side-accent)" />
          <span className="h-1.5 w-4 rounded-sm bg-(--side-active)" />
          <span className="h-1 w-3 rounded-full bg-(--side-muted) opacity-60" />
          <span className="h-1 w-3 rounded-full bg-(--side-muted) opacity-60" />
        </span>
        <span className="flex flex-1 flex-col gap-1.5 p-2">
          <span className="h-1.5 w-10 rounded-full bg-slate-300" />
          <span className="flex items-center gap-1 rounded-md bg-white px-1.5 py-1 ring-1 ring-slate-200">
            <span className="size-2 rounded-full bg-brand-500" />
            <span className="h-1 w-8 rounded-full bg-slate-200" />
          </span>
          <span className="mt-auto flex items-center justify-between">
            <span className="h-1 w-6 rounded-full bg-brand-600" />
            <span className="rounded bg-brand-600 px-2 py-0.5 text-[8px] font-semibold text-white">Pay</span>
          </span>
        </span>
      </span>
      <span className="flex items-start justify-between gap-2 border-t border-slate-100 px-3 py-2">
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-slate-900">{p.name}</span>
          <span className="block text-xs text-slate-500">{p.mood}</span>
        </span>
        {on && <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand-600" />}
      </span>
    </button>
  )
}

function TourCard() {
  const navigate = useNavigate()
  return (
    <Card>
      <CardHeader title="Product tour" icon={Compass} subtitle="A one-minute look around the app." />
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-sm text-slate-600">New here, or want a refresher?</p>
        <Button variant="secondary" icon={Compass} onClick={() => navigate('/?tour=1')}>
          Take the tour
        </Button>
      </div>
    </Card>
  )
}

function PinCard() {
  const [open, setOpen] = useState(false)
  return (
    <Card>
      <CardHeader title="Your PIN" icon={KeyRound} subtitle="Opens your profile. Only you can change it." />
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <p className="text-sm text-slate-600">Forgot it? Use “Switch profile”, pick your profile and tap “Forgot PIN?”.</p>
        <Button variant="secondary" icon={KeyRound} onClick={() => setOpen(true)}>
          Change PIN
        </Button>
      </div>
      {open && <ChangePinModal onClose={() => setOpen(false)} />}
    </Card>
  )
}

/** Changes the open profile's own PIN — the admin's included, never anyone else's. */
function ChangePinModal({ onClose }: { onClose: () => void }) {
  const { changeMyPin } = useStore()
  const [current, setCurrent] = useState('')
  const [pin, setPin] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 4)
  const pinProps = { type: 'password', inputMode: 'numeric' as const, maxLength: 4, placeholder: '••••', className: 'tracking-[0.5em]' }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!/^\d{4}$/.test(current)) return setError('Enter your current 4-digit PIN.')
    if (!/^\d{4}$/.test(pin)) return setError('Enter a new PIN of exactly 4 digits.')
    if (pin !== confirm) return setError('New PIN and Confirm new PIN do not match. Please enter the same PIN in both fields.')
    if (pin === current) return setError('Your new PIN must be different from your current PIN.')
    setBusy(true)
    try {
      await changeMyPin(current, pin)
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the PIN.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Change your PIN"
      description={done ? undefined : 'Enter your current PIN, then choose a new 4-digit PIN.'}
      footer={
        done ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="change-pin" disabled={busy}>
              {busy ? 'Saving…' : 'Change PIN'}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p className="flex items-center gap-2 text-sm text-emerald-700" role="status">
          <Check className="size-4" /> PIN changed. Use the new one next time you open your profile.
        </p>
      ) : (
        <form id="change-pin" onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
          <Field label="Current PIN">
            <Input {...pinProps} autoComplete="current-password" value={current} onChange={(e) => setCurrent(digits(e.target.value))} autoFocus aria-label="Current PIN" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="New PIN">
              <Input {...pinProps} autoComplete="new-password" value={pin} onChange={(e) => setPin(digits(e.target.value))} aria-label="New PIN" />
            </Field>
            <Field label="Confirm new PIN">
              <Input {...pinProps} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(digits(e.target.value))} aria-label="Confirm new PIN" />
            </Field>
          </div>
          {error && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  )
}

/** Members: the login is the admin's to manage. */
function LoginManagedCard() {
  const { session } = useAuth()
  const { raw } = useStore()
  const admin = raw.users.find((u) => roleOf(u, raw) === 'admin')
  return (
    <Card>
      <CardHeader title="Login" icon={KeyRound} subtitle={<>Everyone signs in with {session?.email}</>} />
      <p className="px-5 py-4 text-sm text-slate-600">
        The login email and password are shared by the household and managed by {admin ? `${admin.name} (admin)` : 'the admin'}. Your own PIN is above.
      </p>
    </Card>
  )
}

export function Settings() {
  const { data, today, updateSettings, resetDemo, isAdmin } = useStore()
  const { mode: authMode } = useAuth()
  const user = useCurrentUser()
  const s = data.settings
  const [threshold, setThreshold] = useState<number | ''>(s.importantThreshold)
  const [confirmReset, setConfirmReset] = useState(false)

  const exportData = () => downloadFile(`kleanaspect-backup-${today}.json`, JSON.stringify(data, null, 2), 'application/json')

  return (
    <>
      <PageHeader title="Settings" description="Profile, dashboard preferences, notifications and privacy." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ProfileCard key={user.id} />
        <RemindersCard key={`reminders-${user.id}`} />

        <Card>
          <CardHeader title="Dashboard" icon={LayoutDashboard} subtitle={isAdmin ? 'What gets highlighted when you log in' : 'Set by the admin for the household.'} />
          <fieldset disabled={!isAdmin} className="grid grid-cols-1 gap-4 px-5 py-4 disabled:opacity-60 sm:grid-cols-2">
            <Field label="Important bill threshold (X)" hint={`Unpaid bills of ${money(Number(threshold) || 0)} or more are highlighted. Smaller bills still appear in the full list.`} className="sm:col-span-2">
              <MoneyInput
                value={threshold}
                onChange={(v) => {
                  setThreshold(v)
                  if (v !== '' && v >= 0) updateSettings({ importantThreshold: v })
                }}
              />
            </Field>
            <Field label="Highlight window" hint={`How early unpaid bills of ${money(s.importantThreshold)} or more get highlighted.`}>
              <Select value={s.importantWindowDays} onChange={(e) => updateSettings({ importantWindowDays: Number(e.target.value) })}>
                {[7, 14, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    Next {n} days
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Timeline range"
              hint={`How far ahead your dashboard's upcoming list looks. With ${s.timelineDays} days, anything due by ${formatDate(addDays(today, s.timelineDays))} is listed; a bill due after that appears once it's within ${s.timelineDays} days. Overdue items always show.`}
            >
              <Select value={s.timelineDays} onChange={(e) => updateSettings({ timelineDays: Number(e.target.value) })}>
                {[7, 14, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    Next {n} days
                  </option>
                ))}
              </Select>
            </Field>
          </fieldset>
        </Card>

        <Card>
          <CardHeader title="Household reminders" icon={Bell} subtitle={isAdmin ? undefined : 'Set by the admin for the household.'} />
          <fieldset disabled={!isAdmin} className="space-y-4 px-5 py-4 disabled:opacity-60">
            <Field label="Reminder time" hint={`When phones get the day's reminders, in the household's time zone (${s.timezone}). Bills with their own time keep it.`}>
              <Input
                type="time"
                value={s.reminderTime ?? '09:00'}
                onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && updateSettings({ reminderTime: e.target.value })}
                className="w-36"
              />
            </Field>
            <Field label="Default reminder timing for new items">
              <ReminderDaysPicker value={s.defaultReminderDays} onChange={(v) => updateSettings({ defaultReminderDays: v })} />
            </Field>
            <Toggle checked={s.channels.inApp} onChange={(v) => updateSettings({ channels: { ...s.channels, inApp: v } })} label="In-app notifications" />
            <Toggle checked={s.channels.email} onChange={(v) => updateSettings({ channels: { ...s.channels, email: v } })} label="Email notifications" />
            <Field label="Default email summary" hint="For anyone who hasn't chosen their own in Your reminders.">
              <Select value={s.emailDigest} onChange={(e) => updateSettings({ emailDigest: e.target.value as typeof s.emailDigest })} disabled={!s.channels.email}>
                <option value="off">Off — individual reminders only</option>
                <option value="daily">Daily summary</option>
                <option value="weekly">Weekly summary (Mondays)</option>
              </Select>
            </Field>
          </fieldset>
        </Card>

        <Card>
          <CardHeader title="Privacy" icon={ShieldCheck} />
          <div className="space-y-3 px-5 py-4 text-sm text-slate-600">
            <p>
              <strong className="text-slate-800">Shared by default.</strong> Everyone in the household sees bills, subscriptions, vehicles, savings and UPI payments, with who owns each and who is responsible.
            </p>
            <p>
              <strong className="text-slate-800">Private when you want.</strong> Tick <em>Private</em> when adding something and only you will see it — not other members, not even the admin.
            </p>
            <p>Each person opens their own profile with a 4-digit PIN. The app locks after 5 minutes without use.</p>
            <p>We never ask for bank logins or connect to your accounts.</p>
          </div>
        </Card>

        <AppearanceCard />
        <ThemesCard />
        <TourCard />
        <PinCard />
        <BiometricCard />
        {authMode === 'supabase' && isAdmin && <PasswordCard />}
        {authMode === 'supabase' && !isAdmin && <LoginManagedCard />}

        <Card className="lg:col-span-2">
          <CardHeader title="Your data" icon={Database} />
          <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-600">Download a full backup (JSON) or any list as a spreadsheet (CSV). Each page also has its own Export button.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={Download} onClick={exportData}>
                Full backup (JSON)
              </Button>
              <ExportMenu
                label="CSV"
                options={[
                  { label: 'Bills', run: () => exportBills(data, today) },
                  { label: 'All payments', run: () => exportPayments(data, today) },
                  { label: 'Subscriptions', run: () => exportSubscriptions(data, today) },
                  { label: 'UPI payments', run: () => exportUpiTransactions(data, today) },
                  { label: 'Vehicles', run: () => exportVehicles(data, today) },
                  { label: 'Fuel log', run: () => exportFuelLogs(data, today) },
                  { label: 'Service history', run: () => exportMaintenance(data, today) },
                  { label: 'Savings goals & SIPs', run: () => exportSavingsGoals(data, today) },
                  { label: 'Savings contributions', run: () => exportSavingsTransactions(data, today) },
                ]}
              />
              {authMode === 'supabase' ? null : confirmReset ? (
                <>
                  <Button variant="danger" onClick={() => (resetDemo(), setConfirmReset(false), setThreshold(1000))}>
                    Yes, reset demo data
                  </Button>
                  <Button variant="ghost" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </Button>
                </>
              ) : (
                <Button variant="secondary" icon={RotateCcw} onClick={() => setConfirmReset(true)}>
                  Reset demo data
                </Button>
              )}
            </div>
          </div>
        </Card>

        {authMode === 'supabase' && isAdmin && <DeleteAccountCard onBackup={exportData} />}
      </div>
    </>
  )
}
