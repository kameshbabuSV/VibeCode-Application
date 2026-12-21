import { ReceiptPicker, uploadIfPicked } from './Receipts'
import { useState, type ReactNode } from 'react'
import { formatDateLong } from '../lib/dates'
import { billCategoryLabel, frequencyLabel, money, paymentMethodLabel, subscriptionCategoryLabel } from '../lib/format'
import { goalSaved, type OccurrenceView } from '../lib/selectors'
import { currencyInfo } from '../lib/locale'
import { MemberForm, emptyMember, toInput } from './MemberForm'
import { useStore } from '../store/AppStore'
import type {
  Bill,
  BillCategory,
  BillingCycle,
  Frequency,
  Id,
  ISODate,
  PaymentMethod,
  Priority,
  SavingsGoal,
  Subscription,
  SubscriptionCategory,
} from '../types'
import { Button, Field, Input, Modal, MoneyInput, ReminderDaysPicker, Select, Textarea, Toggle } from './ui'

/** Active profiles in the household (or just the current user). */
export function useMembers() {
  const { raw } = useStore()
  const active = raw.household?.members.filter((m) => m.status === 'active').map((m) => m.userId) ?? [raw.currentUserId]
  return raw.users.filter((u) => active.includes(u.id))
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{children}</p> : null
}

function MethodSelect({ value, onChange }: { value: PaymentMethod | ''; onChange: (v: PaymentMethod | '') => void }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value as PaymentMethod | '')}>
      <option value="">Not specified</option>
      {Object.entries(paymentMethodLabel).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </Select>
  )
}

// ============================================================== Bill form

export function BillFormModal({ open, onClose, bill, onSaved }: { open: boolean; onClose: () => void; bill?: Bill; onSaved?: (id: Id) => void }) {
  const { raw, today, saveBill } = useStore()
  const members = useMembers()

  const [name, setName] = useState(bill?.name ?? '')
  const [category, setCategory] = useState<BillCategory>(bill?.category ?? 'utilities')
  const [amountType, setAmountType] = useState<'fixed' | 'variable'>(bill?.amountType ?? 'fixed')
  const [amount, setAmount] = useState<number | ''>(bill?.amount ?? '')
  const [frequency, setFrequency] = useState<Frequency>(bill?.recurrence.frequency ?? 'monthly')
  const [intervalDays, setIntervalDays] = useState<number | ''>(bill?.recurrence.intervalDays ?? 30)
  const [startDate, setStartDate] = useState<ISODate>(bill?.recurrence.startDate ?? today)
  const [method, setMethod] = useState<PaymentMethod | ''>(bill?.paymentMethod ?? '')
  const [responsible, setResponsible] = useState<Id>(bill?.responsibleUserId ?? raw.currentUserId)
  const [reminders, setReminders] = useState<number[]>(bill?.reminderDaysBefore ?? raw.settings.defaultReminderDays)
  const [priority, setPriority] = useState<Priority>(bill?.priority ?? 'normal')
  const [notes, setNotes] = useState(bill?.notes ?? '')
  const [error, setError] = useState('')

  const submit = () => {
    if (!name.trim()) return setError('Give the bill a name.')
    if (amount === '' || amount <= 0) return setError(amountType === 'variable' ? 'Enter an estimated amount.' : 'Enter the bill amount.')
    if (frequency === 'custom' && (intervalDays === '' || intervalDays < 1)) return setError('Custom interval must be at least 1 day.')
    const id = saveBill(
      {
        name: name.trim(),
        category,
        amountType,
        amount,
        recurrence: { frequency, startDate, intervalDays: frequency === 'custom' ? Number(intervalDays) : undefined },
        paymentMethod: method || undefined,
        reminderDaysBefore: reminders,
        priority,
        notes: notes.trim() || undefined,
        status: bill?.status ?? 'active',
        ownerUserId: bill?.ownerUserId ?? raw.currentUserId,
        responsibleUserId: responsible,
      },
      bill?.id,
    )
    onSaved?.(id)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={bill ? `Edit ${bill.name}` : 'Add a bill'}
      description={bill ? 'Changes apply to future unpaid periods. Payment history is never rewritten.' : 'One-time or recurring. You can change a single period later without affecting the rest.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{bill ? 'Save changes' : 'Add bill'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Bill name" className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. House rent" autoFocus />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value as BillCategory)}>
            {Object.entries(billCategoryLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Amount type">
          <Select value={amountType} onChange={(e) => setAmountType(e.target.value as 'fixed' | 'variable')}>
            <option value="fixed">Fixed — same every time</option>
            <option value="variable">Variable — changes each period</option>
          </Select>
        </Field>
        <Field label={amountType === 'variable' ? 'Estimated amount' : 'Amount'} hint={amountType === 'variable' ? 'Update the actual amount when each bill arrives.' : undefined}>
          <MoneyInput value={amount} onChange={setAmount} placeholder="0" />
        </Field>
        <Field label="Frequency">
          <Select value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {Object.entries(frequencyLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={frequency === 'one-time' ? 'Due date' : 'First due date'} hint={frequency !== 'one-time' && frequency !== 'weekly' && frequency !== 'custom' ? 'Repeats on this day of the month.' : undefined}>
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        {frequency === 'custom' ? (
          <Field label="Repeat every (days)">
            <Input type="number" min={1} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value === '' ? '' : Number(e.target.value))} />
          </Field>
        ) : (
          <Field label="Payment method (optional)">
            <MethodSelect value={method} onChange={setMethod} />
          </Field>
        )}
        {frequency === 'custom' && (
          <Field label="Payment method (optional)">
            <MethodSelect value={method} onChange={setMethod} />
          </Field>
        )}
        <Field label="Priority">
          <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
          </Select>
        </Field>

        {members.length > 1 && (
          <Field label="Responsible for paying" hint="Everyone on this login can see the bill; this says whose job it is." className="sm:col-span-2">
            <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Remind me" className="sm:col-span-2">
          <ReminderDaysPicker value={reminders} onChange={setReminders} />
        </Field>
        <Field label="Notes (optional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Account number, landlord details, anything useful" />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ============================================================== Payment

export function PaymentModal({ view, onClose }: { view: OccurrenceView | null; onClose: () => void }) {
  return view ? <PaymentForm key={view.occurrence.id} view={view} onClose={onClose} /> : null
}

function PaymentForm({ view, onClose }: { view: OccurrenceView; onClose: () => void }) {
  const { raw, today, recordPayment } = useStore()
  const members = useMembers()
  const { bill, occurrence } = view
  const needsActual = occurrence.estimated && view.paid === 0
  const [actual, setActual] = useState<number | ''>(needsActual ? '' : occurrence.amountDue)
  const due = needsActual ? (actual === '' ? 0 : actual) : occurrence.amountDue
  const remaining = Math.max(due - view.paid, 0)
  const [amount, setAmount] = useState<number | ''>(needsActual ? '' : view.remaining)
  const [paidOn, setPaidOn] = useState<ISODate>(today)
  const [method, setMethod] = useState<PaymentMethod | ''>(bill.paymentMethod ?? '')
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [note, setNote] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const effectiveAmount = amount === '' && needsActual ? remaining : amount
  const isPartial = typeof effectiveAmount === 'number' && effectiveAmount < remaining

  const submit = async () => {
    if (needsActual && (actual === '' || actual <= 0)) return setError("Enter this period's actual bill amount.")
    if (effectiveAmount === '' || effectiveAmount <= 0) return setError('Enter the amount you paid.')
    if (paidOn > today) return setError("Payment date can't be in the future.")
    setBusy(true)
    let uploaded
    try {
      uploaded = await uploadIfPicked(receipt)
    } catch (e) {
      setBusy(false)
      return setError(`Receipt upload failed: ${e instanceof Error ? e.message : 'try again'}. Remove the receipt to save without it.`)
    }
    recordPayment({
      receipt: uploaded,
      occurrenceId: occurrence.id,
      amount: effectiveAmount,
      paidOn,
      method: method || undefined,
      paidByUserId: paidBy,
      note: note.trim() || undefined,
      actualAmount: needsActual ? Number(actual) : undefined,
    })
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record payment · ${bill.name}`}
      description={`Due ${formatDateLong(occurrence.dueDate)}${view.paid > 0 ? ` · ${money(view.paid)} already paid` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>{busy ? 'Uploading receipt…' : isPartial ? 'Record partial payment' : 'Mark as paid'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {needsActual && (
          <Field label="Actual bill amount" hint={`Estimated ${money(occurrence.amountDue)}. Only this period changes.`} className="sm:col-span-2">
            <MoneyInput
              value={actual}
              onChange={(v) => {
                setActual(v)
                setAmount(v)
              }}
              placeholder={String(occurrence.amountDue)}
              autoFocus
            />
          </Field>
        )}
        <Field label="Amount paid" hint={remaining > 0 ? `Remaining for this period: ${money(remaining)}` : undefined}>
          <MoneyInput value={amount} onChange={setAmount} autoFocus={!needsActual} />
        </Field>
        <Field label="Paid on">
          <Input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
        </Field>
        <Field label="Payment method">
          <MethodSelect value={method} onChange={setMethod} />
        </Field>
        <Field label="Paid by">
          <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {members.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === raw.currentUserId ? 'You' : u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Note (optional)" className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reference number, receipt details…" />
        </Field>
        <ReceiptPicker file={receipt} onChange={setReceipt} className="sm:col-span-2" />
      </div>
      {isPartial && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This is a partial payment. {money(remaining - (effectiveAmount as number))} will remain due for this period.
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">Payments are saved as separate history entries and never overwrite earlier ones.</p>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ============================================================== Occurrence exception

export function OccurrenceEditModal({ view, onClose }: { view: OccurrenceView | null; onClose: () => void }) {
  return view ? <OccurrenceEditForm key={view.occurrence.id} view={view} onClose={onClose} /> : null
}

function OccurrenceEditForm({ view, onClose }: { view: OccurrenceView; onClose: () => void }) {
  const { updateOccurrence } = useStore()
  const [amount, setAmount] = useState<number | ''>(view.occurrence.amountDue)
  const [dueDate, setDueDate] = useState(view.occurrence.dueDate)
  const [error, setError] = useState('')
  const submit = () => {
    if (amount === '' || amount <= 0) return setError('Amount must be greater than zero.')
    if (amount < view.paid) return setError(`Already ${money(view.paid)} paid for this period.`)
    updateOccurrence(view.occurrence.id, {
      amountDue: amount !== view.occurrence.amountDue ? amount : undefined,
      dueDate: dueDate !== view.occurrence.dueDate ? dueDate : undefined,
    })
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Change this period only"
      description={`${view.bill.name} · originally due ${formatDateLong(view.occurrence.dueDate)}. The rest of the schedule is unchanged.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Save exception</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount for this period">
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label="Due date for this period">
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ============================================================== Subscription form

export function SubscriptionFormModal({ open, onClose, sub, onSaved }: { open: boolean; onClose: () => void; sub?: Subscription; onSaved?: (id: Id) => void }) {
  const { raw, today, saveSubscription } = useStore()
  const members = useMembers()
  const [name, setName] = useState(sub?.name ?? '')
  const [category, setCategory] = useState<SubscriptionCategory>(sub?.category ?? 'entertainment')
  const [price, setPrice] = useState<number | ''>(sub?.price ?? '')
  const [cycle, setCycle] = useState<BillingCycle>(sub?.billingCycle ?? 'monthly')
  const [next, setNext] = useState<ISODate>(sub?.nextRenewalDate ?? today)
  const [method, setMethod] = useState<PaymentMethod | ''>(sub?.paymentMethod ?? '')
  const [autoRenew, setAutoRenew] = useState<'yes' | 'no' | 'unknown'>(sub?.autoRenew ?? 'yes')
  const [isTrial, setIsTrial] = useState(!!sub?.trialEndsOn)
  const [responsible, setResponsible] = useState<Id>(sub?.responsibleUserId ?? raw.currentUserId)
  const [reminders, setReminders] = useState<number[]>(sub?.reminderDaysBefore ?? raw.settings.defaultReminderDays)
  const [notes, setNotes] = useState(sub?.notes ?? '')
  const [error, setError] = useState('')

  const submit = () => {
    if (!name.trim()) return setError('Give the subscription a name.')
    if (price === '' || price < 0) return setError('Enter the price.')
    const id = saveSubscription(
      {
        name: name.trim(),
        category,
        price,
        billingCycle: cycle,
        nextRenewalDate: next,
        paymentMethod: method || undefined,
        autoRenew,
        status: sub?.status ?? 'active',
        trialEndsOn: isTrial ? next : undefined,
        reminderDaysBefore: reminders,
        notes: notes.trim() || undefined,
        ownerUserId: sub?.ownerUserId ?? raw.currentUserId,
        responsibleUserId: responsible,
      },
      sub?.id,
    )
    onSaved?.(id)
    onClose()
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={sub ? `Edit ${sub.name}` : 'Add a subscription'}
      description={sub ? 'Price changes are kept in the price history.' : 'Track renewals, trials and what you actually spend each month.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{sub ? 'Save changes' : 'Add subscription'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Netflix" autoFocus />
        </Field>
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value as SubscriptionCategory)}>
            {Object.entries(subscriptionCategoryLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Price per cycle">
          <MoneyInput value={price} onChange={setPrice} />
        </Field>
        <Field label="Billing cycle">
          <Select value={cycle} onChange={(e) => setCycle(e.target.value as BillingCycle)}>
            <option value="monthly">Monthly</option>
            <option value="quarterly">Quarterly</option>
            <option value="half-yearly">Half-yearly</option>
            <option value="yearly">Yearly</option>
          </Select>
        </Field>
        <Field label={isTrial ? 'Trial ends on' : 'Next renewal date'}>
          <Input type="date" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="Payment method">
          <MethodSelect value={method} onChange={setMethod} />
        </Field>
        <Field label="Auto-renews?">
          <Select value={autoRenew} onChange={(e) => setAutoRenew(e.target.value as 'yes' | 'no' | 'unknown')}>
            <option value="yes">Yes</option>
            <option value="no">No</option>
            <option value="unknown">Not sure</option>
          </Select>
        </Field>
        <div className="space-y-3 rounded-lg border border-slate-200 p-3 sm:col-span-2">
          <Toggle checked={isTrial} onChange={setIsTrial} label="This is a free trial" description="We'll remind you before it converts to a paid plan." />
          {members.length > 1 && (
            <Field label="Responsible">
              <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
                {members.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Field label="Remind me" className="sm:col-span-2">
          <ReminderDaysPicker value={reminders} onChange={setReminders} />
        </Field>
        <Field label="Notes (optional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

export function RenewModal({ sub, onClose }: { sub: Subscription | null; onClose: () => void }) {
  return sub ? <RenewForm key={sub.id} sub={sub} onClose={onClose} /> : null
}

function RenewForm({ sub, onClose }: { sub: Subscription; onClose: () => void }) {
  const { today, markRenewed } = useStore()
  const [amount, setAmount] = useState<number | ''>(sub.price)
  const [paidOn, setPaidOn] = useState<ISODate>(sub.nextRenewalDate <= today ? sub.nextRenewalDate : today)
  const [receipt, setReceipt] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    if (amount === '' || amount < 0) return setError('Enter the amount charged.')
    setBusy(true)
    try {
      const uploaded = await uploadIfPicked(receipt)
      markRenewed(sub.id, { amount, paidOn, method: sub.paymentMethod, receipt: uploaded })
      onClose()
    } catch (e) {
      setBusy(false)
      setError(`Receipt upload failed: ${e instanceof Error ? e.message : 'try again'}. Remove the receipt to save without it.`)
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Mark ${sub.name} as renewed`}
      description="Records the charge in payment history and moves the next renewal date forward one cycle."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>{busy ? 'Uploading receipt…' : 'Record renewal'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount charged">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Charged on">
          <Input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} />
        </Field>
        <ReceiptPicker file={receipt} onChange={setReceipt} className="sm:col-span-2" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ============================================================== Savings

export function ContributionModal({ goal, onClose }: { goal: SavingsGoal | null; onClose: () => void }) {
  return goal ? <ContributionForm key={goal.id} goal={goal} onClose={onClose} /> : null
}

function ContributionForm({ goal, onClose }: { goal: SavingsGoal; onClose: () => void }) {
  const { raw, today, addSavingsTransaction } = useStore()
  const members = useMembers()
  const saved = goalSaved(goal.id, raw.savingsTransactions)
  const sip = goal.kind === 'sip'
  // A SIP can be redeemed up to its current market value, which may be above what was invested.
  const available = sip ? Math.max(saved, goal.currentValue ?? 0) : saved
  const [by, setBy] = useState<Id>(goal.responsibleUserId)
  const [type, setType] = useState<'contribution' | 'withdrawal'>('contribution')
  const [amount, setAmount] = useState<number | ''>(goal.plannedMonthly)
  const [date, setDate] = useState<ISODate>(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    if (amount === '' || amount <= 0) return setError('Enter an amount.')
    if (type === 'withdrawal' && amount > available)
      return setError(sip ? `You can redeem at most ${money(available)}, the current value.` : `You can withdraw at most ${money(saved)} — that’s all that’s been saved.`)
    addSavingsTransaction({ goalId: goal.id, type, amount, date, note: note.trim() || undefined, byUserId: by })
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Update ${goal.name}`}
      description="Life Maintenance only tracks what you set aside — it never moves or invests money."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{type === 'contribution' ? (sip ? 'Add instalment' : 'Add contribution') : sip ? 'Record redemption' : 'Record withdrawal'}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as 'contribution' | 'withdrawal')}>
            <option value="contribution">{sip ? 'Instalment' : 'Contribution'}</option>
            <option value="withdrawal">{sip ? 'Redemption' : 'Withdrawal'}</option>
          </Select>
        </Field>
        <Field label="Amount">
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {members.length > 1 && (
          <Field label="By">
            <Select value={by} onChange={(e) => setBy(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'You' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {sip
          ? `Invested so far: ${money(saved)}${goal.currentValue !== undefined ? ` · current value ${money(goal.currentValue)}` : ''}`
          : `Saved so far: ${money(saved)} of ${money(goal.targetAmount)}`}
      </p>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ============================================================== Reminders & household

export function CustomReminderModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { today, addCustomReminder } = useStore()
  const [title, setTitle] = useState('')
  const [date, setDate] = useState<ISODate>(today)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const submit = () => {
    if (!title.trim()) return setError('What should we remind you about?')
    addCustomReminder({ title: title.trim(), date, notes: notes.trim() || undefined })
    setTitle('')
    setNotes('')
    onClose()
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New personal reminder"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Add reminder</Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Remind me to…">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Renew passport" autoFocus />
        </Field>
        <Field label="On">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

export function AddMemberModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { raw, addMember } = useStore()
  return (
    <Modal open={open} onClose={onClose} title="Add a member" description="They’ll get a profile on this login and see everything in the household.">
      <MemberForm
        bare
        initial={emptyMember(raw.users.length - 1)}
        symbol={currencyInfo(raw.settings.currency).symbol}
        saveLabel="Add member"
        onCancel={onClose}
        onSave={(d) => {
          addMember(toInput(d))
          onClose()
        }}
      />
    </Modal>
  )
}
