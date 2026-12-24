import { Car, Check, CheckCircle2, ChevronDown, Circle, FileSpreadsheet, Plus, Receipt, Repeat, Sparkles, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { addMonths, dayOfMonth } from '../lib/dates'
import { money } from '../lib/format'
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
  /** Usual due day of the month, used when the bill is added in one tap (editable later). */
  day: number
  /** Shown first, as a tile, on the starter card. */
  common?: boolean
}

export const billTemplates: BillTemplate[] = [
  { key: 'rent', name: 'Rent', category: 'housing', frequency: 'monthly', emoji: '🏠', day: 5, common: true },
  { key: 'electricity', name: 'Electricity', category: 'utilities', variable: true, frequency: 'monthly', emoji: '💡', day: 15, common: true },
  { key: 'water', name: 'Water', category: 'utilities', variable: true, frequency: 'monthly', emoji: '🚰', day: 15 },
  { key: 'gas', name: 'Gas cylinder / piped gas', category: 'utilities', variable: true, frequency: 'monthly', emoji: '🔥', day: 20 },
  { key: 'mobile', name: 'Mobile recharge', category: 'mobile', frequency: 'monthly', emoji: '📱', day: 28, common: true },
  { key: 'broadband', name: 'Broadband / Wi-Fi', category: 'internet', frequency: 'monthly', emoji: '🌐', day: 10, common: true },
  { key: 'maintenance', name: 'Society maintenance', category: 'housing', frequency: 'monthly', emoji: '🏢', day: 10, common: true },
  { key: 'help', name: 'House help', category: 'housing', frequency: 'monthly', emoji: '🧹', day: 1 },
  { key: 'card', name: 'Credit card bill', category: 'credit-card', variable: true, frequency: 'monthly', emoji: '💳', day: 20, common: true },
  { key: 'emi', name: 'Loan EMI', category: 'loan', frequency: 'monthly', emoji: '🏦', day: 5 },
  { key: 'insurance', name: 'Insurance premium', category: 'insurance', frequency: 'yearly', emoji: '🛡️', day: 1 },
  { key: 'school', name: 'School / tuition fees', category: 'education', frequency: 'quarterly', emoji: '🎒', day: 10 },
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

  // Each person's own checklist, ticked only by what they add themselves. Bills someone else set up,
  // even ones given to them, don't count: they may still have bills of their own to add.
  const me = data.currentUserId
  const addedByMe = (r: { createdByUserId: string }) => r.createdByUserId === me
  const forMe = data.bills.filter((b) => !addedByMe(b) && (b.ownerUserId === me || b.responsibleUserId === me))
  const setUpBy = forMe.length ? (data.users.find((u) => u.id === forMe[0].createdByUserId)?.name.split(' ')[0] ?? 'Someone') : ''
  const othersBills = data.bills.some((b) => !addedByMe(b))
  const steps = [
    {
      id: 'bills' as const,
      done: data.bills.some(addedByMe),
      icon: Receipt,
      title: 'Add your regular bills',
      text: forMe.length
        ? `${setUpBy} set up ${forMe.length === 1 ? `${forMe[0].name}` : `${forMe.length} bills`} for you. Add any others you pay: mobile, card, EMIs…`
        : othersBills
          ? 'Shared ones are already here. Add the ones you pay: mobile, card, EMIs…'
          : 'Rent, electricity, mobile, EMIs — pick from a list.',
    },
    { id: 'subs' as const, done: data.subscriptions.some(addedByMe), icon: Repeat, title: 'Add subscriptions', text: 'Netflix, Prime, YouTube… and when they renew.' },
    { id: 'vehicle' as const, done: data.vehicles.some(addedByMe), icon: Car, title: 'Add a vehicle', text: 'Service, insurance and PUC reminders.' },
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

// ---------------------------------------------------------------- Starter (empty account)

const starterKey = (account: string, what: 'done' | 'open') => `life-maintenance:starter-${what}:${account}`

/**
 * A new household's first screen: a list of common bills to add one by one. It shows while the household has
 * nothing yet, stays open while bills are being added from it, and goes once they tap Done (or Skip).
 */
export function useStarter() {
  const { data } = useStore()
  const { session } = useAuth()
  const account = session?.accountId ?? ''
  const [done, setDone] = useState(() => localStorage.getItem(starterKey(account, 'done')) === '1')
  const empty = data.bills.length === 0 && data.subscriptions.length === 0
  const open = localStorage.getItem(starterKey(account, 'open')) === '1'
  const finish = () => {
    localStorage.setItem(starterKey(account, 'done'), '1')
    localStorage.removeItem(starterKey(account, 'open'))
    setDone(true)
  }
  const keepOpen = () => localStorage.setItem(starterKey(account, 'open'), '1')
  return { show: !done && (empty || open), finish, keepOpen }
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`

/** Common bills as a list: tap Add, type the amount, Save. One bill at a time, nothing else to learn. */
export function StarterCard({ onFinish, onAdded }: { onFinish: () => void; onAdded: () => void }) {
  const { data, today, saveBill } = useStore()
  const symbol = currencyInfo(data.settings.currency).symbol
  const [more, setMore] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [amount, setAmount] = useState<number | ''>('')
  const [day, setDay] = useState(1)
  const [nextDate, setNextDate] = useState<ISODate>(today)
  const [error, setError] = useState('')
  const added = new Map(data.bills.map((b) => [b.name, b]))
  const rows = billTemplates.filter((t) => t.common || more)

  const start = (t: BillTemplate) => {
    setEditing(t.key)
    setAmount('')
    setDay(t.day)
    setNextDate(nextOnDay(today, t.day))
    setError('')
  }
  const save = (t: BillTemplate) => {
    if (amount === '' || amount <= 0) return setError(t.variable ? 'Enter the usual amount (a rough figure is fine).' : 'Enter the amount.')
    saveBill({
      name: t.name,
      category: t.category,
      amountType: t.variable ? 'variable' : 'fixed',
      amount,
      recurrence: { frequency: t.frequency, startDate: t.frequency === 'monthly' ? nextOnDay(today, day) : nextDate },
      paymentMethod: t.category === 'loan' ? 'auto-debit' : undefined,
      reminderDaysBefore: data.settings.defaultReminderDays,
      priority: t.category === 'housing' || t.category === 'loan' || t.category === 'credit-card' ? 'high' : 'normal',
      status: 'active',
      ownerUserId: data.currentUserId,
      responsibleUserId: data.currentUserId,
    })
    onAdded()
    setEditing(null)
  }
  const count = billTemplates.filter((t) => added.has(t.name)).length

  return (
    <Card className="mb-6">
      <div role="region" aria-label="Add your monthly bills">
        <div className="px-4 pt-5 sm:px-5">
          <h2 className="text-lg font-semibold text-slate-900">Add your monthly bills</h2>
          <p className="mt-1 text-sm text-slate-500">Tap Add, enter the amount, and you’ll be reminded before each one is due.</p>
        </div>
        <ul className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
          {rows.map((t) => {
            const bill = added.get(t.name)
            const isOpen = editing === t.key
            return (
              <li key={t.key} className={cx('px-4 sm:px-5', isOpen && 'bg-brand-50/40')}>
                <div className="flex min-h-14 items-center gap-3 py-2">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{t.name}</span>
                    {bill ? (
                      <span className="flex items-center gap-1 text-sm text-emerald-700">
                        <CheckCircle2 className="size-4" /> {money(bill.amount)} · added
                      </span>
                    ) : (
                      <span className="block text-xs text-slate-500">{t.frequency === 'monthly' ? 'Every month' : t.frequency === 'quarterly' ? 'Every 3 months' : 'Every year'}</span>
                    )}
                  </span>
                  {!bill && !isOpen && (
                    <Button variant="secondary" size="sm" icon={Plus} onClick={() => start(t)} aria-label={`Add ${t.name}`}>
                      Add
                    </Button>
                  )}
                </div>
                {isOpen && (
                  <div className="pb-4">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">{t.variable ? 'Usual amount' : 'Amount'}</span>
                        <MoneyInput symbol={symbol} value={amount} onChange={setAmount} autoFocus aria-label={`${t.name} amount`} placeholder="0" onKeyDown={(e) => e.key === 'Enter' && save(t)} />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-slate-600">Due on</span>
                        {t.frequency === 'monthly' ? (
                          <Select value={day} onChange={(e) => setDay(Number(e.target.value))} aria-label={`${t.name} due day`}>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                              <option key={n} value={n}>
                                {ordinal(n)} of the month
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <Input type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} aria-label={`${t.name} next due date`} />
                        )}
                      </label>
                    </div>
                    {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
                    <div className="mt-3 flex gap-2">
                      <Button className="flex-1 sm:flex-none" icon={Check} onClick={() => save(t)}>
                        Save
                      </Button>
                      <Button variant="ghost" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        {!more && (
          <button type="button" onClick={() => setMore(true)} className="flex w-full items-center justify-center gap-1 px-4 py-3 text-sm font-medium text-brand-600 hover:bg-slate-50">
            <ChevronDown className="size-4" /> Show more bills
          </button>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-4 sm:px-5">
          <p className="text-sm text-slate-500">{count ? `${count} bill${count === 1 ? '' : 's'} added` : 'You can add more any time.'}</p>
          {count ? (
            <Button onClick={onFinish}>Done</Button>
          ) : (
            <Button variant="ghost" onClick={onFinish}>
              Skip for now
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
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
  const me = data.currentUserId
  const firstName = (id: string) => data.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'Someone'
  const sameName = (name: string) => data.bills.filter((b) => b.name.toLowerCase() === name.toLowerCase())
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
        // Someone else already has one (their mobile, say): name this one after you so the two are told apart.
        name: sameName(t.name).length ? `${t.name} (${firstName(me)})` : t.name,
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
          const same = sameName(t.name)
          const mineToo = same.some((b) => b.ownerUserId === me || b.responsibleUserId === me)
          const theirs = same.find((b) => b.responsibleUserId !== me)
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
                    {mineToo ? ' · you already have one' : theirs ? ` · ${firstName(theirs.responsibleUserId)} has one — add yours if it’s separate` : ''}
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
  const holder = (name: string) => data.subscriptions.find((x) => x.name.toLowerCase() === name.toLowerCase())
  const firstName = (id: string) => data.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'Someone'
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
                  <span className="block text-xs text-slate-500">{(() => {
                    const h = holder(t.name)
                    if (!h) return `Usually ${symbol}${t.price}`
                    return h.ownerUserId === data.currentUserId || h.responsibleUserId === data.currentUserId ? 'You already have this one' : `${firstName(h.responsibleUserId)} already has this one`
                  })()}</span>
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
