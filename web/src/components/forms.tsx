import { ReceiptPicker, uploadIfPicked } from './Receipts'
import { OnBehalfField } from './settleForms'
import { defaultOnBehalf } from '../lib/settle'
import { useState, type ReactNode } from 'react'
import { formatDateLong } from '../lib/dates'
import { dateRange, missedInstalments } from '../lib/sip'
import { billCategoryLabel, frequencyLabel, money, paymentMethodLabel, subscriptionCategoryLabel } from '../lib/format'
import { goalSaved, type OccurrenceView } from '../lib/selectors'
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
import { Button, Field, Input, Modal, MoneyInput, ReminderDaysPicker, Select, Textarea, Toggle, cx } from './ui'
import { Lock, Smartphone } from 'lucide-react'
import { emiFor } from '../lib/loans'
import { isPhone, isUpiId, upiPayLink } from '../lib/upiPay'

/** Active profiles in the household (or just the current user). */
export function useMembers() {
  const { raw } = useStore()
  const active = raw.household?.members.filter((m) => m.status === 'active').map((m) => m.userId) ?? [raw.currentUserId]
  return raw.users.filter((u) => active.includes(u.id))
}

/**
 * "Private": only the person who adds the item sees it (not other members, not even the admin).
 * Offered when adding, and to the item's owner when editing.
 */
/**
 * Who owns an item (the only one who can delete or transfer it). Shown when editing, to the owner only,
 * and only for shared items in a household with more than one person.
 */
export function OwnerField({ value, onChange, savedOwner, isPrivate, className }: { value: Id; onChange: (v: Id) => void; savedOwner?: Id; isPrivate: boolean; className?: string }) {
  const { raw } = useStore()
  const members = useMembers()
  if (!savedOwner || savedOwner !== raw.currentUserId || members.length < 2 || isPrivate) return null
  return (
    <Field label="Owner" hint="Only the owner can delete it or hand it over. Saving with someone else makes them the owner." className={className}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {members.map((u) => (
          <option key={u.id} value={u.id}>
            {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}

export function PrivateField({ checked, onChange, ownerUserId, className, what = 'it' }: { checked: boolean; onChange: (v: boolean) => void; ownerUserId?: Id; className?: string; what?: string }) {
  const { raw, isAdmin } = useStore()
  if (ownerUserId && ownerUserId !== raw.currentUserId) return null
  const alone = raw.users.length < 2
  return (
    <label className={cx('flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5', checked ? 'border-violet-300 bg-violet-50/60' : 'border-slate-200', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-violet-600" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800">
          <Lock className="size-3.5 text-violet-600" /> Private
        </span>
        <span className="block text-xs text-slate-500">
          Only you will see {what}
          {alone ? ', including anyone who joins this login later.' : isAdmin ? '. Other members won’t.' : ' — not other members, not even the admin.'}
        </span>
      </span>
    </label>
  )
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

/** An item's own notification time. It starts at the household's reminder time; saving that time means "follow the household". */
export function useNotificationTime(saved?: string) {
  const { raw } = useStore()
  const household = raw.settings.reminderTime ?? '09:00'
  const [time, setTime] = useState(saved ?? household)
  // Unchanged keeps what was there; the household time means "follow the household time" (undefined).
  const value = time === (saved ?? household) ? saved : time === household ? undefined : time
  return { time, setTime, household, value }
}

export function NotificationTimeField({
  time,
  setTime,
  household,
  what,
  isPrivate = false,
  className,
}: ReturnType<typeof useNotificationTime> & { what: string; isPrivate?: boolean; className?: string }) {
  return (
    <Field
      label="Notification time"
      className={className}
      hint={
        isPrivate
          ? 'Private items aren’t sent to phones, so this time isn’t used while it’s private.'
          : time === household
            ? 'The household’s reminder time (Settings → Household reminders).'
            : `Phones hear about this ${what} at ${time}, within 5 minutes.`
      }
    >
      <div className="flex items-center gap-2">
        <Input type="time" step={300} value={time} onChange={(e) => /^\d{2}:\d{2}$/.test(e.target.value) && setTime(e.target.value)} />
        {time !== household && (
          <Button variant="ghost" size="sm" onClick={() => setTime(household)}>
            Use the household time
          </Button>
        )}
      </div>
    </Field>
  )
}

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
  const [owner, setOwner] = useState<Id>(bill?.ownerUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!bill?.isPrivate)
  const [reminders, setReminders] = useState<number[]>(bill?.reminderDaysBefore ?? raw.settings.defaultReminderDays)
  const notifyAt = useNotificationTime(bill?.reminderTime)
  const [priority, setPriority] = useState<Priority>(bill?.priority ?? 'normal')
  const [notes, setNotes] = useState(bill?.notes ?? '')
  const [payeeUpi, setPayeeUpi] = useState(bill?.payeeUpiId ?? '')
  const [principal, setPrincipal] = useState<number | ''>(bill?.loan?.principal ?? '')
  const [rate, setRate] = useState<number | ''>(bill?.loan?.annualRate ?? '')
  const [tenure, setTenure] = useState<number | ''>(bill?.loan?.tenureMonths ?? '')
  const [paidBefore, setPaidBefore] = useState<number | ''>(bill?.loan?.paidBefore ?? 0)
  const [lender, setLender] = useState(bill?.loan?.lender ?? '')
  const [issuer, setIssuer] = useState(bill?.card?.issuer ?? '')
  const [last4, setLast4] = useState(bill?.card?.last4 ?? '')
  const [limit, setLimit] = useState<number | ''>(bill?.card?.creditLimit ?? '')
  const [error, setError] = useState('')

  const isLoan = category === 'loan'
  const isCard = category === 'credit-card'
  const hasLoan = isLoan && principal !== '' && principal > 0 && tenure !== '' && tenure > 0
  const emi = hasLoan ? emiFor(Number(principal), Number(rate || 0), Number(tenure)) : 0

  const submit = () => {
    if (!name.trim()) return setError('Give the bill a name.')
    if (payeeUpi.trim() && !isUpiId(payeeUpi)) return setError('That UPI ID doesn’t look right. It should look like name@bank, e.g. landlord@okhdfc.')
    if (isLoan && principal !== '' && principal > 0) {
      if (tenure === '' || tenure < 1) return setError('Enter the loan tenure in months.')
      if (rate !== '' && (rate < 0 || rate > 60)) return setError('Interest rate should be between 0 and 60% a year.')
      if (paidBefore !== '' && paidBefore > tenure) return setError('EMIs already paid can’t be more than the tenure.')
    }
    if (isCard && last4 && !/^\d{4}$/.test(last4)) return setError('Card last 4 digits should be 4 numbers.')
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
        reminderTime: notifyAt.value,
        priority,
        notes: notes.trim() || undefined,
        status: bill?.status ?? 'active',
        ownerUserId: owner,
        responsibleUserId: responsible,
        isPrivate,
        payeeUpiId: payeeUpi.trim() || undefined,
        loan: hasLoan
          ? { principal: Number(principal), annualRate: Number(rate || 0), tenureMonths: Number(tenure), paidBefore: Number(paidBefore || 0), lender: lender.trim() || undefined }
          : undefined,
        card: isCard && (issuer.trim() || last4 || limit !== '')
          ? { issuer: issuer.trim() || undefined, last4: last4 || undefined, creditLimit: limit === '' ? undefined : limit }
          : undefined,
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

        {isLoan && (
          <fieldset className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:col-span-2 sm:grid-cols-2">
            <legend className="px-1 text-sm font-semibold text-slate-700">Loan details (optional)</legend>
            <p className="-mt-1 text-xs text-slate-500 sm:col-span-2">Fill these in to see how much is still owed and how many EMIs are left.</p>
            <Field label="Amount borrowed">
              <MoneyInput value={principal} onChange={setPrincipal} placeholder="e.g. 500000" />
            </Field>
            <Field label="Interest rate (% a year)">
              <Input type="number" min={0} step="0.01" value={rate} onChange={(e) => setRate(e.target.value === '' ? '' : Number(e.target.value))} placeholder="e.g. 8.5" />
            </Field>
            <Field label="Tenure (months)">
              <Input type="number" min={1} value={tenure} onChange={(e) => setTenure(e.target.value === '' ? '' : Number(e.target.value))} placeholder="e.g. 60" />
            </Field>
            <Field label="EMIs already paid" hint="Before you started tracking it here.">
              <Input type="number" min={0} value={paidBefore} onChange={(e) => setPaidBefore(e.target.value === '' ? '' : Number(e.target.value))} />
            </Field>
            <Field label="Lender (optional)" className="sm:col-span-2">
              <Input value={lender} onChange={(e) => setLender(e.target.value)} placeholder="e.g. SBI, HDFC Bank" />
            </Field>
            {hasLoan && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm sm:col-span-2">
                <span className="text-slate-600">
                  Calculated EMI: <span className="font-semibold text-slate-900">{money(Math.round(emi))}</span>
                </span>
                {Math.round(emi) !== amount && (
                  <Button size="sm" variant="secondary" onClick={() => setAmount(Math.round(emi))}>
                    Use as bill amount
                  </Button>
                )}
              </div>
            )}
          </fieldset>
        )}

        {isCard && (
          <fieldset className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:col-span-2 sm:grid-cols-3">
            <legend className="px-1 text-sm font-semibold text-slate-700">Card details (optional)</legend>
            <Field label="Bank / issuer">
              <Input value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="e.g. ICICI" />
            </Field>
            <Field label="Last 4 digits">
              <Input inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))} placeholder="1234" />
            </Field>
            <Field label="Credit limit">
              <MoneyInput value={limit} onChange={setLimit} placeholder="0" />
            </Field>
            <p className="text-xs text-slate-500 sm:col-span-3">
              Set amount type to Variable. When each statement comes, use “Change this period” to enter the statement total and minimum due.
            </p>
          </fieldset>
        )}

        <Field
          label="Payee UPI ID (optional)"
          hint="If you add it, “Pay” opens your UPI app (GPay, PhonePe, Paytm…) with the amount filled in. Leave empty to just mark bills as paid."
          className="sm:col-span-2"
        >
          <Input value={payeeUpi} onChange={(e) => setPayeeUpi(e.target.value)} placeholder="e.g. landlord@okhdfc" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
        </Field>

        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={bill?.ownerUserId} what="this bill and its payments" className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={bill?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />

        {members.length > 1 && !isPrivate && (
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
        <NotificationTimeField {...notifyAt} what="bill" isPrivate={isPrivate} />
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
  // Settle up: someone paying a bill another member is responsible for is owed by them (changeable).
  const [onBehalf, setOnBehalf] = useState<Id | ''>(defaultOnBehalf(raw.currentUserId, bill.responsibleUserId))
  const [note, setNote] = useState('')
  const [receipt, setReceipt] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const effectiveAmount = amount === '' && needsActual ? remaining : amount
  const isPartial = typeof effectiveAmount === 'number' && effectiveAmount < remaining
  const minimum = occurrence.minimumDue !== undefined ? Math.max(occurrence.minimumDue - view.paid, 0) : undefined
  const upiLink =
    bill.payeeUpiId && typeof effectiveAmount === 'number' && effectiveAmount > 0
      ? upiPayLink({ upiId: bill.payeeUpiId, payeeName: bill.name, amount: effectiveAmount, note: `${bill.name} ${occurrence.dueDate.slice(0, 7)}`, currency: raw.settings.currency })
      : undefined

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
      onBehalfOfUserId: !bill.isPrivate && onBehalf ? onBehalf : undefined,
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
      {bill.payeeUpiId && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 text-sm">
              <p className="font-medium text-emerald-900">Pay with a UPI app</p>
              <p className="truncate text-xs text-emerald-800">To {bill.payeeUpiId}</p>
            </div>
            {upiLink ? (
              <a
                href={upiLink}
                onClick={() => setMethod('upi')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700"
              >
                <Smartphone className="size-4" /> Pay {money(effectiveAmount as number)}
              </a>
            ) : (
              <span className="text-xs text-emerald-800">Enter the amount first</span>
            )}
          </div>
          <p className="mt-2 text-xs text-emerald-800">
            {isPhone()
              ? 'Your UPI app opens with the amount filled in. Pay there with your UPI PIN, then come back and tap “Mark as paid”.'
              : 'UPI apps open from a phone. On a computer, pay from your phone, then mark it as paid here.'}
          </p>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {minimum !== undefined && remaining > 0 && (
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button size="sm" variant={effectiveAmount === remaining ? 'primary' : 'secondary'} onClick={() => setAmount(remaining)}>
              Pay full {money(remaining)}
            </Button>
            {minimum > 0 && minimum < remaining && (
              <Button size="sm" variant={effectiveAmount === minimum ? 'primary' : 'secondary'} onClick={() => setAmount(minimum)}>
                Pay minimum {money(minimum)}
              </Button>
            )}
          </div>
        )}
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
          <Select
            value={paidBy}
            onChange={(e) => {
              setPaidBy(e.target.value)
              setOnBehalf(defaultOnBehalf(e.target.value, bill.responsibleUserId))
            }}
          >
            {members.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === raw.currentUserId ? 'You' : u.name}
              </option>
            ))}
          </Select>
        </Field>
        {!bill.isPrivate && (
          <OnBehalfField
            payerId={paidBy}
            responsibleId={bill.responsibleUserId}
            what="bill"
            amount={typeof effectiveAmount === 'number' ? effectiveAmount : 0}
            value={onBehalf}
            onChange={setOnBehalf}
            className="sm:col-span-2"
          />
        )}
        <Field label="Note (optional)" className="sm:col-span-2">
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reference number, receipt details…" />
        </Field>
        <ReceiptPicker file={receipt} onChange={setReceipt} className="sm:col-span-2" />
      </div>
      {isPartial && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This is a partial payment. {money(remaining - (effectiveAmount as number))} will remain due for this period.
          {minimum !== undefined && (effectiveAmount as number) >= minimum && bill.category === 'credit-card' && ' The minimum due is covered, but the card company will charge interest on the rest.'}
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
  const isCard = view.bill.category === 'credit-card'
  const [minimumDue, setMinimumDue] = useState<number | ''>(view.occurrence.minimumDue ?? '')
  const [error, setError] = useState('')
  const submit = () => {
    if (amount === '' || amount <= 0) return setError('Amount must be greater than zero.')
    if (amount < view.paid) return setError(`Already ${money(view.paid)} paid for this period.`)
    if (minimumDue !== '' && minimumDue > amount) return setError('Minimum due can’t be more than the statement total.')
    const nextMin = minimumDue === '' ? undefined : minimumDue
    updateOccurrence(view.occurrence.id, {
      amountDue: amount !== view.occurrence.amountDue ? amount : undefined,
      dueDate: dueDate !== view.occurrence.dueDate ? dueDate : undefined,
      ...(isCard && nextMin !== view.occurrence.minimumDue ? { minimumDue: nextMin } : {}),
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
        <Field label={isCard ? 'Statement total' : 'Amount for this period'}>
          <MoneyInput value={amount} onChange={setAmount} autoFocus />
        </Field>
        <Field label="Due date for this period">
          <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </Field>
        {isCard && (
          <Field label="Minimum due (optional)" hint="From the statement. Paying it avoids a late fee; interest still applies on the rest.">
            <MoneyInput value={minimumDue} onChange={setMinimumDue} placeholder="0" />
          </Field>
        )}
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
  const [owner, setOwner] = useState<Id>(sub?.ownerUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!sub?.isPrivate)
  const [reminders, setReminders] = useState<number[]>(sub?.reminderDaysBefore ?? raw.settings.defaultReminderDays)
  const notifyAt = useNotificationTime(sub?.reminderTime)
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
        reminderTime: notifyAt.value,
        notes: notes.trim() || undefined,
        ownerUserId: owner,
        responsibleUserId: responsible,
        isPrivate,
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
          {members.length > 1 && !isPrivate && (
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
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={sub?.ownerUserId} what="this subscription and its renewals" className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={sub?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />
        <Field label="Remind me" className="sm:col-span-2">
          <ReminderDaysPicker value={reminders} onChange={setReminders} />
        </Field>
        <NotificationTimeField {...notifyAt} what="subscription" isPrivate={isPrivate} className="sm:col-span-2" />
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
  const { raw, today, markRenewed } = useStore()
  const members = useMembers()
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [onBehalf, setOnBehalf] = useState<Id | ''>(defaultOnBehalf(raw.currentUserId, sub.responsibleUserId))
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
      markRenewed(sub.id, { amount, paidOn, method: sub.paymentMethod, receipt: uploaded, paidByUserId: paidBy, onBehalfOfUserId: !sub.isPrivate && onBehalf ? onBehalf : undefined })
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
        {members.length > 1 && (
          <Field label="Paid by">
            <Select
              value={paidBy}
              onChange={(e) => {
                setPaidBy(e.target.value)
                setOnBehalf(defaultOnBehalf(e.target.value, sub.responsibleUserId))
              }}
            >
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'You' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {!sub.isPrivate && (
          <OnBehalfField
            payerId={paidBy}
            responsibleId={sub.responsibleUserId}
            what="subscription"
            amount={amount === '' ? 0 : amount}
            value={onBehalf}
            onChange={setOnBehalf}
          />
        )}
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
  // Auto-debit SIPs record their instalments by themselves, so a manual entry there is usually extra money.
  const auto = sip && !!goal.autoDebit && goal.status === 'active'
  const [type, setType] = useState<'contribution' | 'top-up' | 'withdrawal'>(auto ? 'top-up' : 'contribution')
  const [amount, setAmount] = useState<number | ''>(auto ? '' : goal.plannedMonthly)
  const [date, setDate] = useState<ISODate>(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  // Instalments that fell due since the last one recorded, so a daily or weekly SIP isn't logged one by one.
  const missed = sip && goal.status === 'active' && !goal.autoDebit ? missedInstalments(goal, raw.savingsTransactions, today) : []
  const recordMissed = () => {
    for (const d of missed) addSavingsTransaction({ goalId: goal.id, type: 'contribution', amount: goal.plannedMonthly, date: d, byUserId: by })
    onClose()
  }
  const submit = () => {
    if (amount === '' || amount <= 0) return setError('Enter an amount.')
    if (type === 'withdrawal' && amount > available)
      return setError(sip ? `You can redeem at most ${money(available)}, the current value.` : `You can withdraw at most ${money(saved)} — that’s all that’s been saved.`)
    addSavingsTransaction({
      goalId: goal.id,
      type: type === 'withdrawal' ? 'withdrawal' : 'contribution',
      amount,
      date,
      note: note.trim() || undefined,
      byUserId: by,
      ...(type === 'top-up' ? { source: 'top-up' as const } : {}),
    })
    onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Update ${goal.name}`}
      description="KleanAspect only tracks what you set aside — it never moves or invests money."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>{type === 'top-up' ? 'Add top-up' : type === 'contribution' ? (sip ? 'Add instalment' : 'Add contribution') : sip ? 'Record redemption' : 'Record withdrawal'}</Button>
        </>
      }
    >
      {missed.length > 1 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm">
          <p className="text-slate-700">
            <span className="font-medium text-slate-900">{missed.length} instalments</span> not recorded yet ({dateRange(missed)}).
          </p>
          <Button size="sm" onClick={recordMissed}>
            Record all · {money(goal.plannedMonthly * missed.length)}
          </Button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select
            value={type}
            onChange={(e) => {
              const next = e.target.value as 'contribution' | 'top-up' | 'withdrawal'
              setType(next)
              if (next === 'contribution' && amount === '') setAmount(goal.plannedMonthly)
            }}
          >
            {sip && <option value="top-up">Extra investment (top-up)</option>}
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
      {auto && (
        <p className="mt-3 text-xs text-slate-500">Instalments are recorded automatically on each debit date. Use this for extra money you put in, or to log an instalment yourself.</p>
      )}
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
  const [isPrivate, setIsPrivate] = useState(false)
  const notifyAt = useNotificationTime()
  const [error, setError] = useState('')
  const submit = () => {
    if (!title.trim()) return setError('What should we remind you about?')
    addCustomReminder({ title: title.trim(), date, notes: notes.trim() || undefined, isPrivate, reminderTime: notifyAt.value })
    setTitle('')
    setNotes('')
    setIsPrivate(false)
    notifyAt.setTime(notifyAt.household)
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
        <NotificationTimeField {...notifyAt} what="reminder" isPrivate={isPrivate} />
        <Field label="Notes (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
        <PrivateField checked={isPrivate} onChange={setIsPrivate} what="this reminder" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

/** New people add themselves from the profile screen, so they choose their own PIN. */
export function AddMemberModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { switchProfile } = useStore()
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a member"
      description="Each person creates their own profile and PIN, using this same login."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={switchProfile}>Go to profiles</Button>
        </>
      }
    >
      <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-600">
        <li>
          Tap <span className="font-medium text-slate-800">Go to profiles</span> (or <span className="font-medium text-slate-800">Switch profile</span> in the menu), or let them sign in on their own phone with this login.
        </li>
        <li>
          They tap <span className="font-medium text-slate-800">Add member</span>, enter their details and choose a 4-digit PIN.
        </li>
        <li>They join the household as a member. Anything they mark private stays visible only to them.</li>
      </ol>
    </Modal>
  )
}
