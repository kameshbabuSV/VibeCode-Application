import { ExportMenu } from '../components/ExportMenu'
import { downloadFile, exportBills, exportFuelLogs, exportMaintenance, exportPayments, exportSavingsGoals, exportSavingsTransactions, exportSubscriptions, exportUpiTransactions, exportVehicles } from '../lib/export'
import { Bell, Check, Database, Download, KeyRound, LayoutDashboard, RotateCcw, ShieldCheck, Trash2, User } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { AvatarPicker, type AvatarDraft } from '../components/AvatarPicker'
import { NewPasswordFields, PasswordInput, newPasswordError } from '../components/PasswordFields'
import { Button, Card, CardHeader, Field, Input, MoneyInput, PageHeader, ReminderDaysPicker, Select, Toggle } from '../components/ui'
import { addDays, formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { currencies, currencyInfo, relationships, timezoneForCurrency } from '../lib/locale'
import { useCurrentUser, useStore } from '../store/AppStore'
import { useAuth } from '../store/Auth'
import type { CurrencyCode } from '../types'

/** Edit the current profile. Time zone isn't shown: it follows the chosen currency. */
function ProfileCard() {
  const { data, updateProfile } = useStore()
  const user = useCurrentUser()
  const [draft, setDraft] = useState<AvatarDraft>({ name: user.name, avatar: user.avatar, color: user.color })
  const [salary, setSalary] = useState<number | ''>(user.salary ?? '')
  const [currency, setCurrency] = useState<CurrencyCode>(data.settings.currency)
  // Members (not the account owner) also have a relationship and an optional reminder email.
  // The owner's email is the login and isn't edited here.
  const isMember = data.household?.members.find((m) => m.userId === user.id)?.role === 'member'
  const [relationship, setRelationship] = useState(user.relationship ?? 'Spouse')
  const [email, setEmail] = useState(user.email)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const dirty =
    draft.name !== user.name ||
    draft.avatar !== user.avatar ||
    draft.color !== user.color ||
    salary !== (user.salary ?? '') ||
    currency !== data.settings.currency ||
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
    updateProfile({
      profile: {
        name: draft.name.trim(),
        avatar: draft.avatar,
        color: draft.color,
        salary: salary === '' ? undefined : salary,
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
            <Field
              label="Currency"
              hint={tzChanges ? 'Your time zone will change to match this currency.' : 'Reminders use the time zone for this currency.'}
              className="sm:col-span-2"
            >
              <Select value={currency} onChange={(e) => edit(() => setCurrency(e.target.value as CurrencyCode))}>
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
  const { session, changePassword } = useAuth()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setDone(false)
    if (!current) return setError('Enter your current password.')
    const invalid = newPasswordError(password, confirm)
    if (invalid) return setError(invalid)
    if (password === current) return setError('The new password must be different from the current one.')
    setBusy(true)
    const err = await changePassword(current, password)
    setBusy(false)
    if (err) return setError(err)
    setError('')
    setCurrent('')
    setPassword('')
    setConfirm('')
    setDone(true)
  }

  return (
    <Card>
      <CardHeader title="Password" icon={KeyRound} subtitle={<>Signed in as {session?.email}</>} />
      <form onSubmit={submit} className="space-y-4 px-5 py-4" noValidate>
        <Field label="Current password">
          <PasswordInput value={current} onChange={setCurrent} autoComplete="current-password" />
        </Field>
        <NewPasswordFields password={password} confirm={confirm} onPassword={setPassword} onConfirm={setConfirm} />
        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">{error}</p>}
        {done && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Password changed. Use it next time you sign in.</p>}
        <div className="flex justify-end">
          <Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</Button>
        </div>
      </form>
    </Card>
  )
}

export function Settings() {
  const { data, raw, today, updateSettings, resetDemo } = useStore()
  const { mode: authMode } = useAuth()
  const user = useCurrentUser()
  const s = data.settings
  const [threshold, setThreshold] = useState<number | ''>(s.importantThreshold)
  const [confirmReset, setConfirmReset] = useState(false)

  const exportData = () => downloadFile(`life-maintenance-backup-${today}.json`, JSON.stringify(data, null, 2), 'application/json')

  return (
    <>
      <PageHeader title="Settings" description="Profile, dashboard preferences, notifications and privacy." />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <ProfileCard key={user.id} />

        <Card>
          <CardHeader title="Dashboard" icon={LayoutDashboard} subtitle="What gets highlighted when you log in" />
          <div className="grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-2">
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
          </div>
        </Card>

        <Card>
          <CardHeader title="Notifications" icon={Bell} />
          <div className="space-y-4 px-5 py-4">
            <Field label="Default reminder timing for new items">
              <ReminderDaysPicker value={s.defaultReminderDays} onChange={(v) => updateSettings({ defaultReminderDays: v })} />
            </Field>
            <Toggle checked={s.channels.inApp} onChange={(v) => updateSettings({ channels: { ...s.channels, inApp: v } })} label="In-app notifications" />
            <Toggle checked={s.channels.email} onChange={(v) => updateSettings({ channels: { ...s.channels, email: v } })} label="Email notifications" />
            <Field label="Email digest">
              <Select value={s.emailDigest} onChange={(e) => updateSettings({ emailDigest: e.target.value as typeof s.emailDigest })} disabled={!s.channels.email}>
                <option value="off">Off — individual reminders only</option>
                <option value="daily">Daily summary</option>
                <option value="weekly">Weekly summary (Mondays)</option>
              </Select>
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title="Privacy" icon={ShieldCheck} />
          <div className="space-y-3 px-5 py-4 text-sm text-slate-600">
            <p>
              <strong className="text-slate-800">One home, one view.</strong> Every profile on this login sees all bills, subscriptions, vehicles and savings goals in the household.
            </p>
            <p>Only someone who knows the login can see your data. Each item shows who owns it and who is responsible for it.</p>
            <p>We never ask for bank logins or connect to your accounts.</p>
          </div>
        </Card>

        {authMode === 'supabase' && <PasswordCard />}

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
              <Button variant="danger" icon={Trash2} disabled title="Not available in the mock">
                Delete account
              </Button>
            </div>
          </div>
          <p className="border-t border-slate-100 px-5 py-2 text-xs text-slate-400">
            Mock mode · {raw.bills.length} bills, {raw.subscriptions.length} subscriptions, {raw.payments.length} payments stored in this browser.
          </p>
        </Card>
      </div>
    </>
  )
}
