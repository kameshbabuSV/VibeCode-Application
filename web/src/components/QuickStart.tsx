import { Car, Check, CheckCircle2, Circle, FileSpreadsheet, Receipt, Repeat, Sparkles, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { addMonths, dayOfMonth } from '../lib/dates'
import { currencyInfo } from '../lib/locale'
import { useStore } from '../store/AppStore'
import { useAuth } from '../store/Auth'
import type { BillCategory, BillingCycle, Frequency, ISODate, SubscriptionCategory } from '../types'
import { AddMemberModal } from './forms'
import { Button, Card, Input, Modal, MoneyInput, Select, cx } from './ui'
import { VehicleFormModal } from './vehicleForms'

// First days with the app: a short checklist on the dashboard, with one-tap templates for the
// bills and subscriptions most households have. Everything stays editable afterwards.

interface BillTemplate {
  key: string
  name: string
  category: BillCategory
  /** Variable bills (electricity, card) are entered as an estimate. */
  variable?: boolean
  frequency: Frequency
  emoji: string
}

export const billTemplates: BillTemplate[] = [
  { key: 'rent', name: 'Rent', category: 'housing', frequency: 'monthly', emoji: '🏠' },
  { key: 'electricity', name: 'Electricity', category: 'utilities', variable: true, frequency: 'monthly', emoji: '💡' },
  { key: 'water', name: 'Water', category: 'utilities', variable: true, frequency: 'monthly', emoji: '🚰' },
  { key: 'gas', name: 'Gas cylinder / piped gas', category: 'utilities', variable: true, frequency: 'monthly', emoji: '🔥' },
  { key: 'mobile', name: 'Mobile recharge', category: 'mobile', frequency: 'monthly', emoji: '📱' },
  { key: 'broadband', name: 'Broadband / Wi-Fi', category: 'internet', frequency: 'monthly', emoji: '🌐' },
  { key: 'maintenance', name: 'Society maintenance', category: 'housing', frequency: 'monthly', emoji: '🏢' },
  { key: 'help', name: 'House help', category: 'housing', frequency: 'monthly', emoji: '🧹' },
  { key: 'card', name: 'Credit card bill', category: 'credit-card', variable: true, frequency: 'monthly', emoji: '💳' },
  { key: 'emi', name: 'Loan EMI', category: 'loan', frequency: 'monthly', emoji: '🏦' },
  { key: 'insurance', name: 'Insurance premium', category: 'insurance', frequency: 'yearly', emoji: '🛡️' },
  { key: 'school', name: 'School / tuition fees', category: 'education', frequency: 'quarterly', emoji: '🎒' },
]

interface SubTemplate {
  key: string
  name: string
  category: SubscriptionCategory
  cycle: BillingCycle
  /** A typical Indian price, only as a starting point. */
  price: number
}

export const subscriptionTemplates: SubTemplate[] = [
  { key: 'netflix', name: 'Netflix', category: 'entertainment', cycle: 'monthly', price: 649 },
  { key: 'prime', name: 'Amazon Prime', category: 'shopping', cycle: 'yearly', price: 1499 },
  { key: 'hotstar', name: 'JioHotstar', category: 'entertainment', cycle: 'quarterly', price: 299 },
  { key: 'youtube', name: 'YouTube Premium', category: 'entertainment', cycle: 'monthly', price: 149 },
  { key: 'spotify', name: 'Spotify', category: 'music', cycle: 'monthly', price: 139 },
  { key: 'google-one', name: 'Google One', category: 'cloud', cycle: 'monthly', price: 130 },
  { key: 'icloud', name: 'iCloud+', category: 'cloud', cycle: 'monthly', price: 75 },
  { key: 'swiggy', name: 'Swiggy One', category: 'shopping', cycle: 'quarterly', price: 249 },
  { key: 'zomato', name: 'Zomato Gold', category: 'shopping', cycle: 'quarterly', price: 149 },
  { key: 'gym', name: 'Gym membership', category: 'fitness', cycle: 'monthly', price: 1500 },
]

/** The next date (today or later) falling on `day` of a month. */
export function nextOnDay(today: ISODate, day: number): ISODate {
  const thisMonth = addMonths(today, 0, day)
  return thisMonth >= today ? thisMonth : addMonths(today, 1, day)
}

const dismissKey = (account: string, profile: string) => `life-maintenance:quickstart-hidden:${account}:${profile}`

/** Dashboard checklist for new households. Hides itself once the basics are in, or when dismissed. */
export function QuickStart() {
  const { data } = useStore()
  const { session } = useAuth()
  const key = dismissKey(session?.accountId ?? '', data.currentUserId)
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1')
  const [open, setOpen] = useState<'bills' | 'subs' | 'vehicle' | 'member' | null>(null)

  const steps = [
    { id: 'bills' as const, done: data.bills.length > 0, icon: Receipt, title: 'Add your regular bills', text: 'Rent, electricity, mobile, EMIs — pick from a list.' },
    { id: 'subs' as const, done: data.subscriptions.length > 0, icon: Repeat, title: 'Add subscriptions', text: 'Netflix, Prime, YouTube… and when they renew.' },
    { id: 'vehicle' as const, done: data.vehicles.length > 0, icon: Car, title: 'Add a vehicle', text: 'Service, insurance and PUC reminders.' },
  ]
  // Not part of setting up: many people use the app alone, and importing UPI statements is a month-end job.
  const extras = [
    { id: 'member' as const, done: data.users.length > 1, icon: UserPlus, title: 'Invite your household', text: 'Only if others share the bills. Each person gets their own profile and PIN.' },
    { id: 'upi' as const, done: data.upiTransactions.length > 0, icon: FileSpreadsheet, title: 'Import a UPI statement', text: 'At month end, see where the money went.' },
  ]
  const doneCount = steps.filter((s) => s.done).length
  if (hidden || doneCount === steps.length) return null
  const openExtras = extras.filter((x) => !x.done)

  const hide = () => {
    localStorage.setItem(key, '1')
    setHidden(true)
  }

  return (
    <Card className="mb-6 border-brand-200">
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-slate-900">
            <Sparkles className="size-4 text-brand-500" /> Get set up
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">
            {doneCount} of {steps.length} done. A few minutes now and the app reminds you of everything later.
          </p>
        </div>
        <button type="button" onClick={hide} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Hide checklist" title="Hide checklist">
          <X className="size-4" />
        </button>
      </div>
      <div className="mx-5 mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ul className="grid grid-cols-1 gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map((s) => item(s, false))}
      </ul>
      {openExtras.length > 0 && (
        <div className="border-t border-slate-100 px-4 pb-4 pt-3">
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Optional — whenever you need them</p>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{openExtras.map((s) => item(s, true))}</ul>
        </div>
      )}
      {open === 'bills' && <QuickBillsModal onClose={() => setOpen(null)} />}
      {open === 'subs' && <QuickSubscriptionsModal onClose={() => setOpen(null)} />}
      {open === 'vehicle' && <VehicleFormModal onClose={() => setOpen(null)} />}
      <AddMemberModal open={open === 'member'} onClose={() => setOpen(null)} />
    </Card>
  )

  function item(s: (typeof steps)[number] | (typeof extras)[number], optional: boolean) {
    const body = (
      <>
        {s.done ? (
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" />
        ) : optional ? (
          <s.icon className="mt-0.5 size-5 shrink-0 text-slate-300" />
        ) : (
          <Circle className="mt-0.5 size-5 shrink-0 text-slate-300" />
        )}
        <span className="min-w-0">
          <span className={cx('flex items-center gap-1.5 text-sm font-medium', s.done ? 'text-slate-500 line-through' : 'text-slate-900')}>
            {!optional && <s.icon className="size-4 text-slate-400" />} {s.title}
          </span>
          <span className="block text-xs text-slate-500">{s.text}</span>
        </span>
      </>
    )
    const cls = cx(
      'flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left hover:border-brand-300 hover:bg-brand-50/40',
      optional ? 'border-dashed border-slate-200' : 'border-slate-200',
    )
    return (
      <li key={s.id}>
        {s.id === 'upi' ? (
          <Link to="/upi" className={cls}>
            {body}
          </Link>
        ) : (
          <button type="button" className={cls} onClick={() => setOpen(s.id)}>
            {body}
          </button>
        )}
      </li>
    )
  }
}

// ---------------------------------------------------------------- Bills

interface BillDraft {
  amount: number | ''
  day: number
}

/** Pick several common bills at once; each needs only an amount and a due day. */
export function QuickBillsModal({ onClose }: { onClose: () => void }) {
  const { data, today, saveBill } = useStore()
  const symbol = currencyInfo(data.settings.currency).symbol
  const existing = new Set(data.bills.map((b) => b.name.toLowerCase()))
  const [picked, setPicked] = useState<Record<string, BillDraft>>({})
  const [error, setError] = useState('')
  const toggle = (key: string) =>
    setPicked((p) => {
      const next = { ...p }
      if (next[key]) delete next[key]
      else next[key] = { amount: '', day: dayOfMonth(today) }
      return next
    })
  const chosen = billTemplates.filter((t) => picked[t.key])

  const save = () => {
    if (!chosen.length) return setError('Pick at least one bill.')
    const missing = chosen.find((t) => picked[t.key].amount === '' || Number(picked[t.key].amount) <= 0)
    if (missing) return setError(`Enter an amount for ${missing.name}${missing.variable ? ' (a rough estimate is fine)' : ''}.`)
    for (const t of chosen) {
      const d = picked[t.key]
      saveBill({
        name: t.name,
        category: t.category,
        amountType: t.variable ? 'variable' : 'fixed',
        amount: Number(d.amount),
        recurrence: { frequency: t.frequency, startDate: nextOnDay(today, d.day) },
        paymentMethod: t.category === 'loan' ? 'auto-debit' : undefined,
        reminderDaysBefore: data.settings.defaultReminderDays,
        priority: t.category === 'housing' || t.category === 'loan' || t.category === 'credit-card' ? 'high' : 'normal',
        status: 'active',
        ownerUserId: data.currentUserId,
        responsibleUserId: data.currentUserId,
      })
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add your regular bills"
      description="Tick the ones you pay, then fill in the amount and the day of the month it's due. You can fine-tune each bill later."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Check} onClick={save}>
            Add {chosen.length || ''} bill{chosen.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <ul className="grid grid-cols-1 gap-2">
        {billTemplates.map((t) => {
          const d = picked[t.key]
          const have = existing.has(t.name.toLowerCase())
          return (
            <li key={t.key} className={cx('rounded-xl border px-3 py-2.5', d ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200')}>
              <label className="flex cursor-pointer items-center gap-3">
                <input type="checkbox" checked={!!d} onChange={() => toggle(t.key)} className="size-4 accent-brand-600" />
                <span className="text-lg" aria-hidden>
                  {t.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{t.name}</span>
                  <span className="block text-xs text-slate-500">
                    {t.frequency === 'monthly' ? 'Monthly' : t.frequency === 'quarterly' ? 'Every 3 months' : 'Yearly'}
                    {t.variable ? ' · amount varies' : ''}
                    {have ? ' · you already have one' : ''}
                  </span>
                </span>
              </label>
              {d && (
                <div className="mt-2 grid grid-cols-2 gap-2 pl-7">
                  <MoneyInput
                    symbol={symbol}
                    value={d.amount}
                    onChange={(v) => setPicked((p) => ({ ...p, [t.key]: { ...p[t.key], amount: v } }))}
                    placeholder={t.variable ? 'Usual amount' : 'Amount'}
                    aria-label={`${t.name} amount`}
                  />
                  <Select value={d.day} onChange={(e) => setPicked((p) => ({ ...p, [t.key]: { ...p[t.key], day: Number(e.target.value) } }))} aria-label={`${t.name} due day`}>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        Due on day {n}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    </Modal>
  )
}

// ---------------------------------------------------------------- Subscriptions

interface SubDraft {
  price: number | ''
  cycle: BillingCycle
  next: ISODate
}

/** Pick several subscriptions at once; prices start at typical values and are editable. */
export function QuickSubscriptionsModal({ onClose }: { onClose: () => void }) {
  const { data, today, saveSubscription } = useStore()
  const symbol = currencyInfo(data.settings.currency).symbol
  const existing = new Set(data.subscriptions.map((s) => s.name.toLowerCase()))
  const [picked, setPicked] = useState<Record<string, SubDraft>>({})
  const [error, setError] = useState('')
  const chosen = subscriptionTemplates.filter((t) => picked[t.key])
  const toggle = (t: SubTemplate) =>
    setPicked((p) => {
      const next = { ...p }
      if (next[t.key]) delete next[t.key]
      else next[t.key] = { price: t.price, cycle: t.cycle, next: today }
      return next
    })
  const patch = (key: string, change: Partial<SubDraft>) => setPicked((p) => ({ ...p, [key]: { ...p[key], ...change } }))

  const save = () => {
    if (!chosen.length) return setError('Pick at least one subscription.')
    const missing = chosen.find((t) => picked[t.key].price === '')
    if (missing) return setError(`Enter the price for ${missing.name}.`)
    for (const t of chosen) {
      const d = picked[t.key]
      saveSubscription({
        name: t.name,
        category: t.category,
        price: Number(d.price),
        billingCycle: d.cycle,
        nextRenewalDate: d.next,
        autoRenew: 'yes',
        status: 'active',
        reminderDaysBefore: data.settings.defaultReminderDays,
        ownerUserId: data.currentUserId,
        responsibleUserId: data.currentUserId,
      })
    }
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add subscriptions"
      description="Tick what you pay for. Prices are typical ones — change them to what you actually pay, and set the next renewal date."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button icon={Check} onClick={save}>
            Add {chosen.length || ''} subscription{chosen.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <ul className="grid grid-cols-1 gap-2">
        {subscriptionTemplates.map((t) => {
          const d = picked[t.key]
          return (
            <li key={t.key} className={cx('rounded-xl border px-3 py-2.5', d ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200')}>
              <label className="flex cursor-pointer items-center gap-3">
                <input type="checkbox" checked={!!d} onChange={() => toggle(t)} className="size-4 accent-brand-600" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900">{t.name}</span>
                  <span className="block text-xs text-slate-500">{existing.has(t.name.toLowerCase()) ? 'You already have this one' : `Usually ${symbol}${t.price}`}</span>
                </span>
              </label>
              {d && (
                <div className="mt-2 grid grid-cols-1 gap-2 pl-7 sm:grid-cols-3">
                  <MoneyInput symbol={symbol} value={d.price} onChange={(v) => patch(t.key, { price: v })} aria-label={`${t.name} price`} />
                  <Select value={d.cycle} onChange={(e) => patch(t.key, { cycle: e.target.value as BillingCycle })} aria-label={`${t.name} billing cycle`}>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Every 3 months</option>
                    <option value="half-yearly">Every 6 months</option>
                    <option value="yearly">Yearly</option>
                  </Select>
                  <Input type="date" value={d.next} min={today} onChange={(e) => patch(t.key, { next: e.target.value })} aria-label={`${t.name} next renewal`} title="Next renewal" />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    </Modal>
  )
}
